import { Router } from 'express';
import { queryGet, queryRun } from '../db.js';
import { h, parse } from '../lib/http.js';
import { fromMinor, toMinor } from '../lib/money.js';
import { settingsSchema, themeSchema } from '../lib/validation.js';

const router = Router();

function parseCaps(raw) {
  try {
    const obj = JSON.parse(raw || '{}');
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    const clean = {};
    for (const [k, v] of Object.entries(obj)) {
      const n = Number(v);
      if (typeof k === 'string' && k.trim() && Number.isFinite(n) && n > 0) {
        clean[k.trim()] = Math.round(n * 100) / 100;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

async function read(userId) {
  const r = (await queryGet(
    `SELECT monthly_income, monthly_income_day, daily_allowance, monthly_savings_goal, starting_savings, currency, theme, category_caps
     FROM settings WHERE user_id = ?`,
    [userId],
  )) ?? {
    monthly_income: 0,
    monthly_income_day: 1,
    daily_allowance: 0,
    monthly_savings_goal: 0,
    starting_savings: 0,
    currency: '₹',
    theme: 'light',
    category_caps: '{}',
  };
  return {
    monthlyIncome: fromMinor(Number(r.monthly_income)),
    monthlyIncomeDay: Number(r.monthly_income_day || 1),
    dailyAllowance: fromMinor(Number(r.daily_allowance)),
    monthlySavingsGoal: fromMinor(Number(r.monthly_savings_goal)),
    startingSavings: fromMinor(Number(r.starting_savings)),
    currency: r.currency,
    theme: r.theme === 'dark' ? 'dark' : 'light',
    categoryCaps: parseCaps(r.category_caps),
  };
}

router.get(
  '/',
  h(async (req, res) => res.json(await read(req.user.id))),
);

router.put(
  '/',
  h(async (req, res) => {
    const v = parse(settingsSchema, req.body);
    await queryRun(
      `INSERT INTO settings (user_id, monthly_income, monthly_income_day, daily_allowance, monthly_savings_goal, starting_savings, currency)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         monthly_income = excluded.monthly_income,
         monthly_income_day = excluded.monthly_income_day,
         last_monthly_income_month = CASE WHEN settings.monthly_income_day != excluded.monthly_income_day OR settings.monthly_income = 0 THEN NULL ELSE settings.last_monthly_income_month END,
         daily_allowance = excluded.daily_allowance,
         monthly_savings_goal = excluded.monthly_savings_goal,
         starting_savings = excluded.starting_savings,
         currency = excluded.currency`,
      [
        req.user.id,
        toMinor(v.monthlyIncome),
        Number(v.monthlyIncomeDay || 1),
        toMinor(v.dailyAllowance),
        toMinor(v.monthlySavingsGoal),
        toMinor(v.startingSavings),
        v.currency,
      ],
    );
    res.json(await read(req.user.id));
  }),
);

router.patch(
  '/theme',
  h(async (req, res) => {
    const { theme } = parse(themeSchema, req.body);
    await queryRun(
      `INSERT INTO settings (user_id, theme)
       VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET theme = excluded.theme`,
      [req.user.id, theme],
    );
    res.json(await read(req.user.id));
  }),
);

router.put(
  '/caps',
  h(async (req, res) => {
    const clean = parseCaps(JSON.stringify(req.body?.categoryCaps ?? {}));
    await queryRun(
      `INSERT INTO settings (user_id, category_caps)
       VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET category_caps = excluded.category_caps`,
      [req.user.id, JSON.stringify(clean)],
    );
    res.json(await read(req.user.id));
  }),
);

export default router;
