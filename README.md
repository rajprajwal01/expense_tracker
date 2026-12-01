# Ledgerly — Secure Personal Daily Expense & Debt Tracker (PWA)

[![Live App](https://img.shields.io/badge/Live_App-Ledgerly-4f46e5?style=for-the-badge)](https://expense-tracker-qfor.onrender.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald?style=for-the-badge)](./LICENSE)

A zero-ad, mobile-first Progressive Web App (PWA) for tracking daily expenses, pocket-money allowances, savings goals, and peer-to-peer lend/borrow splits. Built with **React + Tailwind CSS + Recharts** on the frontend, **Express + Node.js** on the backend, **Turso (LibSQL)** for edge SQLite storage, and **1-tap Google OAuth 2.0** for passwordless authentication.

---

## Screenshots

| Sign In (Google OAuth) | Dashboard & Budgets | Lend / Borrow Tracker |
| :---: | :---: | :---: |
| <img src="docs/screenshots/login.png" width="240" alt="Ledgerly Google Sign-In" /> | <img src="docs/screenshots/dashboard.png" width="240" alt="Ledgerly Dashboard" /> | <img src="docs/screenshots/debts.png" width="240" alt="Ledgerly Lend and Borrow" /> |

---

## Features

* **1-Tap Passwordless Authentication:** Sign in with Google (`google-auth-library` server-side ID token verification) with zero password friction and a privacy-first account deletion flow (`DELETE` confirmation).
* **Daily Allowance & Smart Budgeting:** Set a fixed daily allowance (auto-counted each day), optional monthly income, and a monthly savings goal—Ledgerly calculates your exact monthly and daily spending budget automatically.
* **Expense & Income Tracking (UPI vs. Cash):** Log expenses with quick-fill presets, payment method badges (**UPI** or **Cash**), category tags, and notes.
* **Dedicated Transaction History:** Search by note, category, or payment method, and filter by type, category, or UPI/Cash with inline edit/delete support.
* **Lend / Borrow Debt Ledger:** Track money lent to or borrowed from friends, record partial repayments, and monitor remaining balances per person.
* **Visual Analytics:** Cumulative monthly spending trend vs. budget pace, 7-day daily spend bar chart, and category breakdown via Recharts.
* **Installable Mobile PWA & Theme Support:** Add to Home Screen on Android/iOS for a full-screen native app experience with Light & Dark modes.
* **CSV Backup & Restore:** Export all transactions to CSV (with spreadsheet formula-injection protection) or import existing CSV backups with automatic duplicate skipping.

---

## Tech Stack

* **Frontend:** React, Vite, Tailwind CSS, Recharts, PWA Web Manifest
* **Backend:** Node.js (v22+), Express, Zod validation, `google-auth-library`, Helmet, `express-rate-limit`
* **Database:** Turso (`@libsql/client` — edge SQLite in production, local SQLite file or `:memory:` for local dev/testing)
* **Hosting & Auth:** Render Web Service + Google Cloud OAuth 2.0

---

## Project Structure

```text
expense-tracker/
├── package.json              # Root scripts (setup, dev, build, start, test)
├── scripts/
│   ├── setup-env.mjs         # Generates server/.env with a random JWT_SECRET
│   └── dev.mjs               # Runs Express API + Vite dev server concurrently
├── server/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── index.js          # HTTP server entrypoint
│       ├── app.js            # Express app: Helmet CSP, parsers, rate limits, routes, /privacy
│       ├── config.js         # Env validation (refuses to boot without a strong JWT_SECRET)
│       ├── db.js             # Turso / LibSQL connection + schema initialization
│       ├── middleware/
│       │   ├── auth.js       # JWT cookie verification (requireAuth)
│       │   └── security.js   # Origin enforcement + constant-time CSRF token validation
│       ├── routes/
│       │   ├── auth.js       # /config, /google OAuth, /me, /logout, /delete-account
│       │   ├── transactions.js # Transaction CRUD & filtering
│       │   ├── debts.js      # Lend/borrow debts & partial repayments
│       │   ├── settings.js   # Income, daily allowance, savings goal, currency
│       │   ├── summary.js    # Dashboard metrics, pace math & chart aggregates
│       │   └── csv.js        # CSV export & validated bulk import
│       └── lib/              # Zod schemas, date/money helpers, summary math
│   └── test/api.test.js      # End-to-end API & security integration tests
└── client/
    ├── public/               # PWA manifest & app icons
    └── src/
        ├── main.jsx, App.jsx, api.js, index.css
        ├── lib/              # Formatting & client-side validation
        └── components/       # AuthPage, Dashboard, Charts, TransactionForm,
                              # TransactionsPage, DebtsPage, SettingsPage
