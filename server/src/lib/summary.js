import { db } from '../db.js';
import { addDays, monthBounds, monthOf, todayStr } from './dates.js';
import { fromMinor } from './money.js';

const qSettings = db.prepare(
  `SELECT monthly_income, daily_allowance, monthly_savings_goal, starting_savings, currency
   FROM settings WHERE user_id = ?`,
);
const qMonthTotals = db.prepare(
  `SELECT type, SUM(amount) AS t FROM transactions
   WHERE user_id = ? AND date >= ? AND date < ? GROUP BY type`,
);
const qDaily = db.prepare(
  `SELECT date, SUM(amount) AS t FROM transactions
   WHERE user_id = ? AND type = 'expense' AND date >= ? AND date <= ? GROUP BY date`,
);
const qCategories = db.prepare(
  `SELECT category, SUM(amount) AS t FROM transactions
   WHERE user_id = ? AND type = 'expense' AND date >= ? AND date < ?
   GROUP BY category ORDER BY t DESC`,
);
const qDayReceived = db.prepare(`
  SELECT COALESCE(SUM(amount), 0) AS t FROM transactions
  WHERE user_id = ? AND type = 'income' AND date = ?
`);

const qWallet = db.prepare(`
  SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0) AS t
  FROM transactions WHERE user_id = ?
`);

const qDaySpent = db.prepare(
  `SELECT COALESCE(SUM(amount), 0) AS t FROM transactions
   WHERE user_id = ? AND type = 'expense' AND date = ?`,
);

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * Money coming in has three parts:
 *  - monthly income (optional fixed amount, counted in full for the month)
 *  - daily allowance x days elapsed (e.g. money a parent gives every day; accrues automatically)
 *  - money received: one-off income entries you log
 * "Expected" income is the full-month figure used for budgeting; "received" is what has arrived so far.
 */
export function buildSummary(userId, month, today = todayStr()) {
  const s = qSettings.get(userId) ?? {
    monthly_income: 0,
    daily_allowance: 0,
    monthly_savings_goal: 0,
    starting_savings: 0,
    currency: '₹',
  };
  const { start, endExclusive, daysInMonth } = monthBounds(month);
  const currentMonth = monthOf(today);
  const relation = month === currentMonth ? 'current' : month < currentMonth ? 'past' : 'future';
  const daysElapsed =
    relation === 'current' ? Number(today.slice(8, 10)) : relation === 'past' ? daysInMonth : 0;

  const totals = Object.fromEntries(qMonthTotals.all(userId, start, endExclusive).map((r) => [r.type, r.t]));
  const extraIncome = totals.income ?? 0;
  const spent = totals.expense ?? 0;

  const allowanceMonth = s.daily_allowance * daysInMonth;
  const allowanceSoFar = s.daily_allowance * daysElapsed;
  const income = s.monthly_income + allowanceMonth + extraIncome; // expected for the whole month
  const received = s.monthly_income + allowanceSoFar + extraIncome; // arrived so far

  const goal = s.monthly_savings_goal;
  const budget = Math.max(income - goal, 0); // what you may spend and still hit the goal
  const dailyBudget = budget / daysInMonth;
  const paceAllowance = dailyBudget * daysElapsed;

  const savedSoFar = received - spent;
  const projectedSpend =
    relation === 'current' && daysElapsed > 0 ? (spent / daysElapsed) * daysInMonth : spent;
  const projectedSavings = income - projectedSpend;
  const goalOnTrack = relation === 'current' ? projectedSavings >= goal : savedSoFar >= goal;

  let status = 'on_track';
  if (spent > budget) status = 'over_budget';
  else if (relation === 'current' && spent > paceAllowance + 1) status = 'above_pace';

  const todayReceived = qDayReceived.get(userId, today).t;
  const todaySpentVal = qDaySpent.get(userId, today).t;
  const walletTotal = (s.starting_savings || 0) + qWallet.get(userId).t;


  // Month chart: daily spend plus cumulative spend vs. the budget pace.
  const dailyMap = new Map(qDaily.all(userId, start, addDays(endExclusive, -1)).map((r) => [r.date, r.t]));
  let cum = 0;
  const dailySeries = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const daySpent = dailyMap.get(date) ?? 0;
    cum += daySpent;
    const hasData = relation === 'past' || (relation === 'current' && day <= daysElapsed);
    dailySeries.push({
      date,
      day,
      spent: fromMinor(daySpent),
      cumSpent: hasData ? fromMinor(cum) : null,
      cumBudget: fromMinor(dailyBudget * day),
    });
  }

  // Last 7 days ending today (independent of the selected month).
  const weekStart = addDays(today, -6);
  const weekMap = new Map(qDaily.all(userId, weekStart, today).map((r) => [r.date, r.t]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    return { date, spent: fromMinor(weekMap.get(date) ?? 0) };
  });

  const catRows = qCategories.all(userId, start, endExclusive);
  const categories = catRows.map((r) => ({
    category: r.category,
    amount: fromMinor(r.t),
    share: spent > 0 ? r.t / spent : 0,
  }));

  return {
    month,
    today,
    relation,
    daysInMonth,
    daysElapsed,
    currency: s.currency,
    setupNeeded: s.monthly_income === 0 && s.daily_allowance === 0 && s.monthly_savings_goal === 0,
    income: {
      baseline: fromMinor(s.monthly_income),
      dailyAllowance: fromMinor(s.daily_allowance),
      allowanceSoFar: fromMinor(allowanceSoFar),
      extra: fromMinor(extraIncome),
      total: fromMinor(income),
    },
    received: fromMinor(received),
    spent: fromMinor(spent),
    goal: fromMinor(goal),
    budget: fromMinor(budget),
    remainingBudget: fromMinor(budget - spent),
    dailyBudget: fromMinor(dailyBudget),
    paceAllowance: fromMinor(paceAllowance),
    walletBalance: fromMinor(walletTotal),
    todayReceived: fromMinor(todayReceived),
    todaySpent: fromMinor(todaySpentVal),
    todaySaved: fromMinor(todayReceived - todaySpentVal),

    todayRemaining: fromMinor(dailyBudget - todaySpent),
    budgetUsed: budget > 0 ? clamp(spent / budget, 0, 10) : spent > 0 ? 1 : 0,
    savedSoFar: fromMinor(savedSoFar),
    goalProgress: goal > 0 ? savedSoFar / goal : null,
    projectedSpend: fromMinor(projectedSpend),
    projectedSavings: fromMinor(projectedSavings),
    goalOnTrack,
    status,
    dailySeries,
    week,
    categories,
  };
}
