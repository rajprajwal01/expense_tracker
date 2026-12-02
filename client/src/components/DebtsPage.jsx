import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { clamp, money, shortDate, todayISO } from '../lib/format.js';

const PHONE_STORAGE_KEY = 'ledgerly_person_phones';

function loadPhones() {
  try {
    return JSON.parse(localStorage.getItem(PHONE_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function savePhone(name, phone) {
  const clean = phone.replace(/\D/g, '');
  if (!name.trim() || !clean) return;
  const map = loadPhones();
  map[name.trim().toLowerCase()] = clean;
  try {
    localStorage.setItem(PHONE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

function formatWaPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 10 ? `91${digits}` : digits;
}

function PaymentForm({ debt, currency, onSaved, onCancel }) {
  const [amount, setAmount] = useState(String(debt.remainingAmount));
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid amount');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/debts/${debt.id}/payments`, {
        amount: num,
        paymentMethod,
        date,
        note: note.trim(),
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-slate-800/70 dark:ring-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          {debt.type === 'borrow' ? `Record payment to ${debt.person}` : `Record repayment from ${debt.person}`}
        </p>
        <div className="flex rounded-lg bg-slate-200/70 p-0.5 text-xs font-medium dark:bg-slate-900">
          {[
            { id: 'upi', label: 'UPI' },
            { id: 'cash', label: 'Cash' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setPaymentMethod(m.id)}
              className={`rounded-md px-2.5 py-1 transition ${
                paymentMethod === m.id
                  ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-indigo-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <input
          inputMode="decimal"
          placeholder={`Amount (${currency})`}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="input"
        />
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="input"
        />
        <input
          placeholder="Note (optional)"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="input col-span-2 sm:col-span-1"
        />
      </div>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="btn btn-primary flex-1 sm:flex-none sm:px-3 sm:py-1.5 sm:text-xs">
          {busy ? 'Saving…' : 'Save payment'}
        </button>
        <button type="button" onClick={onCancel} className="btn btn-secondary flex-1 sm:flex-none sm:px-3 sm:py-1.5 sm:text-xs">
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function DebtsPage({ currency = '₹' }) {
  const [data, setData] = useState({ summary: { toReceive: 0, toPay: 0, net: 0 }, items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('active');
  const [payingId, setPayingId] = useState(null);
  const [phones, setPhones] = useState(() => loadPhones());

  const [type, setType] = useState('borrow');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [person, setPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setError('');
    try {
      const res = await api.get('/debts');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function addDebt(e) {
    e.preventDefault();
    setFormError('');
    if (!person.trim()) return setFormError('Enter a person name');
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return setFormError('Enter a valid amount');

    setBusy(true);
    try {
      await api.post('/debts', {
        type,
        person: person.trim(),
        amount: num,
        paymentMethod,
        date,
        note: note.trim(),
      });
      if (phone.trim()) {
        savePhone(person, phone);
        setPhones(loadPhones());
      }
      setPerson('');
      setPhone('');
      setAmount('');
      setNote('');
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function remindOnWhatsApp(d) {
    const key = d.person.trim().toLowerCase();
    let num = phones[key] || '';
    if (!num) {
      const entered = window.prompt(`Enter ${d.person}'s WhatsApp phone number (10 digits):`);
      if (!entered) return;
      const clean = entered.replace(/\D/g, '');
      if (clean.length < 10) {
        window.alert('Please enter a valid 10-digit phone number.');
        return;
      }
      savePhone(d.person, clean);
      setPhones(loadPhones());
      num = clean;
    }
    const waPhone = formatWaPhone(num);
    const amtText = money(d.remainingAmount, currency);
    const notePart = d.note ? ` (${d.note})` : "";
    const text = `Hey ${d.person}, friendly reminder for ${amtText}${notePart} — tracked on Ledgerly: https://expense-tracker-qfor.onrender.com`;
    window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  async function deleteDebt(d) {
    if (!window.confirm(`Delete ${d.type} record with ${d.person} (${money(d.amount, currency)})?`)) return;
    try {
      await api.del(`/debts/${d.id}`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function deletePayment(debtId, paymentId) {
    if (!window.confirm('Delete this repayment entry?')) return;
    try {
      await api.del(`/debts/${debtId}/payments/${paymentId}`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  const visible = data.items.filter((d) => {
    if (filter === 'active') return d.status !== 'settled';
    if (filter === 'settled') return d.status === 'settled';
    if (filter === 'lend') return d.type === 'lend';
    if (filter === 'borrow') return d.type === 'borrow';
    return true;
  });

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="card border border-emerald-100 dark:border-emerald-900/40">
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            To Receive (Lend)
          </span>
          <p className="mt-1 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
            {money(data.summary.toReceive, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">People owe you</p>
        </div>

        <div className="card border border-rose-100 dark:border-rose-900/40">
          <span className="text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
            To Pay (Borrowed)
          </span>
          <p className="mt-1 text-2xl font-bold tracking-tight text-rose-600 dark:text-rose-400">
            {money(data.summary.toPay, currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">You owe others</p>
        </div>
      </div>

      <section className="card">
        <h2 className="mb-3 text-lg font-semibold sm:mb-4">Add Lend / Borrow</h2>
        <form onSubmit={addDebt} noValidate className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-1 rounded-lg bg-slate-100 p-1 text-sm font-medium sm:inline-flex sm:flex-none dark:bg-slate-800">
              {[
                { id: 'borrow', label: 'Borrowed' },
                { id: 'lend', label: 'Lend' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setType(t.id)}
                  className={`min-h-[40px] flex-1 rounded-md px-3 py-1.5 transition sm:min-h-0 sm:flex-none ${
                    type === t.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex rounded-lg bg-slate-100 p-1 text-sm font-medium dark:bg-slate-800">
              {[
                { id: 'upi', label: 'UPI' },
                { id: 'cash', label: 'Cash' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMethod(m.id)}
                  className={`min-h-[40px] rounded-md px-3 py-1.5 transition sm:min-h-0 ${
                    paymentMethod === m.id
                      ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-indigo-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-x-4 lg:grid-cols-4">
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="debt-person" className="label">Person</label>
              <input
                id="debt-person"
                placeholder="e.g. Ravi"
                maxLength={80}
                value={person}
                onChange={(e) => {
                  const val = e.target.value;
                  setPerson(val);
                  const saved = phones[val.trim().toLowerCase()];
                  if (saved) setPhone(saved);
                }}
                className="input"
              />
            </div>

            {type === 'lend' && (
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="debt-phone" className="label">WhatsApp Phone</label>
                <input
                  id="debt-phone"
                  type="tel"
                  inputMode="tel"
                  placeholder="10-digit number"
                  maxLength={15}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))}
                  className="input"
                />
              </div>
            )}

            <div className="col-span-1">
              <label htmlFor="debt-amount" className="label">Amount ({currency})</label>
              <input
                id="debt-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="input"
              />
            </div>

            <div className="col-span-1">
              <label htmlFor="debt-date" className="label">Date</label>
              <input
                id="debt-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input"
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="debt-note" className="label">Note (optional)</label>
              <input
                id="debt-note"
                placeholder="e.g. dinner split"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="input"
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {formError}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn btn-primary w-full sm:w-auto">
            {busy ? 'Saving…' : type === 'borrow' ? 'Add Borrowed' : 'Add Lend'}
          </button>
        </form>
      </section>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Records</h2>
          <div className="flex flex-wrap gap-1.5 text-xs font-medium">
            {[
              { id: 'active', label: 'Active' },
              { id: 'all', label: 'All' },
              { id: 'borrow', label: 'Borrowed' },
              { id: 'lend', label: 'Lend' },
              { id: 'settled', label: 'Settled' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  filter === f.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{error}</p>}
        {loading && <p className="text-sm text-slate-500">Loading…</p>}
        {!loading && visible.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">No records in this view.</p>
        )}

        <div className="space-y-3">
          {visible.map((d) => {
            const pct = d.amount > 0 ? clamp((d.paidAmount / d.amount) * 100, 0, 100) : 0;
            const isLend = d.type === 'lend';
            return (
              <div key={d.id} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{d.person}</span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          isLend
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {isLend ? 'Lend' : 'Borrowed'}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {d.paymentMethod === 'cash' ? 'Cash' : 'UPI'}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          d.status === 'settled'
                            ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                            : d.status === 'partial'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {d.status === 'settled' ? 'Settled ✓' : d.status === 'partial' ? 'Partial' : 'Unpaid'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {shortDate(d.date)}
                      {d.note ? ` · ${d.note}` : ''}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="text-base font-bold">{money(d.amount, currency)}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {d.remainingAmount > 0 ? `${money(d.remainingAmount, currency)} left` : 'Fully paid'}
                    </p>
                  </div>
                </div>

                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${d.status === 'settled' ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {d.payments.length > 0 && (
                  <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                    {d.payments.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                        <span>
                          Paid <strong>{money(p.amount, currency)}</strong> via{' '}
                          <span className="uppercase">{p.paymentMethod}</span> · {shortDate(p.date)}
                          {p.note ? ` · ${p.note}` : ''}
                        </span>
                        <button
                          onClick={() => deletePayment(d.id, p.id)}
                          className="text-rose-600 hover:underline dark:text-rose-400"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-3 flex flex-wrap gap-2">
                  {d.remainingAmount > 0 && payingId !== d.id && (
                    <button
                      onClick={() => setPayingId(d.id)}
                      className="btn btn-primary flex-1 sm:flex-none sm:px-3 sm:py-1.5 sm:text-xs"
                    >
                      + Add Payment
                    </button>
                  )}
                  {isLend && d.remainingAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => remindOnWhatsApp(d)}
                      className="btn flex-1 bg-emerald-600 text-white hover:bg-emerald-700 sm:flex-none sm:px-3 sm:py-1.5 sm:text-xs"
                    >
                      WhatsApp Remind
                    </button>
                  )}
                  <button
                    onClick={() => deleteDebt(d)}
                    className="btn btn-danger flex-1 sm:flex-none sm:px-3 sm:py-1.5 sm:text-xs"
                  >
                    Delete
                  </button>
                </div>

                {payingId === d.id && (
                  <PaymentForm
                    debt={d}
                    currency={currency}
                    onCancel={() => setPayingId(null)}
                    onSaved={() => {
                      setPayingId(null);
                      load();
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
