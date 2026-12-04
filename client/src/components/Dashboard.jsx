import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { EXPENSE_CATEGORIES, clamp, money, todayISO } from '../lib/format.js';
import { CategoryChart, MonthTrendChart, WeekChart } from './Charts.jsx';
import TransactionForm from './TransactionForm.jsx';

const CATEGORY_RULES = [
  { category: 'Food', re: /\b(swiggy|zomato|chai|tea|coffee|lunch|dinner|breakfast|snacks?|food|mess|canteen|pizza|burger|biryani|maggi|juice|cafe|blinkit|zepto|instamart|grocery|groceries|milk|eggs?|oats|water)\b/i },
  { category: 'Transport', re: /\b(auto|uber|ola|rapido|metro|bus|ksrtc|bmtc|petrol|fuel|diesel|cab|train|ticket|flight|parking|toll|bike)\b/i },
  { category: 'Shopping', re: /\b(amazon|flipkart|myntra|ajio|meesho|clothes|shirt|shoes|slippers|shopping|mall|watch|bag)\b/i },
  { category: 'Rent', re: /\b(rent|pg|hostel)\b/i },
  { category: 'Utilities', re: /\b(wifi|internet|recharge|jio|airtel|vi|electricity|bill|gas|mobile|subscription|spotify|netflix|youtube)\b/i },
  { category: 'Health', re: /\b(gym|protein|medicine|pharmacy|doctor|hospital|medical|clinic|health|creatine)\b/i },
  { category: 'Entertainment', re: /\b(movie|cinema|bookmyshow|pvr|inox|game|gaming|outing|party|concert|bowling|turf)\b/i },
  { category: 'Education', re: /\b(book|books|xerox|print|printing|notes|course|exam|fee|fees|pen|stationery|college|lab)\b/i },
];

function parseQuickLog(raw) {
  const text = raw.trim();
  if (!text) return null;
  const match = text.match(/(?:^|\s)(?:₹|\$|rs\.?\s*)?(\d+(?:\.\d{1,2})?)(?:\s|$)/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const note = text.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  const isCash = /\bcash\b/i.test(text);
  const paymentMethod = isCash ? 'cash' : 'upi';

  let category = EXPENSE_CATEGORIES.includes('Other') ? 'Other' : EXPENSE_CATEGORIES[0];
  for (const rule of CATEGORY_RULES) {
    if (rule.re.test(text) && EXPENSE_CATEGORIES.includes(rule.category)) {
      category = rule.category;
      break;
    }
  }

  return {
    amount,
    category,
    paymentMethod,
    note: note || category,
  };
}

function QuickLogBar({ currency, onSaved }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  const parsed = parseQuickLog(input);

  async function submit(e) {
    e.preventDefault();
    if (!parsed || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      await api.post('/transactions', {
        type: 'expense',
        amount: parsed.amount,
        category: parsed.category,
        paymentMethod: parsed.paymentMethod,
        date: todayISO(),
        note: parsed.note,
      });
      setInput('');
      setStatus({ kind: 'ok', text: `Logged ${money(parsed.amount, currency)} under ${parsed.category} ✓` });
      onSaved?.();
    } catch (err) {
      setStatus({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-2.5 border border-indigo-100 dark:border-indigo-900/50">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="quick-log" className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          ⚡ Smart Quick-Log
        </label>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">Type &amp; hit Enter</span>
      </div>
      <div className="flex gap-2">
        <input
          id="quick-log"
          type="text"
          autoComplete="off"
          placeholder='e.g. "Swiggy 349" or "Auto 50 cash"'
          value={input}
          onChange={(e) => {
            setStatus(null);
            setInput(e.target.value);
          }}
          className="input flex-1"
        />
        <button
          type="submit"
          disabled={!parsed || busy}
          className="btn btn-primary shrink-0 px-4 disabled:opacity-40"
        >
          {busy ? '…' : 'Log'}
        </button>
      </div>
      {parsed && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            {parsed.category}
          </span>
          <span className="font-semibold">{money(parsed.amount, currency)}</span>
          <span className="text-slate-400">·</span>
          <span className="uppercase">{parsed.paymentMethod}</span>
          <span className="text-slate-400">·</span>
          <span className="truncate text-slate-500 dark:text-slate-400">{parsed.note}</span>
        </div>
      )}
      {status && (
        <p
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            status.kind === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
          }`}
        >
          {status.text}
        </p>
      )}
    </form>
  );
}

function CategoryCapsCard({ categories, caps, currency }) {
  const entries = Object.entries(caps || {}).filter(([, limit]) => Number(limit) > 0);
  if (entries.length === 0) return null;

  const spentMap = {};
  for (const item of categories || []) {
    const name = item.category ?? item.name;
    const val = Number(item.total ?? item.amount ?? item.spent ?? 0);
    if (name) spentMap[name] = val;
  }

  return (
    <section className="card space-y-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">Category caps</h3>
        <span className="text-xs text-slate-500 dark:text-slate-400">This month</span>
      </div>
      <div className="space-y-3">
        {entries.map(([cat, limit]) => {
          const spent = spentMap[cat] ?? 0;
          const pct = limit > 0 ? (spent / limit) * 100 : 0;
          const barColor =
            pct >= 100 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500';
          const textColor =
            pct >= 100
              ? 'text-rose-600 dark:text-rose-400'
              : pct >= 75
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-600 dark:text-slate-300';

          return (
            <div key={cat} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{cat}</span>
                <span className={`text-xs font-semibold ${textColor}`}>
                  {money(spent, currency)} / {money(limit, currency)} ({Math.round(pct)}%)
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${barColor}`}
                  style={{ width: `${clamp(pct, 0, 100)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function Dashboard({ month, refreshKey, currency, onChanged, onOpenSettings }) {
  const [data, setData] = useState(null);
  const [caps, setCaps] = useState({});
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    Promise.all([
      api.get(`/summary?month=${encodeURIComponent(month)}`),
      api.get('/settings').catch(() => ({ categoryCaps: {} })),
    ])
      .then(([d, s]) => {
        if (!alive) return;
        setData(d);
        setCaps(s?.categoryCaps ?? {});
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [month, refreshKey]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{error}</p>}

      {/* 1. Wallet Balance at the very top */}
      {data ? (
        <div className="card bg-gradient-to-br from-indigo-500 to-indigo-700 text-white shadow-md">
          <p className="text-xs font-medium uppercase tracking-wider text-indigo-100">Total Cash in Hand (Wallet Balance)</p>
          <h2 className="mt-1 text-3xl font-extrabold tracking-tight">
            {money(data.walletBalance ?? (data.income?.extra ?? 0) - data.spent, data.currency)}
          </h2>
          <p className="mt-1 text-xs text-indigo-200">
            Net cash remaining from all money received minus all expenses.
          </p>
        </div>
      ) : !error && (
        <div className="card h-28 animate-pulse bg-slate-200/70 dark:bg-slate-800/70" />
      )}

      {/* 2. Quick Log & Full Form */}
      <QuickLogBar currency={currency} onSaved={onChanged} />

      <section className="card">
        <h2 className="mb-3 text-lg font-semibold sm:mb-4">Log a transaction</h2>
        <TransactionForm currency={currency} onSaved={onChanged} />
      </section>

      {/* 3. Daily Stats & Charts */}
      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
            <div className="card border border-emerald-100 bg-white dark:border-emerald-900/40 dark:bg-slate-900">
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Money Received Today</span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                {money(data.todayReceived ?? 0, data.currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">From dad / transfers today</p>
            </div>

            <div className="card border border-rose-100 bg-white dark:border-rose-900/40 dark:bg-slate-900">
              <span className="text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">Money Spent Today</span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">
                {money(data.todaySpent ?? 0, data.currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Total daily expenses</p>
            </div>

            <div className="card border border-indigo-100 bg-white dark:border-indigo-900/40 dark:bg-slate-900">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Money Saved Today</span>
              <p className={`mt-1 text-2xl font-bold tracking-tight ${(data.todaySaved ?? ((data.todayReceived ?? 0) - (data.todaySpent ?? 0))) >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {money(data.todaySaved ?? ((data.todayReceived ?? 0) - (data.todaySpent ?? 0)), data.currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Leftover from today</p>
            </div>
          </div>

          <div className="grid gap-5 sm:gap-6 lg:grid-cols-2">
            <MonthTrendChart series={data.dailySeries} currency={data.currency} />
            <WeekChart week={data.week} dailyBudget={data.dailyBudget} currency={data.currency} />
          </div>
          <CategoryCapsCard categories={data.categories} caps={caps} currency={data.currency} />
          <CategoryChart categories={data.categories} currency={data.currency} />
          {data.setupNeeded && (
            <div className="flex flex-col gap-3 rounded-2xl bg-indigo-50 p-4 text-indigo-900 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-200 dark:ring-indigo-900/60 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm">
                <strong>Finish setup:</strong> add your daily allowance (or monthly income) and savings goal so budgets and progress can be calculated.
              </p>
              <button onClick={onOpenSettings} className="btn btn-primary w-full sm:w-auto">Open settings</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
