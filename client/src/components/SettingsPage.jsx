import { useRef, useState } from 'react';
import { api } from '../api.js';
import { EXPENSE_CATEGORIES, money, todayISO } from '../lib/format.js';
import { validateSettings } from '../lib/validate.js';

function Field({ id, label, hint, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {children}
      {error ? <p className="field-error">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

function BudgetPreview({ monthly, daily, goal, currency }) {
  const m = Number(monthly);
  const d = Number(daily);
  const g = Number(goal);
  if (![m, d, g].every(Number.isFinite)) return null;
  const income = m + d * 30.4;
  if (income <= 0) return null;
  const budget = income - g;
  if (budget < 0) {
    return (
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
        Your goal is higher than what you receive, so it can't be reached. Lower the goal or raise your income.
      </p>
    );
  }
  return (
    <p className="rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
      You receive about <strong>{money(income, currency)}</strong> a month, so your spending budget is{' '}
      <strong>{money(budget, currency)}</strong> a month (about <strong>{money(budget / 30.4, currency)}</strong> a day).
    </p>
  );
}

function SettingsForm({ settings, onSaved }) {
  const [form, setForm] = useState({
    monthlyIncome: String(settings.monthlyIncome),
    monthlyIncomeDay: String(settings.monthlyIncomeDay ?? 1),
    dailyAllowance: String(settings.dailyAllowance ?? 0),
    monthlySavingsGoal: String(settings.monthlySavingsGoal),
    startingSavings: String(settings.startingSavings),
    currency: settings.currency,
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  async function submit(e) {
    e.preventDefault();
    setServerError('');
    setSaved(false);
    const errs = validateSettings(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const next = await api.put('/settings', {
        monthlyIncome: Number(form.monthlyIncome),
        monthlyIncomeDay: Math.min(31, Math.max(1, parseInt(form.monthlyIncomeDay, 10) || 1)),
        dailyAllowance: Number(form.dailyAllowance),
        monthlySavingsGoal: Number(form.monthlySavingsGoal),
        startingSavings: Number(form.startingSavings),
        currency: form.currency.trim(),
      });
      setSaved(true);
      onSaved(next);
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const cls = (k) => `input ${errors[k] ? 'input-error' : ''}`;

  return (
    <form onSubmit={submit} noValidate className="card space-y-4">
      <h2 className="text-lg font-semibold">Budget &amp; savings goal</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="allowance" label="Daily allowance" error={errors.dailyAllowance} hint="Money you get every day (e.g. from dad). Counts automatically each day, so no need to log it. Use 0 if none.">
          <input id="allowance" inputMode="decimal" value={form.dailyAllowance} onChange={set('dailyAllowance')} className={cls('dailyAllowance')} />
        </Field>
        <Field id="income" label="Monthly income" error={errors.monthlyIncome} hint="A fixed amount you get once a month, if any. Use 0 if none. For extra or irregular money, log 'Money received'.">
          <input id="income" inputMode="decimal" value={form.monthlyIncome} onChange={set('monthlyIncome')} className={cls('monthlyIncome')} />
        </Field>
        <Field id="incomeDay" label="Monthly income day" error={errors.monthlyIncomeDay} hint="Day of the month you receive it (1–31). Auto-logged as a transaction on that day.">
          <input id="incomeDay" type="number" min="1" max="31" value={form.monthlyIncomeDay} onChange={set('monthlyIncomeDay')} className={cls('monthlyIncomeDay')} />
        </Field>
        <Field id="goal" label="Monthly savings goal" error={errors.monthlySavingsGoal} hint="Income minus this goal is your spending budget.">
          <input id="goal" inputMode="decimal" value={form.monthlySavingsGoal} onChange={set('monthlySavingsGoal')} className={cls('monthlySavingsGoal')} />
        </Field>
        <Field id="starting" label="Starting savings" error={errors.startingSavings} hint="Money you'd already saved before using this app (can be 0).">
          <input id="starting" inputMode="decimal" value={form.startingSavings} onChange={set('startingSavings')} className={cls('startingSavings')} />
        </Field>
        <Field id="currency" label="Currency symbol" error={errors.currency} hint="Shown next to amounts, e.g. ₹ or $.">
          <input id="currency" maxLength={4} value={form.currency} onChange={set('currency')} className={cls('currency')} />
        </Field>
      </div>

      <BudgetPreview monthly={form.monthlyIncome} daily={form.dailyAllowance} goal={form.monthlySavingsGoal} currency={form.currency} />

      {serverError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{serverError}</p>}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <button type="submit" disabled={busy} className="btn btn-primary w-full sm:w-auto">{busy ? 'Saving…' : 'Save settings'}</button>
        {saved && <span className="text-center text-sm text-emerald-600 dark:text-emerald-400 sm:text-left">Saved ✓</span>}
      </div>
    </form>
  );
}

function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (confirmText.trim() !== 'DELETE') {
      setError('Type DELETE in capital letters to confirm.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/delete-account', { confirm: 'DELETE' });
      window.location.reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-4 border-rose-200 dark:border-rose-900/60">
      <div>
        <h2 className="text-lg font-semibold text-rose-600 dark:text-rose-400">Delete account</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Permanently delete your account and all your transactions, settings, and lend/borrow records. This cannot be undone.
        </p>
      </div>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="btn w-full border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/50 sm:w-auto"
        >
          Delete my account…
        </button>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input
            type="text"
            placeholder="Type DELETE to confirm"
            value={confirmText}
            onChange={(e) => { setError(''); setConfirmText(e.target.value); }}
            className="input sm:max-w-xs"
          />
          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={busy}
              className="btn w-full bg-rose-600 text-white hover:bg-rose-700 sm:w-auto"
            >
              {busy ? 'Deleting…' : 'Permanently delete'}
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); setConfirmText(''); setError(''); }}
              className="btn btn-secondary w-full sm:w-auto"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function DataTools({ onChanged }) {
  const fileRef = useRef(null);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  async function exportCsv() {
    setMessage(null);
    setBusy(true);
    try {
      const res = await api.download('/export');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `expenses-${todayISO()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage({ kind: 'ok', text: 'Export downloaded.' });
    } catch (err) {
      setMessage({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function importCsv(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);

    if (file.size > 2 * 1024 * 1024) {
      setMessage({ kind: 'error', text: 'File is too large (max 2 MB).' });
      return;
    }
    if (!/\.csv$/i.test(file.name)) {
      setMessage({ kind: 'error', text: 'Please choose a .csv file.' });
      return;
    }

    setBusy(true);
    try {
      const csv = await file.text();
      const result = await api.post('/import', { csv });
      setMessage({
        kind: 'ok',
        text: `Imported ${result.imported} transaction${result.imported === 1 ? '' : 's'}${
          result.skippedDuplicates ? `, skipped ${result.skippedDuplicates} already in your data` : ''
        }.`,
      });
      onChanged();
    } catch (err) {
      setMessage({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Backup &amp; restore</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Export all your transactions as CSV for a backup, or import a CSV with the columns{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">date,type,category,amount,note</code>. Only{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">date</code> and{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">amount</code> are required. Dates must be YYYY-MM-DD, and
          unknown categories become "Other". Rows already in your data are skipped, so re-importing a backup is safe.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button onClick={exportCsv} disabled={busy} className="btn btn-secondary w-full sm:w-auto">Export CSV</button>
        <button onClick={() => fileRef.current?.click()} disabled={busy} className="btn btn-secondary w-full sm:w-auto">Import CSV…</button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={importCsv} className="hidden" aria-label="CSV file to import" />
      </div>
      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'error' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'}`}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}

function CategoryCapsCard({ settings, onSaved }) {
  const initial = settings.categoryCaps ?? {};
  const [caps, setCaps] = useState(() => {
    const obj = {};
    for (const c of EXPENSE_CATEGORIES) obj[c] = initial[c] ? String(initial[c]) : "";
    return obj;
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    setSaved(false);
    const payload = {};
    for (const [k, v] of Object.entries(caps)) {
      const trimmed = String(v).trim();
      if (!trimmed) continue;
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) {
        setError(`Enter a valid positive limit for ${k}, or leave it blank.`);
        return;
      }
      payload[k] = num;
    }
    setBusy(true);
    try {
      const next = await api.put("/settings/caps", { categoryCaps: payload });
      setSaved(true);
      onSaved(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="card space-y-4">
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold">Category spending caps</h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            Optional
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Set a monthly limit for any category you want to watch (leave blank to disable). Progress bars appear on your Dashboard only for categories with a cap.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {EXPENSE_CATEGORIES.map((cat) => (
          <div key={cat}>
            <label htmlFor={`cap-${cat}`} className="label">{cat} ({settings.currency})</label>
            <input
              id={`cap-${cat}`}
              inputMode="decimal"
              placeholder="No limit"
              value={caps[cat] ?? ""}
              onChange={(e) => {
                setSaved(false);
                setCaps((prev) => ({ ...prev, [cat]: e.target.value }));
              }}
              className="input"
            />
          </div>
        ))}
      </div>

      {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">{error}</p>}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <button type="submit" disabled={busy} className="btn btn-primary w-full sm:w-auto">
          {busy ? "Saving…" : "Save caps"}
        </button>
        {saved && <span className="text-center text-sm text-emerald-600 dark:text-emerald-400 sm:text-left">Saved ✓</span>}
      </div>
    </form>
  );
}

export default function SettingsPage({ settings, onSettingsSaved, onChanged, onLogout }) {
  if (!settings) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5 sm:space-y-6">
      <SettingsForm settings={settings} onSaved={onSettingsSaved} />
      <CategoryCapsCard settings={settings} onSaved={onSettingsSaved} />
      <DataTools onChanged={onChanged} />

      <section className="card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">Account session</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sign out of Ledgerly on this device.
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="btn btn-secondary w-full sm:w-auto"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          Log out
        </button>
      </section>

      <DeleteAccountCard />
      <p className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">
        Ledgerly · Built by{" "}
        <a
          href="https://github.com/rajprajwal01"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-slate-600 dark:hover:text-slate-300"
        >
          Prajwal Raj
        </a>
      </p>
    </div>
  );
}
