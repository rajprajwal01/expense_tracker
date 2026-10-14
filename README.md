# Ledgerly - secure personal daily expense tracker

Express + SQLite backend, React + Tailwind + Recharts frontend. Everything runs on your own machine and your data stays in one SQLite file.

## Features

- Log expenses (amount, category, date, note) and extra income; edit/delete; filter and search.
- Today's spend vs. daily budget, and a monthly card showing Received / Spent / Saved.
- Daily allowance: set what you get each day (e.g. from a parent) and it counts automatically; log anything extra as "Money received".
- Monthly savings goal with a progress bar, a projected month-end savings figure, and a "budget used" bar with an even-pace marker.
- Status widget: **On track**, **Spending above pace**, or **Over budget**.
- Charts: cumulative month trend vs. budget pace, last 7 days vs. daily budget, category breakdown.
- CSV export (backup) and CSV import (restore; duplicates are skipped).
- Login/signup with bcrypt, httpOnly session cookie, CSRF protection, rate limiting, validation on both sides.

## Project structure

```
expense-tracker/
├── package.json            root scripts (setup, dev, build, start, test)
├── scripts/
│   ├── setup-env.mjs       creates server/.env with a random JWT secret
│   └── dev.mjs             runs API + Vite dev server together
├── server/
│   ├── .env.example
│   ├── package.json
│   ├── src/
│   │   ├── index.js        starts the HTTP server
│   │   ├── app.js          Express app: headers, CSP, parsers, rate limits, routes, error handler
│   │   ├── config.js       environment config (refuses to start without a strong JWT_SECRET)
│   │   ├── db.js           SQLite connection + schema
│   │   ├── middleware/
│   │   │   ├── auth.js     JWT cookie verification (requireAuth)
│   │   │   └── security.js Origin check + CSRF token check
│   │   ├── routes/
│   │   │   ├── auth.js         signup / login / me / logout
│   │   │   ├── transactions.js CRUD
│   │   │   ├── settings.js     income, savings goal, currency
│   │   │   ├── summary.js      dashboard numbers
│   │   │   └── csv.js          export / import
│   │   └── lib/            validation (zod), dates, money, summary math, helpers
│   └── test/api.test.js    end-to-end API + security tests
└── client/
    ├── package.json, vite.config.js, tailwind.config.js, postcss.config.js, index.html
    └── src/
        ├── main.jsx, App.jsx, api.js, index.css
        ├── lib/            format.js, validate.js
        └── components/     AuthPage, Dashboard, Charts, TransactionForm,
                            TransactionsPage, SettingsPage
```

## Setup (needs Node.js 18.18 or newer)

```bash
cd expense-tracker
npm run setup      # installs server + client dependencies, creates server/.env with a random JWT_SECRET
npm run dev        # API on :4000, web app on :5173
```

Open **http://localhost:5173**, create your account, then open **Settings** and enter your monthly income and savings goal.

Without the helper scripts:

```bash
cd server && npm install && cp .env.example .env     # then put a real secret in .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # use this as JWT_SECRET
cd ../client && npm install
# terminal 1: cd server && npm run dev        terminal 2: cd client && npm run dev
```

`better-sqlite3` ships prebuilt binaries for current Node LTS versions. If its install fails, you need a C++ toolchain (Windows: "Desktop development with C++" build tools; macOS: `xcode-select --install`; Linux: `build-essential python3`).

### Run it as a single production-style server

```bash
npm run build      # builds the React app into client/dist
npm start          # serves API + app on http://127.0.0.1:4000
```

### Environment variables (`server/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | required | Signs login tokens. 32+ random characters. |
| `PORT` / `HOST` | 4000 / 127.0.0.1 | Bind address. Keep `127.0.0.1` unless you know you need more. |
| `DB_PATH` | `server/data/expenses.db` | SQLite file location. |
| `ALLOW_SIGNUP` | `true` | **Set to `false` after you create your account.** |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS. |
| `BCRYPT_COST` | 12 | bcrypt work factor (10-15). |
| `TRUST_PROXY` | off | Number of reverse-proxy hops, if any. |
| `ALLOWED_ORIGINS` | none | Extra allowed origins if frontend and API are on different origins. |
| `AUTH_RATE_MAX` | 10 | Failed logins per 15 min per IP. |

### Tests

```bash
npm test
```

Starts the real app with an in-memory database and checks authentication, CSRF, validation, SQL-injection and XSS strings, per-user data isolation, the budget/savings maths, and CSV round-trips.

## How the numbers work

- **Received so far** = monthly income (optional) + daily allowance × days elapsed + any "Money received" you logged that month. **Expected income** is the same with the allowance counted for the whole month, and is what the budget uses.
- **Spending budget** = expected income - savings goal. **Daily budget** = budget / days in the month.
- **Saved so far** = received so far - spent this month. The goal bar shows this against your goal. **Projected savings** assumes the rest of the month continues at your average daily spend so far.
- **Status**: *Over budget* when spent > budget. *Spending above pace* when you are under budget but ahead of an even spend through the month. Otherwise *On track*.

## Security design

| Threat | Defence |
|---|---|
| Password theft | bcrypt (cost 12), per-hash salt, 10-72 char password with letters + numbers, hash never leaves the server, identical error + dummy hash comparison for unknown emails |
| Session theft / XSS | JWT (HS256 only, algorithm pinned) in an `httpOnly`, `SameSite=Strict` cookie, so JavaScript cannot read it; React escapes all rendered text, no `dangerouslySetInnerHTML`; strict CSP (`script-src 'self'`), `nosniff`, `frame-ancestors 'none'` |
| CSRF | `SameSite=Strict` cookie + per-session random token inside the signed JWT that must be echoed in an `X-CSRF-Token` header (compared in constant time) + `Origin` header check on all writes |
| SQL injection | Only prepared statements with bound parameters; dynamic filters are built from fixed fragments |
| Data leakage between accounts | Every query is scoped by `user_id`; foreign ids return 404 |
| Brute force / abuse | Rate limits on login, signup and the whole API; `ALLOW_SIGNUP=false` closes registration |
| Bad input | zod schemas on the server (unknown fields rejected, amounts max 2 decimals, dates validated, categories allow-listed, notes length-limited and control characters stripped), mirrored validation in the browser |
| Malicious CSV | Export prefixes `= + - @` cells with `'` (spreadsheet formula injection); import is size/row limited, fully validated and all-or-nothing |
| Information leaks | Generic 500 messages (no stack traces), `x-powered-by` removed, `Cache-Control: no-store` on all API responses, server binds to localhost by default |
| Float rounding | Money is stored as integer paise/cents |

Notes and limits:

- Logout clears the cookie, but the JWT itself is stateless and stays valid until it expires (7 days). If a device is lost, rotate `JWT_SECRET` (this logs everyone out).
- If you ever expose this beyond your own computer, put it behind HTTPS (Caddy/nginx), set `COOKIE_SECURE=true`, `TRUST_PROXY`, and `ALLOW_SIGNUP=false`.
- Back up `server/data/expenses.db` or use **Settings → Export CSV** regularly.

## API (all under `/api`, JSON; writes need the `X-CSRF-Token` header)

| Method | Path | Notes |
|---|---|---|
| GET | `/auth/config` | `{ allowSignup }` |
| POST | `/auth/signup`, `/auth/login` | `{ email, password }` → `{ user, csrfToken }` |
| GET | `/auth/me` | current user + CSRF token |
| POST | `/auth/logout` | |
| GET | `/transactions` | `?month=YYYY-MM&type=&category=&limit=&offset=` |
| POST / PUT / DELETE | `/transactions[/:id]` | `{ type, amount, category, date, note }` |
| GET / PUT | `/settings` | `{ monthlyIncome, dailyAllowance, monthlySavingsGoal, startingSavings, currency }` |
| GET | `/summary?month=YYYY-MM` | everything the dashboard shows |
| GET | `/export` | CSV download |
| POST | `/import` | `{ csv: "<file text>" }` |
