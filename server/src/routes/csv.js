import { Router } from 'express';
import { parse as parseCsv } from 'csv-parse/sync';
import { db } from '../db.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORY } from '../lib/constants.js';
import { todayStr } from '../lib/dates.js';
import { HttpError, h, parse } from '../lib/http.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { importBodySchema, transactionSchema } from '../lib/validation.js';

const router = Router();

const MAX_ROWS = 5000;
const CATEGORY_LOOKUP = new Map(EXPENSE_CATEGORIES.map((c) => [c.toLowerCase(), c]));

const selectAll = db.prepare(
  'SELECT date, type, category, amount, note FROM transactions WHERE user_id = ? ORDER BY date, id',
);
const selectExistingRange = db.prepare(
  `SELECT date, type, category, amount, note, COUNT(*) AS c FROM transactions
   WHERE user_id = ? AND date >= ? AND date <= ? GROUP BY date, type, category, amount, note`,
);
const insertTx = db.prepare(
  'INSERT INTO transactions (user_id, type, amount, category, date, note) VALUES (?, ?, ?, ?, ?, ?)',
);

// CSV/formula-injection defence: cells that start with = + - @ (or tab/CR) get a leading '
// so spreadsheet apps show them as text instead of executing them. Import reverses this.
function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}
const unquoteCell = (s) => String(s ?? '').replace(/^'(?=[=+\-@\t\r])/, '');

router.get(
  '/export',
  h((req, res) => {
    const lines = ['date,type,category,amount,note'];
    for (const r of selectAll.iterate(req.user.id)) {
      lines.push(
        [r.date, r.type, r.category, fromMinor(r.amount).toFixed(2), r.note].map(csvCell).join(','),
      );
    }
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="expenses-${todayStr()}.csv"`,
      'Cache-Control': 'no-store',
    });
    res.send(`﻿${lines.join('\r\n')}\r\n`); // BOM so Excel reads UTF-8 (e.g. ₹) correctly
  }),
);

router.post(
  '/import',
  h((req, res) => {
    const { csv } = parse(importBodySchema, req.body);

    let records;
    try {
      records = parseCsv(csv, {
        columns: (header) => header.map((x) => String(x).trim().toLowerCase()),
        skip_empty_lines: true,
        bom: true,
        trim: true,
        max_record_size: 20_000,
      });
    } catch {
      throw new HttpError(400, 'Could not read the file as CSV');
    }
    if (records.length === 0) throw new HttpError(400, 'The file has no data rows');
    if (records.length > MAX_ROWS) throw new HttpError(400, `Too many rows (max ${MAX_ROWS})`);
    if (!('date' in records[0]) || !('amount' in records[0])) {
      throw new HttpError(400, 'The CSV needs at least "date" and "amount" columns');
    }

    // Validate every row first; the import is all-or-nothing.
    const rows = [];
    const errors = [];
    records.forEach((rec, i) => {
      const line = i + 2; // +1 for the header, +1 for 1-based numbering
      const type = String(rec.type || 'expense').toLowerCase();
      const amountText = String(rec.amount ?? '').trim();
      if (!/^\d{1,10}(\.\d{1,2})?$/.test(amountText)) {
        errors.push({ row: line, message: 'Amount must be a positive number like 250 or 250.50' });
        return;
      }
      const rawCategory = unquoteCell(rec.category).trim();
      const category =
        type === 'income' ? INCOME_CATEGORY : (CATEGORY_LOOKUP.get(rawCategory.toLowerCase()) ?? 'Other');

      const result = transactionSchema.safeParse({
        type,
        amount: Number(amountText),
        category,
        date: String(rec.date ?? '').trim(),
        note: unquoteCell(rec.note),
      });
      if (!result.success) {
        errors.push({ row: line, message: result.error.issues[0].message });
        return;
      }
      rows.push({ ...result.data, minor: toMinor(result.data.amount) });
    });

    if (errors.length > 0) {
      throw new HttpError(
        400,
        `Nothing was imported: ${errors.length} row(s) have problems`,
        errors.slice(0, 20).map((e) => ({ path: `row ${e.row}`, message: e.message })),
      );
    }

    const keyOf = (r) => JSON.stringify([r.date, r.type, r.category, r.minor, r.note]);

    const doImport = db.transaction(() => {
      // Skip rows that are already stored (so re-importing a backup does not duplicate data).
      // Counting duplicates keeps two genuinely identical purchases on one day intact.
      const dates = rows.map((r) => r.date).sort();
      const inDb = new Map();
      for (const e of selectExistingRange.all(req.user.id, dates[0], dates[dates.length - 1])) {
        inDb.set(keyOf({ ...e, minor: e.amount }), e.c);
      }
      const inFile = new Map();
      for (const r of rows) inFile.set(keyOf(r), (inFile.get(keyOf(r)) ?? 0) + 1);
      const remaining = new Map();
      for (const [k, n] of inFile) remaining.set(k, Math.max(0, n - (inDb.get(k) ?? 0)));

      let imported = 0;
      for (const r of rows) {
        const k = keyOf(r);
        if (remaining.get(k) > 0) {
          remaining.set(k, remaining.get(k) - 1);
          insertTx.run(req.user.id, r.type, r.minor, r.category, r.date, r.note);
          imported++;
        }
      }
      return imported;
    });

    const imported = doImport();
    res.json({ imported, skippedDuplicates: rows.length - imported });
  }),
);

export default router;
