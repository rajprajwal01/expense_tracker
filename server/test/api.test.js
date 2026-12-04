// End-to-end API tests: run with `npm test` (from the project root or the server folder).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret-'.padEnd(64, 'x');
process.env.DB_PATH = ':memory:';
process.env.AUTH_RATE_MAX = '1000';
process.env.ALLOW_SIGNUP = 'true';

const { createApp } = await import('../src/app.js');
const { withTx } = await import('../src/db.js');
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

  // Creates a test user directly in the in-memory DB and mints a valid session cookie
  async signInAs(email) {
    const userId = await withTx(async (tx) => {
      const { lastInsertRowid } = await tx.run(
        'INSERT INTO users (email, password_hash, recovery_pin_hash) VALUES (?, ?, ?)',
        [email.toLowerCase(), 'google-oauth-user', null],
      );
      await tx.run('INSERT INTO settings (user_id) VALUES (?)', [lastInsertRowid]);
      return lastInsertRowid;
    });
    this.csrf = crypto.randomBytes(32).toString('hex');
    const token = jwt.sign({ csrf: this.csrf }, process.env.JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: '7d',
      subject: String(userId),
    });
    this.cookie = `et_session=${token}`;
    return userId;
  }
}

const month = todayStr().slice(0, 7);
const today = todayStr();

describe('authentication', () => {
  test('legacy email/password routes are disabled in favor of Google Sign-In', async () => {
    const c = new Client();
    assert.equal((await c.req('POST', '/api/auth/signup', { email: 'a@b.co', password: 'x' })).status, 403);
    assert.equal((await c.req('POST', '/api/auth/login', { email: 'a@b.co', password: 'x' })).status, 403);
    assert.equal((await c.req('POST', '/api/auth/reset-password', { email: 'a@b.co' })).status, 403);
  });

  test('protected routes need a valid session', async () => {
    const anon = new Client();
    assert.equal((await anon.req('GET', '/api/transactions')).status, 401);
    assert.equal((await anon.req('GET', '/api/summary')).status, 401);
    assert.equal((await anon.req('GET', '/api/export')).status, 401);

    const tampered = await anon.req('GET', '/api/transactions', undefined, { cookie: 'et_session=abc.def.ghi' });
    assert.equal(tampered.status, 401);

    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: '1', csrf: 'x' })}.`;
    const r = await anon.req('GET', '/api/transactions', undefined, { cookie: `et_session=${none}` });
    assert.equal(r.status, 401);
  });

  test('logout clears the cookie', async () => {
    const c = new Client();
    await c.signInAs('logout@example.com');
    const r = await c.req('POST', '/api/auth/logout', {});
    assert.equal(r.status, 200);
    assert.match(r.setCookie.find((x) => x.startsWith('et_session=')), /Expires=Thu, 01 Jan 1970/);
  });
});

describe('CSRF protection', () => {
  test('state-changing requests without a valid token are blocked', async () => {
    const c = new Client();
    await c.signInAs('csrf@example.com');
    const body = { amount: 10, category: 'Food', date: today };
    assert.equal((await c.req('POST', '/api/transactions', body, { csrf: '' })).status, 403);
    assert.equal((await c.req('POST', '/api/transactions', body, { csrf: 'wrong-token' })).status, 403);
    assert.equal((await c.req('POST', '/api/transactions', body)).status, 201);
  });

  test('a cross-origin Origin header is rejected', async () => {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: '/api/auth/google', method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' } },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ credential: 'fake' }));
    });
    assert.equal(status, 403);
  });
});

describe('transactions', () => {
  test('create, list, update, delete', async () => {
    const c = new Client();
    await c.signInAs('tx@example.com');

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

  test('input validation & user isolation', async () => {
    const a = new Client();
    const b = new Client();
    await a.signInAs('usera@example.com');
    await b.signInAs('userb@example.com');

    assert.equal((await a.req('POST', '/api/transactions', { amount: -5, category: 'Food', date: today })).status, 400);
    assert.equal((await a.req('POST', '/api/transactions', { amount: 10, category: 'Food', date: today, user_id: 1 })).status, 400);

    const tx = await a.req('POST', '/api/transactions', { amount: 50, category: 'Food', date: today });
    assert.equal((await b.req('GET', '/api/transactions')).json.total, 0);
    assert.equal((await b.req('DELETE', `/api/transactions/${tx.json.id}`)).status, 404);
  });
});

describe('settings, theme, and summary', () => {
  test('theme persists via PATCH /api/settings/theme', async () => {
    const c = new Client();
    await c.signInAs('theme@example.com');

    const dark = await c.req('PATCH', '/api/settings/theme', { theme: 'dark' });
    assert.equal(dark.status, 200);
    assert.equal(dark.json.theme, 'dark');

    const fetched = await c.req('GET', '/api/settings');
    assert.equal(fetched.json.theme, 'dark');
  });

  test('budget, daily allowance, and summary do not double-count', async () => {
    const c = new Client();
    await c.signInAs('summary@example.com');

    const s = await c.req('PUT', '/api/settings', { monthlyIncome: 20000, monthlySavingsGoal: 1500, startingSavings: 1000, currency: '₹' });
    assert.equal(s.status, 200);

    await c.req('POST', '/api/transactions', { amount: 300, category: 'Food', date: today });
    await c.req('POST', '/api/transactions', { amount: 200, category: 'Transport', date: today });
    await c.req('POST', '/api/transactions', { type: 'income', amount: 500, date: today, note: 'gift' });

    const r = await c.req('GET', `/api/summary?month=${month}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.spent, 500);
    assert.equal(r.json.income.total, 20500);
    assert.equal(r.json.budget, 19000);
    assert.equal(r.json.savedSoFar, 20000);
  });
});

describe('CSV export / import', () => {
  test('round trip, duplicate skipping and formula-injection protection', async () => {
    const a = new Client();
    await a.signInAs('csv-a@example.com');
    const yesterday = addDays(today, -1);
    await a.req('POST', '/api/transactions', { amount: 40, category: 'Other', date: yesterday, note: '=HYPERLINK("http://evil.example")' });

    const exp = await a.req('GET', '/api/export');
    assert.equal(exp.status, 200);
    assert.ok(exp.text.includes(`'=HYPERLINK`));

    const b = new Client();
    await b.signInAs('csv-b@example.com');
    const imp = await b.req('POST', '/api/import', { csv: exp.text });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.imported, 1);

    const again = await b.req('POST', '/api/import', { csv: exp.text });
    assert.equal(again.json.imported, 0);
    assert.equal(again.json.skippedDuplicates, 1);
  });
});
