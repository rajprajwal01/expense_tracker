import { Router } from 'express';
import { queryAll, queryGet, queryRun } from '../db.js';
import { HttpError, h, parse } from '../lib/http.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { debtPaymentSchema, debtSchema, idParamSchema } from '../lib/validation.js';

const router = Router();

router.get(
  '/',
  h(async (req, res) => {
    const [debtRows, paymentRows] = await Promise.all([
      queryAll(
        `SELECT id, type, person, amount, payment_method, date, note
         FROM debts WHERE user_id = ? ORDER BY date DESC, id DESC`,
        [req.user.id],
      ),
      queryAll(
        `SELECT id, debt_id, amount, payment_method, date, note
         FROM debt_payments WHERE user_id = ? ORDER BY date DESC, id DESC`,
        [req.user.id],
      ),
    ]);

    const paymentsByDebt = new Map();
    for (const p of paymentRows) {
      const debtId = Number(p.debt_id);
      if (!paymentsByDebt.has(debtId)) paymentsByDebt.set(debtId, []);
      paymentsByDebt.get(debtId).push({
        id: Number(p.id),
        amount: fromMinor(Number(p.amount)),
        amountMinor: Number(p.amount),
        paymentMethod: p.payment_method || 'upi',
        date: p.date,
        note: p.note,
      });
    }

    let toReceiveMinor = 0;
    let toPayMinor = 0;

    const items = debtRows.map((d) => {
      const id = Number(d.id);
      const totalMinor = Number(d.amount);
      const payments = paymentsByDebt.get(id) ?? [];
      const paidMinor = payments.reduce((sum, p) => sum + p.amountMinor, 0);
      const remainingMinor = Math.max(totalMinor - paidMinor, 0);
      const status = remainingMinor === 0 ? 'settled' : paidMinor > 0 ? 'partial' : 'unpaid';

      if (d.type === 'lend') toReceiveMinor += remainingMinor;
      else toPayMinor += remainingMinor;

      return {
        id,
        type: d.type,
        person: d.person,
        amount: fromMinor(totalMinor),
        paidAmount: fromMinor(paidMinor),
        remainingAmount: fromMinor(remainingMinor),
        status,
        paymentMethod: d.payment_method || 'upi',
        date: d.date,
        note: d.note,
        payments: payments.map(({ amountMinor, ...rest }) => rest),
      };
    });

    res.json({
      summary: {
        toReceive: fromMinor(toReceiveMinor),
        toPay: fromMinor(toPayMinor),
        net: fromMinor(toReceiveMinor - toPayMinor),
      },
      items,
    });
  }),
);

router.post(
  '/',
  h(async (req, res) => {
    const v = parse(debtSchema, req.body);
    const info = await queryRun(
      `INSERT INTO debts (user_id, type, person, amount, payment_method, date, note)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, v.type, v.person, toMinor(v.amount), v.paymentMethod, v.date, v.note],
    );
    res.status(201).json({ id: info.lastInsertRowid });
  }),
);

router.delete(
  '/:id',
  h(async (req, res) => {
    const id = parse(idParamSchema, req.params.id);
    const info = await queryRun('DELETE FROM debts WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (info.changes === 0) throw new HttpError(404, 'Record not found');
    res.json({ ok: true });
  }),
);

router.post(
  '/:id/payments',
  h(async (req, res) => {
    const debtId = parse(idParamSchema, req.params.id);
    const v = parse(debtPaymentSchema, req.body);

    const debt = await queryGet('SELECT id, amount FROM debts WHERE id = ? AND user_id = ?', [
      debtId,
      req.user.id,
    ]);
    if (!debt) throw new HttpError(404, 'Record not found');

    const paidRow = await queryGet(
      'SELECT COALESCE(SUM(amount), 0) AS t FROM debt_payments WHERE debt_id = ? AND user_id = ?',
      [debtId, req.user.id],
    );
    const remainingMinor = Number(debt.amount) - Number(paidRow?.t ?? 0);
    const payMinor = toMinor(v.amount);

    if (payMinor > remainingMinor) {
      throw new HttpError(
        400,
        `Payment exceeds remaining balance (${fromMinor(remainingMinor)})`,
      );
    }

    const info = await queryRun(
      `INSERT INTO debt_payments (debt_id, user_id, amount, payment_method, date, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [debtId, req.user.id, payMinor, v.paymentMethod, v.date, v.note],
    );
    res.status(201).json({ id: info.lastInsertRowid });
  }),
);

router.delete(
  '/:id/payments/:paymentId',
  h(async (req, res) => {
    const debtId = parse(idParamSchema, req.params.id);
    const paymentId = parse(idParamSchema, req.params.paymentId);
    const info = await queryRun(
      'DELETE FROM debt_payments WHERE id = ? AND debt_id = ? AND user_id = ?',
      [paymentId, debtId, req.user.id],
    );
    if (info.changes === 0) throw new HttpError(404, 'Payment not found');
    res.json({ ok: true });
  }),
);

export default router;
