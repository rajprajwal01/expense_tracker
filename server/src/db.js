import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

if (config.dbPath !== ':memory:') {
  fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
}

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// All money is stored as INTEGER minor units (cents / paise) to avoid float rounding errors.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    user_id              INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    monthly_income       INTEGER NOT NULL DEFAULT 0,
    daily_allowance      INTEGER NOT NULL DEFAULT 0,
    monthly_savings_goal INTEGER NOT NULL DEFAULT 0,
    starting_savings     INTEGER NOT NULL DEFAULT 0,
    currency             TEXT    NOT NULL DEFAULT '₹'
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
    amount     INTEGER NOT NULL CHECK (amount > 0),
    category   TEXT    NOT NULL,
    date       TEXT    NOT NULL,
    note       TEXT    NOT NULL DEFAULT '',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions (user_id, date);
`);

// Upgrade databases created before the daily allowance setting existed.
if (!db.prepare('PRAGMA table_info(settings)').all().some((c) => c.name === 'daily_allowance')) {
  db.exec('ALTER TABLE settings ADD COLUMN daily_allowance INTEGER NOT NULL DEFAULT 0');
}
