import { Router } from 'express';
import { db } from '../db.js';
import { HttpError, h, parse } from '../lib/http.js';
import { monthBounds } from '../lib/dates.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { idParamSchema, listQuerySchema, transactionSchema } from '../lib/validation.js';

const router = Router();

// Every statement is a prepared statement with bound parameters (no string-built user input),
// and every query is scoped by user_id so one account can never touch another's rows.
const insertTx = db.prepare(
  'INSERT INTO transactions (user_id, type, amount, category, date, note) VALUES (?, ?, ?, ?, ?, ?)',
);
const getTx = db.prepare(
  'SELECT id, type, amount, category, date, note FROM transactions WHERE id = ? AND user_id = ?',
);
const updateTx = db.prepare(
  'UPDATE transactions SET type = ?, amount = ?, category = ?, date = ?, note = ? WHERE id = ? AND user_id = ?',
);
const deleteTx = db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?');

const serialize = (r) => ({ ...r, amount: fromMinor(r.amount) });

router.get(
  '/',
  h((req, res) => {
    const q = parse(listQuerySchema, req.query);
    const where = ['user_id = ?'];
    const params = [req.user.id];
    if (q.month) {
      const { start, endExclusive } = monthBounds(q.month);
      where.push('date >= ? AND date < ?');
      params.push(start, endExclusive);
    }
    if (q.type) {
      where.push('type = ?');
      params.push(q.type);
    }
    if (q.category) {
      where.push('category = ?');
      params.push(q.category);
    }
    const whereSql = where.join(' AND '); // fixed fragments only; values are bound below

    const total = db.prepare(`SELECT COUNT(*) AS n FROM transactions WHERE ${whereSql}`).get(...params).n;
    const rows = db
      .prepare(
        `SELECT id, type, amount, category, date, note FROM transactions
         WHERE ${whereSql} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, q.limit, q.offset);

    res.json({ total, items: rows.map(serialize) });
  }),
);

router.post(
  '/',
  h((req, res) => {
    const v = parse(transactionSchema, req.body);
    const info = insertTx.run(req.user.id, v.type, toMinor(v.amount), v.category, v.date, v.note);
    res.status(201).json(serialize(getTx.get(info.lastInsertRowid, req.user.id)));
  }),
);

router.put(
  '/:id',
  h((req, res) => {
    const id = parse(idParamSchema, req.params.id);
    const v = parse(transactionSchema, req.body);
    const info = updateTx.run(v.type, toMinor(v.amount), v.category, v.date, v.note, id, req.user.id);
    if (info.changes === 0) throw new HttpError(404, 'Transaction not found');
    res.json(serialize(getTx.get(id, req.user.id)));
  }),
);

router.delete(
  '/:id',
  h((req, res) => {
    const id = parse(idParamSchema, req.params.id);
    const info = deleteTx.run(id, req.user.id);
    if (info.changes === 0) throw new HttpError(404, 'Transaction not found');
    res.json({ ok: true });
  }),
);

export default router;
