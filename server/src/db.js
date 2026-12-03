import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();

if (!tursoUrl && config.dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
}

export const client = tursoUrl
  ? createClient({ url: tursoUrl, authToken: tursoToken })
  : createClient({ url: config.dbPath === ':memory:' ? ':memory:' : `file:${config.dbPath}` });

let readyPromise = null;

export function initDb() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await client.execute('PRAGMA foreign_keys = ON');
      await client.batch(
        [
          `CREATE TABLE IF NOT EXISTS users (
            id                INTEGER PRIMARY KEY AUTOINCREMENT,
            email             TEXT    NOT NULL UNIQUE COLLATE NOCASE,
            password_hash     TEXT    NOT NULL,
            recovery_pin_hash TEXT,
            created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE TABLE IF NOT EXISTS settings (
            user_id              INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            monthly_income       INTEGER NOT NULL DEFAULT 0,
            daily_allowance      INTEGER NOT NULL DEFAULT 0,
            monthly_savings_goal INTEGER NOT NULL DEFAULT 0,
            starting_savings     INTEGER NOT NULL DEFAULT 0,
            currency             TEXT    NOT NULL DEFAULT '₹',
            theme                TEXT    NOT NULL DEFAULT 'light'
          )`,
          `CREATE TABLE IF NOT EXISTS transactions (
            id             INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            type           TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
            amount         INTEGER NOT NULL CHECK (amount > 0),
            category       TEXT    NOT NULL,
            payment_method TEXT    NOT NULL DEFAULT 'upi' CHECK (payment_method IN ('cash', 'upi')),
            date           TEXT    NOT NULL,
            note           TEXT    NOT NULL DEFAULT '',
            created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions (user_id, date)`,
          `CREATE TABLE IF NOT EXISTS debts (
            id             INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            type           TEXT    NOT NULL CHECK (type IN ('lend', 'borrow')),
            person         TEXT    NOT NULL,
            amount         INTEGER NOT NULL CHECK (amount > 0),
            payment_method TEXT    NOT NULL DEFAULT 'upi' CHECK (payment_method IN ('cash', 'upi')),
            date           TEXT    NOT NULL,
            note           TEXT    NOT NULL DEFAULT '',
            created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE INDEX IF NOT EXISTS idx_debts_user_date ON debts (user_id, date)`,
          `CREATE TABLE IF NOT EXISTS debt_payments (
            id             INTEGER PRIMARY KEY AUTOINCREMENT,
            debt_id        INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
            user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            amount         INTEGER NOT NULL CHECK (amount > 0),
            payment_method TEXT    NOT NULL DEFAULT 'upi' CHECK (payment_method IN ('cash', 'upi')),
            date           TEXT    NOT NULL,
            note           TEXT    NOT NULL DEFAULT '',
            created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments (debt_id)`,
        ],
        'write',
      );

      const userCols = await client.execute('PRAGMA table_info(users)');
      if (!userCols.rows.some((c) => c.name === 'recovery_pin_hash')) {
        await client.execute('ALTER TABLE users ADD COLUMN recovery_pin_hash TEXT');
      }

      const settingsCols = await client.execute('PRAGMA table_info(settings)');
      if (!settingsCols.rows.some((c) => c.name === 'daily_allowance')) {
        await client.execute('ALTER TABLE settings ADD COLUMN daily_allowance INTEGER NOT NULL DEFAULT 0');
      }
      if (!settingsCols.rows.some((c) => c.name === 'theme')) {
        await client.execute("ALTER TABLE settings ADD COLUMN theme TEXT NOT NULL DEFAULT 'light'");
      }
      if (!settingsCols.rows.some((c) => c.name === 'category_caps')) {
        await client.execute("ALTER TABLE settings ADD COLUMN category_caps TEXT NOT NULL DEFAULT '{}'");
      }
      if (!settingsCols.rows.some((c) => c.name === 'monthly_income_day')) {
        await client.execute("ALTER TABLE settings ADD COLUMN monthly_income_day INTEGER NOT NULL DEFAULT 1");
      }
      if (!settingsCols.rows.some((c) => c.name === 'last_allowance_date')) {
        await client.execute("ALTER TABLE settings ADD COLUMN last_allowance_date TEXT");
      }
      if (!settingsCols.rows.some((c) => c.name === 'last_monthly_income_month')) {
        await client.execute("ALTER TABLE settings ADD COLUMN last_monthly_income_month TEXT");
      }

      const txCols = await client.execute('PRAGMA table_info(transactions)');
      if (!txCols.rows.some((c) => c.name === 'payment_method')) {
        await client.execute(
          "ALTER TABLE transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'upi'",
        );
      }
    })();
  }
  return readyPromise;
}

export async function queryAll(sql, args = []) {
  await initDb();
  const res = await client.execute({ sql, args });
  return res.rows;
}

export async function queryGet(sql, args = []) {
  const rows = await queryAll(sql, args);
  return rows[0];
}

export async function queryRun(sql, args = []) {
  await initDb();
  const res = await client.execute({ sql, args });
  return {
    lastInsertRowid: res.lastInsertRowid != null ? Number(res.lastInsertRowid) : 0,
    changes: res.rowsAffected ?? 0,
  };
}

export async function withTx(fn) {
  await initDb();
  const tx = await client.transaction('write');
  try {
    const helpers = {
      async all(sql, args = []) {
        const res = await tx.execute({ sql, args });
        return res.rows;
      },
      async get(sql, args = []) {
        const res = await tx.execute({ sql, args });
        return res.rows[0];
      },
      async run(sql, args = []) {
        const res = await tx.execute({ sql, args });
        return {
          lastInsertRowid: res.lastInsertRowid != null ? Number(res.lastInsertRowid) : 0,
          changes: res.rowsAffected ?? 0,
        };
      },
    };
    const result = await fn(helpers);
    await tx.commit();
    return result;
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}
