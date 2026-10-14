import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { clamp, money, monthLabel } from '../lib/format.js';
import { CategoryChart, MonthTrendChart, WeekChart } from './Charts.jsx';
import TransactionForm from './TransactionForm.jsx';

const STATUS_STYLES = {
  on_track: { box: 'bg-emerald-50 ring-emerald-200 text-emerald-900', dot: 'bg-emerald-500', title: 'On track' },
  above_pace: { box: 'bg-amber-50 ring-amber-200 text-amber-900', dot: 'bg-amber-500', title: 'Spending above pace' },
  over_budget: { box: 'bg-rose-50 ring-rose-200 text-rose-900', dot: 'bg-rose-500', title: 'Over budget' },
};

function statusMessage(d) {
  const c = d.currency;
  const m = (n) => money(n, c);
  if (d.status === 'over_budget') {
    const shortBy = d.goal - d.savedSoFar;
    return d.goal > 0 && shortBy > 0
      ? `You've spent ${m(d.spent)}, which is ${m(d.spent - d.budget)} over your ${m(d.budget)} budget. The ${m(d.goal)} savings goal is ${m(shortBy)} short.`
      : `You've spent ${m(d.spent)} against a ${m(d.budget)} budget.`;
  }
  if (d.status === 'above_pace') {
    return `${m(d.spent)} spent vs ${m(d.paceAllowance)} planned by day ${d.daysElapsed}. You still have ${m(d.remainingBudget)} of your ${m(d.budget)} budget, so ease off a little.`;
  }
  if (d.relation === 'current') {
    return `${m(d.spent)} spent of ${m(d.budget)}. ${m(d.remainingBudget)} left, and you're within the plan for day ${d.daysElapsed}.`;
  }
  return `${m(d.spent)} spent of ${m(d.budget)} budget.`;
}

function StatusBanner({ data }) {
  const s = STATUS_STYLES[data.status];
  return (
    <div className={`flex items-start gap-3 rounded-2xl p-3.5 ring-1 sm:p-4 ${s.box}`} role="status">
      <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${s.dot}`} />
      <div>
        <p className="font-semibold">{s.title}</p>
        <p className="text-sm opacity-90">{statusMessage(data)}</p>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub, children, className = '' }) {
  return (
    <div className={`card min-w-0 ${className}`}>
      <p className="text-xs text-slate-500 sm:text-sm">{label}</p>
      <p className="mt-1 break-words text-xl font-bold tracking-tight sm:text-2xl">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
      {children}
    </div>
  );
}

// Received / spent / saved for the selected month, in one place.
function MonthMoneyCard({ data, month }) {
  const c = data.currency;
  const saved = data.savedSoFar;
  const { dailyAllowance, allowanceSoFar, baseline, extra } = data.income;

  const parts = [];
  if (dailyAllowance > 0) {
    parts.push(`${money(dailyAllowance, c)}/day × ${data.daysElapsed} day${data.daysElapsed === 1 ? '' : 's'} = ${money(allowanceSoFar, c)}`);
  }
  if (baseline > 0) parts.push(`${money(baseline, c)} monthly`);
  if (extra > 0) parts.push(`${money(extra, c)} logged`);

  const Row = ({ label, value, tone = 'text-slate-900', big = false }) => (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-sm text-slate-500">{label}</span>
      <span className={`${big ? 'text-xl sm:text-2xl' : 'text-base'} font-bold tracking-tight ${tone}`}>{value}</span>
    </div>
  );

  return (
    <div className="card min-w-0">
      <p className="mb-3 text-xs text-slate-500 sm:text-sm">{monthLabel(month)}</p>
      <div className="space-y-2">
        <Row label="Received" value={money(data.received, c)} tone="text-emerald-600" />
        <Row label="Spent" value={money(data.spent, c)} />
        <div className="border-t border-slate-100 pt-2">
          <Row label="Saved" value={money(saved, c)} tone={saved >= 0 ? 'text-indigo-600' : 'text-rose-600'} big />
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {parts.length ? `Received = ${parts.join(' + ')}. ` : 'Add a daily allowance in Settings, or log money received. '}
        {data.budget > 0 && `${money(data.remainingBudget, c)} left of your ${money(data.budget, c)} budget.`}
      </p>
    </div>
  );
}

function ProgressBar({ percent, color, tick }) {
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className={`h-full rounded-full transition-all ${color}`}
        style={{ width: `${clamp(percent, 0, 100)}%` }}
        role="progressbar"
        aria-valuenow={Math.round(clamp(percent, 0, 100))}
        aria-valuemin={0}
        aria-valuemax={100}
      />
      {tick != null && (
        <div className="absolute top-0 h-full w-0.5 bg-slate-700/60" style={{ left: `${clamp(tick, 0, 100)}%` }} />
      )}
    </div>
  );
}

function GoalCard({ data, onOpenSettings }) {
  const c = data.currency;
  if (data.goal <= 0) {
    return (
      <div className="card">
        <h3 className="font-semibold">Monthly savings goal</h3>
        <p className="mt-2 text-sm text-slate-600">
          Set a monthly savings goal to see how close you are to hitting it.
        </p>
        <button onClick={onOpenSettings} className="btn btn-primary mt-3">Set a goal</button>
      </div>
    );
  }

  const goalPct = (data.savedSoFar / data.goal) * 100;
  const barColor =
    data.status === 'over_budget' ? 'bg-rose-500' : data.goalOnTrack ? 'bg-emerald-500' : 'bg-amber-500';
  const pacePct = (data.daysElapsed / data.daysInMonth) * 100;
  const usedPct = data.budget > 0 ? (data.spent / data.budget) * 100 : data.spent > 0 ? 100 : 0;

  return (
    <div className="card space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Monthly savings goal</h3>
        <span className="text-sm text-slate-500">Goal: {money(data.goal, c)}</span>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span className="font-medium">
            {money(Math.max(data.savedSoFar, 0), c)} <span className="font-normal text-slate-500">saved so far</span>
          </span>
          <span className="text-slate-500">{Math.round(clamp(goalPct, 0, 999))}% of goal</span>
        </div>
        <ProgressBar percent={goalPct} color={barColor} />
        <p className="mt-2 text-xs text-slate-500">
          Received {money(data.received, c)} minus spending {money(data.spent, c)}.
          {data.relation === 'current' && (
            <>
              {' '}At this pace you'd finish the month with{' '}
              <strong className={data.goalOnTrack ? 'text-emerald-700' : 'text-rose-700'}>
                {money(data.projectedSavings, c)}
              </strong>{' '}
              saved ({data.goalOnTrack ? 'goal on track' : 'goal at risk'}).
            </>
          )}
        </p>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          <span className="font-medium">
            Budget used <span className="font-normal text-slate-500">({money(data.spent, c)} of {money(data.budget, c)})</span>
          </span>
          <span className="text-slate-500">{Math.round(usedPct)}%</span>
        </div>
        <ProgressBar
          percent={usedPct}
          color={usedPct > 100 ? 'bg-rose-500' : data.status === 'above_pace' ? 'bg-amber-500' : 'bg-indigo-500'}
          tick={data.relation === 'current' ? pacePct : null}
        />
        {data.relation === 'current' && (
          <p className="mt-2 text-xs text-slate-500">The dark tick shows where you'd be if you spent evenly through the month.</p>
        )}
      </div>
    </div>
  );
}

export default function Dashboard({ month, refreshKey, currency, onChanged, onOpenSettings }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    api
      .get(`/summary?month=${encodeURIComponent(month)}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [month, refreshKey]);

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="card">
        <h2 className="mb-3 text-lg font-semibold sm:mb-4">Log a transaction</h2>
        <TransactionForm currency={currency} onSaved={onChanged} />
      </section>

      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="text-sm text-slate-500">Loading…</p>}

      {data && (
        <>
          {data.setupNeeded && (
            <div className="flex flex-col gap-3 rounded-2xl bg-indigo-50 p-4 text-indigo-900 ring-1 ring-indigo-200 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                <strong>Finish setup:</strong> add your daily allowance (or monthly income) and savings goal so budgets and progress can be calculated.
              </p>
              <button onClick={onOpenSettings} className="btn btn-primary w-full sm:w-auto">Open settings</button>
            </div>
          )}

          <StatusBanner data={data} />

          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <StatCard
              label="Today"
              value={money(data.todaySpent, data.currency)}
              sub={
                data.dailyBudget > 0
                  ? data.todayRemaining >= 0
                    ? `${money(data.todayRemaining, data.currency)} left of ${money(data.dailyBudget, data.currency)} daily budget`
                    : `${money(-data.todayRemaining, data.currency)} over the ${money(data.dailyBudget, data.currency)} daily budget`
                  : 'No daily budget set'
              }
            >
              {data.dailyBudget > 0 && (
                <div className="mt-3">
                  <ProgressBar
                    percent={(data.todaySpent / data.dailyBudget) * 100}
                    color={data.todaySpent > data.dailyBudget ? 'bg-rose-500' : 'bg-indigo-500'}
                  />
                </div>
              )}
            </StatCard>
            <MonthMoneyCard data={data} month={month} />
          </div>

          <GoalCard data={data} onOpenSettings={onOpenSettings} />

          <div className="grid gap-5 sm:gap-6 lg:grid-cols-2">
            <MonthTrendChart series={data.dailySeries} currency={data.currency} />
            <WeekChart week={data.week} dailyBudget={data.dailyBudget} currency={data.currency} />
          </div>
          <CategoryChart categories={data.categories} currency={data.currency} />
        </>
      )}
    </div>
  );
}
