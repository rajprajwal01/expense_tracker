import { Router } from 'express';
import { db } from '../db.js';
import { h, parse } from '../lib/http.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { settingsSchema } from '../lib/validation.js';

const router = Router();

const getSettings = db.prepare(
  `SELECT monthly_income, daily_allowance, monthly_savings_goal, starting_savings, currency
   FROM settings WHERE user_id = ?`,
);
const upsertSettings = db.prepare(`
  INSERT INTO settings (user_id, monthly_income, daily_allowance, monthly_savings_goal, starting_savings, currency)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET
    monthly_income = excluded.monthly_income,
    daily_allowance = excluded.daily_allowance,
    monthly_savings_goal = excluded.monthly_savings_goal,
    starting_savings = excluded.starting_savings,
    currency = excluded.currency
`);

function read(userId) {
  const r = getSettings.get(userId) ?? {
    monthly_income: 0,
    daily_allowance: 0,
    monthly_savings_goal: 0,
    starting_savings: 0,
    currency: '₹',
  };
  return {
    monthlyIncome: fromMinor(r.monthly_income),
    dailyAllowance: fromMinor(r.daily_allowance),
    monthlySavingsGoal: fromMinor(r.monthly_savings_goal),
    startingSavings: fromMinor(r.starting_savings),
    currency: r.currency,
  };
}

router.get('/', (req, res) => res.json(read(req.user.id)));

router.put(
  '/',
  h((req, res) => {
    const v = parse(settingsSchema, req.body);
    upsertSettings.run(
      req.user.id,
      toMinor(v.monthlyIncome),
      toMinor(v.dailyAllowance),
      toMinor(v.monthlySavingsGoal),
      toMinor(v.startingSavings),
      v.currency,
    );
    res.json(read(req.user.id));
  }),
);

export default router;
