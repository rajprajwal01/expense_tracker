import { useRef, useState } from 'react';
import { api } from '../api.js';
import { money, todayISO } from '../lib/format.js';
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

function RecoveryPinCard() {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function savePin(e) {
    e.preventDefault();
    setMsg(null);
    if (!/^\d{6}$/.test(pin)) {
      setMsg({ kind: 'error', text: 'Enter exactly 6 digits.' });
      return;
    }
    setBusy(true);
    try {
      await api.put('/auth/recovery-pin', { recoveryPin: pin });
      setPin('');
      setMsg({ kind: 'ok', text: '6-digit recovery PIN saved ✓' });
    } catch (err) {
      setMsg({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={savePin} className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Security Recovery PIN</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Set or update your 6-digit PIN so you can reset your password on the login screen if you ever forget it.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          placeholder="New 6-digit PIN"
          value={pin}
          onChange={(e) => {
            setMsg(null);
            setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
          }}
          className="input tracking-widest sm:w-48"
        />
        <button type="submit" disabled={busy} className="btn btn-secondary w-full sm:w-auto">
          {busy ? 'Saving…' : 'Save PIN'}
        </button>
      </div>
      {msg && (
        <p
          role={msg.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg px-3 py-2 text-sm ${
            msg.kind === 'error'
              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
          }`}
        >
          {msg.text}
        </p>
      )}
    </form>
  );
}

function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setMsg(null);
    if (!currentPassword) {
      setMsg({ kind: 'error', text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setMsg({ kind: 'error', text: 'New password must be at least 10 characters with letters and numbers.' });
      return;
    }
    setBusy(true);
    try {
      await api.put('/auth/password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setMsg({ kind: 'ok', text: 'Password updated ✓' });
    } catch (err) {
      setMsg({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Change password</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Update your password while signed in.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <input
          type="password"
          autoComplete="current-password"
          placeholder="Current password"
          value={currentPassword}
          onChange={(e) => { setMsg(null); setCurrentPassword(e.target.value); }}
          className="input"
        />
        <input
          type="password"
          autoComplete="new-password"
          placeholder="New password (10+ chars)"
          value={newPassword}
          onChange={(e) => { setMsg(null); setNewPassword(e.target.value); }}
          className="input"
        />
      </div>
      <button type="submit" disabled={busy} className="btn btn-secondary w-full sm:w-auto">
        {busy ? 'Updating…' : 'Update password'}
      </button>
      {msg && (
        <p
          role={msg.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg px-3 py-2 text-sm ${
            msg.kind === 'error'
              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
          }`}
        >
          {msg.text}
        </p>
      )}
    </form>
  );
}

function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Enter your password to confirm.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/delete-account', { password });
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
            type="password"
            autoComplete="current-password"
            placeholder="Confirm with your password"
            value={password}
            onChange={(e) => { setError(''); setPassword(e.target.value); }}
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
              onClick={() => { setOpen(false); setPassword(''); setError(''); }}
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

export default function SettingsPage({ settings, onSettingsSaved, onChanged }) {
  if (!settings) return <p className="text-sm text-slate-500">Loading…</p>;
  return (
    <div className="space-y-5 sm:space-y-6">
      <SettingsForm settings={settings} onSaved={onSettingsSaved} />
      <RecoveryPinCard />
      <ChangePasswordCard />
      <DataTools onChanged={onChanged} />
      <DeleteAccountCard />
    </div>
  );
}
