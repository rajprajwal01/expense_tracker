// End-to-end API tests: run with `npm test` (from the project root or the server folder).
// They start the real Express app on a random port with an in-memory SQLite database.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.JWT_SECRET = 'test-secret-'.padEnd(64, 'x');
process.env.DB_PATH = ':memory:';
process.env.BCRYPT_COST = '4';
process.env.AUTH_RATE_MAX = '1000';
process.env.ALLOW_SIGNUP = 'true';

const { createApp } = await import('../src/app.js');
const { todayStr, addDays } = await import('../src/lib/dates.js');

let server;
let base;
let port;

before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = server.address().port;
  base = `http://127.0.0.1:${port}`;
});

after(() => server.close());

// Minimal client that keeps the session cookie and CSRF token, like the browser app does.
class Client {
  cookie = '';
  csrf = '';

  async req(method, path, body, { csrf = this.csrf, cookie = this.cookie } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    const session = setCookie.find((c) => c.startsWith('et_session='));
    if (session) this.cookie = session.split(';')[0];
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON (CSV) */
    }
    return { status: res.status, json, text, headers: res.headers, setCookie };
  }

  async signup(email, password = 'Sup3rSecret-pass') {
    const r = await this.req('POST', '/api/auth/signup', { email, password });
    assert.equal(r.status, 201, r.text);
    this.csrf = r.json.csrfToken;
    return r;
  }
}

const month = todayStr().slice(0, 7);
const today = todayStr();

describe('authentication', () => {
  test('rejects weak passwords and bad emails', async () => {
    const c = new Client();
    let r = await c.req('POST', '/api/auth/signup', { email: 'a@b.co', password: 'short1' });
    assert.equal(r.status, 400);
    r = await c.req('POST', '/api/auth/signup', { email: 'a@b.co', password: 'onlyletterslong' });
    assert.equal(r.status, 400);
    r = await c.req('POST', '/api/auth/signup', { email: 'not-an-email', password: 'Sup3rSecret-pass' });
    assert.equal(r.status, 400);
    r = await c.req('POST', '/api/auth/signup', { email: 'a@b.co', password: 'Sup3rSecret-pass', isAdmin: true });
    assert.equal(r.status, 400, 'unknown fields must be rejected');
  });

  test('signup sets an httpOnly, SameSite=Strict cookie and never returns the hash', async () => {
    const c = new Client();
    const r = await c.signup('cookie@example.com');
    const cookie = r.setCookie.find((x) => x.startsWith('et_session='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.ok(!JSON.stringify(r.json).includes('password'));
  });

  test('login works, wrong password and unknown user get the same generic error', async () => {
    const c = new Client();
    await c.signup('login@example.com');
    const ok = await new Client().req('POST', '/api/auth/login', { email: 'LOGIN@example.com', password: 'Sup3rSecret-pass' });
    assert.equal(ok.status, 200);
    const bad = await new Client().req('POST', '/api/auth/login', { email: 'login@example.com', password: 'Wrong-pass-123' });
    const unknown = await new Client().req('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'Wrong-pass-123' });
    assert.equal(bad.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(bad.json.error, unknown.json.error);
  });

  test('duplicate email is rejected', async () => {
    await new Client().signup('dupe@example.com');
    const r = await new Client().req('POST', '/api/auth/signup', { email: 'dupe@example.com', password: 'Sup3rSecret-pass' });
    assert.equal(r.status, 409);
  });

  test('protected routes need a valid session', async () => {
    const anon = new Client();
    assert.equal((await anon.req('GET', '/api/transactions')).status, 401);
    assert.equal((await anon.req('GET', '/api/summary')).status, 401);
    assert.equal((await anon.req('GET', '/api/export')).status, 401);

    const tampered = await anon.req('GET', '/api/transactions', undefined, { cookie: 'et_session=abc.def.ghi' });
    assert.equal(tampered.status, 401);

    // An unsigned token using alg "none" must be refused.
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '1', csrf: 'x' })}.`;
    const r = await anon.req('GET', '/api/transactions', undefined, { cookie: `et_session=${none}` });
    assert.equal(r.status, 401);
  });

  test('logout clears the cookie', async () => {
    const c = new Client();
    await c.signup('logout@example.com');
    const r = await c.req('POST', '/api/auth/logout', {});
    assert.equal(r.status, 200);
    assert.match(r.setCookie.find((x) => x.startsWith('et_session=')), /Expires=Thu, 01 Jan 1970/);
  });
});

describe('CSRF protection', () => {
  test('state-changing requests without a valid token are blocked', async () => {
    const c = new Client();
    await c.signup('csrf@example.com');
    const body = { amount: 10, category: 'Food', date: today };
    assert.equal((await c.req('POST', '/api/transactions', body, { csrf: '' })).status, 403);
    assert.equal((await c.req('POST', '/api/transactions', body, { csrf: 'wrong-token' })).status, 403);
    assert.equal((await c.req('POST', '/api/transactions', body)).status, 201);
  });

  test('a cross-origin Origin header is rejected', async () => {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ email: 'a@b.co', password: 'x' }));
    });
    assert.equal(status, 403);
  });
});

describe('transactions', () => {
  test('create, list, update, delete', async () => {
    const c = new Client();
    await c.signup('tx@example.com');

    const created = await c.req('POST', '/api/transactions', { amount: 125.5, category: 'Food', date: today, note: ' lunch ' });
    assert.equal(created.status, 201);
    assert.equal(created.json.amount, 125.5);
    assert.equal(created.json.note, 'lunch');

    const list = await c.req('GET', `/api/transactions?month=${month}`);
    assert.equal(list.json.total, 1);

    const updated = await c.req('PUT', `/api/transactions/${created.json.id}`, { amount: 99, category: 'Transport', date: today, note: '' });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.category, 'Transport');

    assert.equal((await c.req('DELETE', `/api/transactions/${created.json.id}`)).status, 200);
    assert.equal((await c.req('DELETE', `/api/transactions/${created.json.id}`)).status, 404);
  });

  test('input validation', async () => {
    const c = new Client();
    await c.signup('validate@example.com');
    const bad = [
      { amount: -5, category: 'Food', date: today },
      { amount: 0, category: 'Food', date: today },
      { amount: '10', category: 'Food', date: today },
      { amount: 10.123, category: 'Food', date: today },
      { amount: 10, category: 'Gambling', date: today },
      { amount: 10, category: 'Food', date: '2026-02-30' },
      { amount: 10, category: 'Food', date: 'yesterday' },
      { amount: 10, category: 'Food', date: today, note: 'x'.repeat(201) },
      { amount: 10, category: 'Food', date: today, user_id: 1 },
    ];
    for (const body of bad) {
      const r = await c.req('POST', '/api/transactions', body);
      assert.equal(r.status, 400, JSON.stringify(body));
    }
  });

  test('SQL injection strings are stored as plain text and do not break anything', async () => {
    const c = new Client();
    await c.signup('sqli@example.com');
    const evil = "'); DROP TABLE transactions; --";
    const r = await c.req('POST', '/api/transactions', { amount: 5, category: 'Food', date: today, note: evil });
    assert.equal(r.status, 201);
    assert.equal(r.json.note, evil);
    assert.equal((await c.req('GET', `/api/transactions?month=${month}&category=${encodeURIComponent("Food' OR '1'='1")}`)).json.total, 0);
    assert.equal((await c.req('GET', '/api/transactions')).json.total, 1);
  });

  test('HTML in notes is returned as inert JSON text', async () => {
    const c = new Client();
    await c.signup('xss@example.com');
    const note = '<img src=x onerror=alert(1)>';
    const r = await c.req('POST', '/api/transactions', { amount: 5, category: 'Other', date: today, note });
    assert.equal(r.json.note, note); // React escapes it when rendering; CSP blocks inline script anyway
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  });

  test('one user can never read or change another user\'s data', async () => {
    const a = new Client();
    const b = new Client();
    await a.signup('usera@example.com');
    await b.signup('userb@example.com');
    const tx = await a.req('POST', '/api/transactions', { amount: 50, category: 'Food', date: today });

    assert.equal((await b.req('GET', '/api/transactions')).json.total, 0);
    assert.equal((await b.req('PUT', `/api/transactions/${tx.json.id}`, { amount: 1, category: 'Food', date: today })).status, 404);
    assert.equal((await b.req('DELETE', `/api/transactions/${tx.json.id}`)).status, 404);
    assert.equal((await a.req('GET', '/api/transactions')).json.total, 1);
  });
});

describe('settings and summary', () => {
  test('budget, goal progress, status and savings add up', async () => {
    const c = new Client();
    await c.signup('summary@example.com');

    const s = await c.req('PUT', '/api/settings', { monthlyIncome: 20000, monthlySavingsGoal: 1500, startingSavings: 1000, currency: '₹' });
    assert.equal(s.status, 200);
    assert.equal((await c.req('PUT', '/api/settings', { monthlyIncome: -1, monthlySavingsGoal: 0, startingSavings: 0, currency: '₹' })).status, 400);

    await c.req('POST', '/api/transactions', { amount: 300, category: 'Food', date: today });
    await c.req('POST', '/api/transactions', { amount: 200, category: 'Transport', date: today });
    await c.req('POST', '/api/transactions', { type: 'income', amount: 500, date: today, note: 'gift' });

    const r = await c.req('GET', `/api/summary?month=${month}`);
    assert.equal(r.status, 200);
    const d = r.json;
    assert.equal(d.spent, 500);
    assert.equal(d.income.total, 20500);
    assert.equal(d.budget, 19000); // 20500 income - 1500 goal
    assert.equal(d.savedSoFar, 20000);
    assert.equal(d.todaySpent, 500);
    assert.equal(d.status, 'on_track');
    assert.equal(d.received, 20500);
    assert.deepEqual(d.categories.map((x) => x.category), ['Food', 'Transport']);
    assert.equal(d.dailySeries.length, d.daysInMonth);
    assert.equal(d.week.length, 7);
    assert.equal(d.week[6].date, today);
    assert.equal(d.week[6].spent, 500);
  });

  test('daily allowance accrues per day and drives received / saved', async () => {
    const c = new Client();
    await c.signup('allowance@example.com');
    const s = await c.req('PUT', '/api/settings', { monthlyIncome: 0, dailyAllowance: 100, monthlySavingsGoal: 0, startingSavings: 0, currency: '₹' });
    assert.equal(s.status, 200);
    assert.equal(s.json.dailyAllowance, 100);
    await c.req('POST', '/api/transactions', { amount: 60, category: 'Food', date: today });
    await c.req('POST', '/api/transactions', { type: 'income', amount: 50, date: today, note: 'extra from dad' });

    const d = (await c.req('GET', `/api/summary?month=${month}`)).json;
    const day = Number(today.slice(8, 10));
    assert.equal(d.income.allowanceSoFar, 100 * day);
    assert.equal(d.received, 100 * day + 50);
    assert.equal(d.spent, 60);
    assert.equal(d.savedSoFar, 100 * day + 50 - 60);
    assert.equal(d.income.total, 100 * d.daysInMonth + 50); // expected for the whole month
    assert.equal(d.status, 'on_track');
  });

  test('overspending flips the status to over_budget', async () => {
    const c = new Client();
    await c.signup('over@example.com');
    await c.req('PUT', '/api/settings', { monthlyIncome: 1000, monthlySavingsGoal: 500, startingSavings: 0, currency: '$' });
    await c.req('POST', '/api/transactions', { amount: 600, category: 'Shopping', date: today });
    const d = (await c.req('GET', `/api/summary?month=${month}`)).json;
    assert.equal(d.budget, 500);
    assert.equal(d.status, 'over_budget');
    assert.equal(d.savedSoFar, 400);
    assert.equal(d.goalOnTrack, false);
  });

  test('rejects malformed month', async () => {
    const c = new Client();
    await c.signup('badmonth@example.com');
    assert.equal((await c.req('GET', '/api/summary?month=2026-13')).status, 400);
    assert.equal((await c.req('GET', '/api/transactions?month=abc')).status, 400);
  });
});

describe('CSV export / import', () => {
  test('round trip, duplicate skipping and formula-injection protection', async () => {
    const a = new Client();
    await a.signup('csv-a@example.com');
    const yesterday = addDays(today, -1);
    await a.req('POST', '/api/transactions', { amount: 12.5, category: 'Food', date: today, note: 'coffee, large "oat"' });
    await a.req('POST', '/api/transactions', { amount: 12.5, category: 'Food', date: today, note: 'coffee, large "oat"' }); // genuine duplicate purchase
    await a.req('POST', '/api/transactions', { amount: 40, category: 'Other', date: yesterday, note: '=HYPERLINK("http://evil.example")' });
    await a.req('POST', '/api/transactions', { type: 'income', amount: 700, date: yesterday, note: '' });

    const exp = await a.req('GET', '/api/export');
    assert.equal(exp.status, 200);
    assert.match(exp.headers.get('content-type'), /text\/csv/);
    assert.match(exp.headers.get('content-disposition'), /attachment/);
    assert.ok(exp.text.includes(`'=HYPERLINK`), 'formula cells must be neutralised in the export');
    assert.ok(!/(^|,)=HYPERLINK/m.test(exp.text));

    // Restore into a fresh account.
    const b = new Client();
    await b.signup('csv-b@example.com');
    const imp = await b.req('POST', '/api/import', { csv: exp.text });
    assert.equal(imp.status, 200, imp.text);
    assert.equal(imp.json.imported, 4);

    const listB = await b.req('GET', '/api/transactions?limit=50');
    assert.equal(listB.json.total, 4);
    assert.ok(listB.json.items.some((t) => t.note === '=HYPERLINK("http://evil.example")'), 'import undoes the export escaping');
    assert.ok(listB.json.items.some((t) => t.note === 'coffee, large "oat"'));

    // Importing the same file again adds nothing.
    const again = await b.req('POST', '/api/import', { csv: exp.text });
    assert.equal(again.json.imported, 0);
    assert.equal(again.json.skippedDuplicates, 4);
  });

  test('a bad row aborts the whole import with row numbers', async () => {
    const c = new Client();
    await c.signup('csv-bad@example.com');
    const csv = `date,type,category,amount,note\n${today},expense,Food,10,ok\n2026-99-99,expense,Food,10,bad date\n${today},expense,Food,abc,bad amount\n`;
    const r = await c.req('POST', '/api/import', { csv });
    assert.equal(r.status, 400);
    assert.equal(r.json.details.length, 2);
    assert.equal(r.json.details[0].path, 'row 3');
    assert.equal((await c.req('GET', '/api/transactions')).json.total, 0, 'nothing may be imported');
  });

  test('requires date and amount columns', async () => {
    const c = new Client();
    await c.signup('csv-cols@example.com');
    const r = await c.req('POST', '/api/import', { csv: 'foo,bar\n1,2\n' });
    assert.equal(r.status, 400);
  });
});

describe('misc hardening', () => {
  test('oversized JSON bodies and invalid JSON are rejected cleanly', async () => {
    const c = new Client();
    await c.signup('body@example.com');
    const big = await c.req('POST', '/api/transactions', { amount: 1, category: 'Food', date: today, note: 'x'.repeat(100_000) });
    assert.equal(big.status, 413);

    const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
    assert.equal(res.status, 400);
    assert.ok(!(await res.text()).includes('at '), 'no stack traces');
  });

  test('API responses are not cacheable and x-powered-by is hidden', async () => {
    const r = await new Client().req('GET', '/api/auth/config');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-powered-by'), null);
  });
});
