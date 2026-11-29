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
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
            password_hash TEXT    NOT NULL,
            created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE TABLE IF NOT EXISTS settings (
            user_id              INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            monthly_income       INTEGER NOT NULL DEFAULT 0,
            daily_allowance      INTEGER NOT NULL DEFAULT 0,
            monthly_savings_goal INTEGER NOT NULL DEFAULT 0,
            starting_savings     INTEGER NOT NULL DEFAULT 0,
            currency             TEXT    NOT NULL DEFAULT '₹'
          )`,
          `CREATE TABLE IF NOT EXISTS transactions (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            type       TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
            amount     INTEGER NOT NULL CHECK (amount > 0),
            category   TEXT    NOT NULL,
            date       TEXT    NOT NULL,
            note       TEXT    NOT NULL DEFAULT '',
            created_at TEXT    NOT NULL DEFAULT (datetime('now'))
          )`,
          `CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions (user_id, date)`,
        ],
        'write',
      );

      const cols = await client.execute('PRAGMA table_info(settings)');
      if (!cols.rows.some((c) => c.name === 'daily_allowance')) {
        await client.execute('ALTER TABLE settings ADD COLUMN daily_allowance INTEGER NOT NULL DEFAULT 0');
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
