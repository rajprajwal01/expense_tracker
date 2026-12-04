import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { CATEGORY_COLORS, EXPENSE_CATEGORIES, money, monthLabel, shortDate } from '../lib/format.js';
import TransactionForm from './TransactionForm.jsx';

export default function TransactionsPage({ month, refreshKey, currency, onChanged }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ month, limit: '500' });
    if (typeFilter !== 'all') params.set('type', typeFilter);
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
    if (methodFilter !== 'all') params.set('paymentMethod', methodFilter);
    api
      .get(`/transactions?${params}`)
      .then((d) => {
        if (!alive) return;
        setItems(d.items);
        setTotal(d.total);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [month, refreshKey, typeFilter, categoryFilter, methodFilter]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (t) =>
        t.note.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.paymentMethod || 'upi').toLowerCase().includes(q),
    );
  }, [items, search]);

  async function remove(t) {
    if (!window.confirm(`Delete this ${t.type} of ${money(t.amount, currency)}?`)) return;
    try {
      await api.del(`/transactions/${t.id}`);
      if (editing?.id === t.id) setEditing(null);
      onChanged();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {editing && (<section className="card">
        <h2 className="mb-3 text-lg font-semibold sm:mb-4">Edit transaction</h2>
        <TransactionForm
          key={editing?.id ?? 'new'}
          initial={editing}
          currency={currency}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      </section>)}

      <section className="card">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Transaction History</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {monthLabel(month)} · {total} transaction{total === 1 ? '' : 's'}
              {total > items.length && ` (showing the latest ${items.length})`}
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <input
              type="search"
              aria-label="Search notes"
              placeholder="Search…"
              value={search}
              maxLength={60}
              onChange={(e) => setSearch(e.target.value)}
              className="input col-span-2 sm:w-36"
            />
            <select aria-label="Filter by type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input sm:w-auto">
              <option value="all">All types</option>
              <option value="expense">Expenses</option>
              <option value="income">Income</option>
            </select>
            <select aria-label="Filter by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="input sm:w-auto">
              <option value="all">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <div className="col-span-2 flex gap-1.5 text-xs font-medium sm:col-span-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'upi', label: 'UPI' },
                { id: 'cash', label: 'Cash' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethodFilter(m.id)}
                  className={`flex-1 rounded-lg px-2.5 py-2 transition sm:flex-none sm:py-1.5 ${
                    methodFilter === m.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{error}</p>}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">No transactions to show.</p>
        )}

        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {visible.map((t) => {
            const isCash = t.paymentMethod === 'cash';
            return (
              <li key={t.id} className="flex items-center gap-2.5 py-2.5 sm:gap-3 sm:py-3">
                <span
                  className="h-8 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: CATEGORY_COLORS[t.category] ?? '#64748b' }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-medium">{t.note || t.category}</p>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        isCash
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300'
                          : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                      }`}
                    >
                      {isCash ? 'Cash' : 'UPI'}
                    </span>
                  </div>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {shortDate(t.date)} · {t.category}
                  </p>
                </div>

                <p className={`shrink-0 text-sm font-semibold ${t.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500 dark:text-rose-400'}`}>
                  {t.type === 'income' ? '+' : '−'}
                  {money(t.amount, currency)}
                </p>

                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => { setEditing(t); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    aria-label="Edit transaction"
                    title="Edit"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-400"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(t)}
                    aria-label="Delete transaction"
                    title="Delete"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18" />
                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      <line x1="10" y1="11" x2="10" y2="17" />
                      <line x1="14" y1="11" x2="14" y2="17" />
                    </svg>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
