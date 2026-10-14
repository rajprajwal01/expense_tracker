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
  const [search, setSearch] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ month, limit: '500' });
    if (typeFilter !== 'all') params.set('type', typeFilter);
    if (categoryFilter !== 'all') params.set('category', categoryFilter);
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
  }, [month, refreshKey, typeFilter, categoryFilter]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((t) => t.note.toLowerCase().includes(q) || t.category.toLowerCase().includes(q));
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
      <section className="card">
        <h2 className="mb-3 text-lg font-semibold sm:mb-4">{editing ? 'Edit transaction' : 'Add a transaction'}</h2>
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
      </section>

      <section className="card">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{monthLabel(month)}</h2>
            <p className="text-sm text-slate-500">
              {total} transaction{total === 1 ? '' : 's'}
              {total > items.length && ` (showing the latest ${items.length})`}
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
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
          </div>
        </div>

        {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">No transactions to show.</p>
        )}

        <ul className="divide-y divide-slate-100">
          {visible.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <span
                className="h-9 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: CATEGORY_COLORS[t.category] ?? '#64748b' }}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.note || t.category}</p>
                <p className="text-xs text-slate-500">
                  {shortDate(t.date)} · {t.category}
                </p>
              </div>
              <p className={`shrink-0 text-sm font-semibold ${t.type === 'income' ? 'text-emerald-600' : 'text-slate-900'}`}>
                {t.type === 'income' ? '+' : '−'}
                {money(t.amount, currency)}
              </p>
              {/* On phones the actions sit on their own row as large touch targets */}
              <div className="flex w-full gap-2 sm:w-auto sm:gap-1">
                <button onClick={() => { setEditing(t); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="btn btn-secondary flex-1 sm:flex-none sm:px-2.5 sm:py-1 sm:text-xs">
                  Edit
                </button>
                <button onClick={() => remove(t)} className="btn btn-danger flex-1 sm:flex-none sm:px-2.5 sm:py-1 sm:text-xs">
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
