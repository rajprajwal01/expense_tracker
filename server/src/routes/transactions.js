import { Router } from 'express';
import { queryAll, queryGet, queryRun } from '../db.js';
import { HttpError, h, parse } from '../lib/http.js';
import { monthBounds } from '../lib/dates.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { idParamSchema, listQuerySchema, transactionSchema } from '../lib/validation.js';

const router = Router();

const serialize = (r) => ({
  id: Number(r.id),
  type: r.type,
  amount: fromMinor(Number(r.amount)),
  category: r.category,
  paymentMethod: r.payment_method || 'upi',
  date: r.date,
  note: r.note,
});

router.get(
  '/',
  h(async (req, res) => {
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
    if (q.paymentMethod) {
      where.push('payment_method = ?');
      params.push(q.paymentMethod);
    }
    const whereSql = where.join(' AND ');

    const [countRow, rows] = await Promise.all([
      queryGet(`SELECT COUNT(*) AS n FROM transactions WHERE ${whereSql}`, params),
      queryAll(
        `SELECT id, type, amount, category, payment_method, date, note FROM transactions
         WHERE ${whereSql} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`,
        [...params, q.limit, q.offset],
      ),
    ]);

    res.json({ total: Number(countRow?.n ?? 0), items: rows.map(serialize) });
  }),
);

router.post(
  '/',
  h(async (req, res) => {
    const v = parse(transactionSchema, req.body);
    const info = await queryRun(
      'INSERT INTO transactions (user_id, type, amount, category, payment_method, date, note) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.user.id, v.type, toMinor(v.amount), v.category, v.paymentMethod, v.date, v.note],
    );
    const row = await queryGet(
      'SELECT id, type, amount, category, payment_method, date, note FROM transactions WHERE id = ? AND user_id = ?',
      [info.lastInsertRowid, req.user.id],
    );
    res.status(201).json(serialize(row));
  }),
);

router.put(
  '/:id',
  h(async (req, res) => {
    const id = parse(idParamSchema, req.params.id);
    const v = parse(transactionSchema, req.body);
    const info = await queryRun(
      'UPDATE transactions SET type = ?, amount = ?, category = ?, payment_method = ?, date = ?, note = ? WHERE id = ? AND user_id = ?',
      [v.type, toMinor(v.amount), v.category, v.paymentMethod, v.date, v.note, id, req.user.id],
    );
    if (info.changes === 0) throw new HttpError(404, 'Transaction not found');
    const row = await queryGet(
      'SELECT id, type, amount, category, payment_method, date, note FROM transactions WHERE id = ? AND user_id = ?',
      [id, req.user.id],
    );
    res.json(serialize(row));
  }),
);

router.delete(
  '/:id',
  h(async (req, res) => {
    const id = parse(idParamSchema, req.params.id);
    const info = await queryRun('DELETE FROM transactions WHERE id = ? AND user_id = ?', [
      id,
      req.user.id,
    ]);
    if (info.changes === 0) throw new HttpError(404, 'Transaction not found');
    res.json({ ok: true });
  }),
);

export default router;
