import { useState } from 'react';
import { api } from '../api.js';
import { EXPENSE_CATEGORIES, todayISO } from '../lib/format.js';
import { validateTransaction } from '../lib/validate.js';

const QUICK_PRESETS = [
  { label: 'Tea', amount: '15', category: 'Food', note: 'Tea' },
  { label: 'Snacks', amount: '30', category: 'Food', note: 'Snacks' },
  { label: 'Auto', amount: '50', category: 'Transport', note: 'Auto' },
  { label: 'Lunch', amount: '80', category: 'Food', note: 'Lunch' },
  { label: 'Petrol', amount: '200', category: 'Transport', note: 'Petrol' },
];

export default function TransactionForm({ initial, currency = '₹', onSaved, onCancel }) {
  const editing = Boolean(initial?.id);
  const [type, setType] = useState(initial?.type ?? 'expense');
  const [paymentMethod, setPaymentMethod] = useState(initial?.paymentMethod ?? 'upi');
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [category, setCategory] = useState(initial?.type === 'expense' ? initial.category : 'Food');
  const [date, setDate] = useState(initial?.date ?? todayISO());
  const [note, setNote] = useState(initial?.note ?? '');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  function applyPreset(p) {
    setType('expense');
    setAmount(p.amount);
    if (EXPENSE_CATEGORIES.includes(p.category)) setCategory(p.category);
    setNote(p.note);
    setErrors({});
  }

  async function submit(e) {
    e.preventDefault();
    setServerError('');
    const errs = validateTransaction({ type, amount, category, date, note }, EXPENSE_CATEGORIES);
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const payload = {
      type,
      paymentMethod,
      amount: Number(amount.trim()),
      date,
      note: note.trim(),
      ...(type === 'expense' ? { category } : {}),
    };

    setBusy(true);
    try {
      if (editing) await api.put(`/transactions/${initial.id}`, payload);
      else await api.post('/transactions', payload);
      if (!editing) {
        setAmount('');
        setNote('');
      }
      onSaved?.();
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isExpense = type === 'expense';

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 rounded-lg bg-slate-100 p-1 text-sm font-medium sm:inline-flex sm:flex-none dark:bg-slate-800" role="group" aria-label="Transaction type">
          {['expense', 'income'].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              aria-pressed={type === t}
              className={`min-h-[40px] flex-1 rounded-md px-3 py-1.5 capitalize transition sm:min-h-0 sm:flex-none ${
                type === t
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t === 'income' ? 'Money received' : 'Expense'}
            </button>
          ))}
        </div>

        <div className="flex rounded-lg bg-slate-100 p-1 text-sm font-medium dark:bg-slate-800" role="group" aria-label="Payment method">
          {[
            { id: 'upi', label: 'UPI' },
            { id: 'cash', label: 'Cash' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setPaymentMethod(m.id)}
              aria-pressed={paymentMethod === m.id}
              className={`min-h-[40px] rounded-md px-3 py-1.5 transition sm:min-h-0 ${
                paymentMethod === m.id
                  ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-indigo-300'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {!editing && isExpense && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Quick fill:</span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applyPreset(p)}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-indigo-950 dark:hover:text-indigo-300"
            >
              {p.label} {currency}{p.amount}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4 lg:grid-cols-4">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor="tx-amount" className="label">Amount ({currency})</label>
          <input
            id="tx-amount"
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            maxLength={13}
            placeholder="0.00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`input ${errors.amount ? 'input-error' : ''}`}
            aria-invalid={Boolean(errors.amount)}
          />
          {errors.amount && <p className="field-error">{errors.amount}</p>}
        </div>

        {isExpense && (
          <div className="col-span-1">
            <label htmlFor="tx-category" className="label">Category</label>
            <select
              id="tx-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={`input ${errors.category ? 'input-error' : ''}`}
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {errors.category && <p className="field-error">{errors.category}</p>}
          </div>
        )}

        <div className={isExpense ? 'col-span-1' : 'col-span-2 sm:col-span-1'}>
          <label htmlFor="tx-date" className="label">Date</label>
          <input
            id="tx-date"
            type="date"
            value={date}
            min="2000-01-01"
            max="2100-12-31"
            onChange={(e) => setDate(e.target.value)}
            className={`input ${errors.date ? 'input-error' : ''}`}
            aria-invalid={Boolean(errors.date)}
          />
          {errors.date && <p className="field-error">{errors.date}</p>}
        </div>

        <div className={isExpense ? 'col-span-2 sm:col-span-1' : 'col-span-2'}>
          <label htmlFor="tx-note" className="label">Note (optional)</label>
          <input
            id="tx-note"
            enterKeyHint="done"
            maxLength={200}
            autoComplete="off"
            placeholder={isExpense ? 'e.g. lunch with team' : 'e.g. extra from dad'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={`input ${errors.note ? 'input-error' : ''}`}
          />
          {errors.note && <p className="field-error">{errors.note}</p>}
        </div>
      </div>

      {serverError && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{serverError}</p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={busy} className="btn btn-primary w-full sm:w-auto">
          {busy ? 'Saving…' : editing ? 'Save changes' : isExpense ? 'Add expense' : 'Add money received'}
        </button>
        {editing && (
          <button type="button" onClick={onCancel} className="btn btn-secondary w-full sm:w-auto">Cancel</button>
        )}
      </div>
    </form>
  );
}
