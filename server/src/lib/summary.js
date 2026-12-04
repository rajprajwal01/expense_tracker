import { queryAll, queryGet, queryRun } from '../db.js';
import { addDays, monthBounds, monthOf, todayStr } from './dates.js';
import { fromMinor } from './money.js';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export async function buildSummary(userId, month, today = todayStr()) {
  const { start, endExclusive, daysInMonth } = monthBounds(month);
  const weekStart = addDays(today, -6);

  // Auto-log recurring Daily Allowance & Monthly Income as real transactions
  const autoCfg = await queryGet(
    `SELECT monthly_income, monthly_income_day, daily_allowance, last_allowance_date, last_monthly_income_month
     FROM settings WHERE user_id = ?`,
    [userId],
  );
  if (autoCfg) {
    const da = Number(autoCfg.daily_allowance || 0);
    if (da > 0 && autoCfg.last_allowance_date !== today) {
      await queryRun(
        `INSERT INTO transactions (user_id, type, amount, category, payment_method, date, note)
         VALUES (?, 'income', ?, 'Income', 'upi', ?, 'Daily allowance')`,
        [userId, da, today],
      );
      await queryRun(`UPDATE settings SET last_allowance_date = ? WHERE user_id = ?`, [today, userId]);
    }
    const mi = Number(autoCfg.monthly_income || 0);
    const curMonth = today.slice(0, 7);
    const curDay = Number(today.slice(8, 10));
    const curMonthDays = monthBounds(curMonth).daysInMonth;
    const payDay = Math.min(Math.max(Number(autoCfg.monthly_income_day || 1), 1), curMonthDays);
    if (mi > 0 && curDay >= payDay && autoCfg.last_monthly_income_month !== curMonth) {
      const payDate = `${curMonth}-${String(payDay).padStart(2, '0')}`;
      await queryRun(
        `INSERT INTO transactions (user_id, type, amount, category, payment_method, date, note)
         VALUES (?, 'income', ?, 'Income', 'upi', ?, 'Monthly income')`,
        [userId, mi, payDate],
      );
      await queryRun(`UPDATE settings SET last_monthly_income_month = ? WHERE user_id = ?`, [curMonth, userId]);
    }
  }

  const [settingsRow, monthTotalRows, dayRecRow, daySpentRow, walletRow, dailyRows, weekRows, catRows] =
    await Promise.all([
      queryGet(
        `SELECT monthly_income, daily_allowance, monthly_savings_goal, starting_savings, currency
         FROM settings WHERE user_id = ?`,
        [userId],
      ),
      // Exclude auto-logged allowance/monthly income here so they aren't double-counted with settings
      queryAll(
        `SELECT type, SUM(amount) AS t FROM transactions
         WHERE user_id = ? AND date >= ? AND date < ?
           AND NOT (type = 'income' AND note IN ('Daily allowance', 'Monthly income'))
         GROUP BY type`,
        [userId, start, endExclusive],
      ),
      queryGet(
        `SELECT COALESCE(SUM(amount), 0) AS t FROM transactions
         WHERE user_id = ? AND type = 'income' AND date = ?`,
        [userId, today],
      ),
      queryGet(
        `SELECT COALESCE(SUM(amount), 0) AS t FROM transactions
         WHERE user_id = ? AND type = 'expense' AND date = ?`,
        [userId, today],
      ),
      queryGet(
        `SELECT COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE -amount END), 0) AS t
         FROM transactions WHERE user_id = ?`,
        [userId],
      ),
      queryAll(
        `SELECT date, SUM(amount) AS t FROM transactions
         WHERE user_id = ? AND type = 'expense' AND date >= ? AND date <= ? GROUP BY date`,
        [userId, start, addDays(endExclusive, -1)],
      ),
      queryAll(
        `SELECT date, SUM(amount) AS t FROM transactions
         WHERE user_id = ? AND type = 'expense' AND date >= ? AND date <= ? GROUP BY date`,
        [userId, weekStart, today],
      ),
      queryAll(
        `SELECT category, SUM(amount) AS t FROM transactions
         WHERE user_id = ? AND type = 'expense' AND date >= ? AND date < ?
         GROUP BY category ORDER BY t DESC`,
        [userId, start, endExclusive],
      ),
    ]);

  const s = settingsRow ?? {
    monthly_income: 0,
    daily_allowance: 0,
    monthly_savings_goal: 0,
    starting_savings: 0,
    currency: '₹',
  };

  const currentMonth = monthOf(today);
  const relation = month === currentMonth ? 'current' : month < currentMonth ? 'past' : 'future';
  const daysElapsed =
    relation === 'current' ? Number(today.slice(8, 10)) : relation === 'past' ? daysInMonth : 0;

  const totals = Object.fromEntries(monthTotalRows.map((r) => [r.type, Number(r.t)]));
  const extraIncome = totals.income ?? 0;
  const spent = totals.expense ?? 0;

  const allowanceMonth = Number(s.daily_allowance) * daysInMonth;
  const allowanceSoFar = Number(s.daily_allowance) * daysElapsed;
  const income = Number(s.monthly_income) + allowanceMonth + extraIncome;
  const received = Number(s.monthly_income) + allowanceSoFar + extraIncome;

  const goal = Number(s.monthly_savings_goal);
  const budget = Math.max(income - goal, 0);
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

  const todayReceived = Number(dayRecRow?.t ?? 0);
  const todaySpent = Number(daySpentRow?.t ?? 0);
  const walletTotal = Number(s.starting_savings || 0) + Number(walletRow?.t ?? 0);

  const dailyMap = new Map(dailyRows.map((r) => [r.date, Number(r.t)]));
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

  const weekMap = new Map(weekRows.map((r) => [r.date, Number(r.t)]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(weekStart, i);
    return { date, spent: fromMinor(weekMap.get(date) ?? 0) };
  });

  const categories = catRows.map((r) => ({
    category: r.category,
    amount: fromMinor(Number(r.t)),
    share: spent > 0 ? Number(r.t) / spent : 0,
  }));

  return {
    month,
    today,
    relation,
    daysInMonth,
    daysElapsed,
    currency: s.currency,
    setupNeeded:
      Number(s.monthly_income) === 0 &&
      Number(s.daily_allowance) === 0 &&
      Number(s.monthly_savings_goal) === 0,
    income: {
      baseline: fromMinor(Number(s.monthly_income)),
      dailyAllowance: fromMinor(Number(s.daily_allowance)),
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
    todaySpent: fromMinor(todaySpent),
    todaySaved: fromMinor(todayReceived - todaySpent),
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
