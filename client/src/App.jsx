import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { api, setCsrfToken, setUnauthorizedHandler } from './api.js';
import { currentMonth, monthLabel, shiftMonth } from './lib/format.js';
import AuthPage from './components/AuthPage.jsx';
import Dashboard from './components/Dashboard.jsx';

const DebtsPage = lazy(() => import('./components/DebtsPage.jsx'));
const SettingsPage = lazy(() => import('./components/SettingsPage.jsx'));
const TransactionsPage = lazy(() => import('./components/TransactionsPage.jsx'));

const icon = (path) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
    {path}
  </svg>
);

const TABS = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: icon(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  },
  {
    id: 'transactions',
    label: 'Transactions',
    icon: icon(<><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></>),
  },
  {
    id: 'debts',
    label: 'Lend/Borrow',
    icon: icon(<><path d="M7 10l5-5 5 5" /><path d="M12 5v10" /><path d="M17 14l-5 5-5-5" /></>),
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: icon(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>),
  },
];

export default function App() {
  const [auth, setAuth] = useState({ status: 'loading', user: null });
  const [settings, setSettings] = useState(null);
  const [tab, setTab] = useState('dashboard');
  const [month, setMonth] = useState(currentMonth());
  const [refreshKey, setRefreshKey] = useState(0);

  const isDark = settings?.theme === 'dark';

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const signedOut = useCallback(() => {
    setCsrfToken('');
    setSettings(null);
    document.documentElement.classList.remove('dark');
    setAuth({ status: 'out', user: null });
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(signedOut);
    api
      .get('/auth/me')
      .then((d) => {
        setCsrfToken(d.csrfToken);
        setAuth({ status: 'in', user: d.user });
      })
      .catch(() => setAuth({ status: 'out', user: null }));
  }, [signedOut]);

  useEffect(() => {
    if (auth.status !== 'in') return;
    api.get('/settings').then(setSettings).catch(() => {});
  }, [auth.status]);

  const changed = useCallback(() => setRefreshKey((k) => k + 1), []);

  async function toggleTheme() {
    const nextTheme = isDark ? 'light' : 'dark';
    setSettings((s) => (s ? { ...s, theme: nextTheme } : { theme: nextTheme }));
    try {
      const updated = await api.patch('/settings/theme', { theme: nextTheme });
      setSettings(updated);
    } catch {
      /* ignore */
    }
  }

  function goTo(id) {
    setTab(id);
    window.scrollTo({ top: 0 });
  }

  async function logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      /* cookie may already be gone */
    }
    signedOut();
  }

  if (auth.status === 'loading') {
    return <p className="p-8 text-center text-sm text-slate-500">Loading…</p>;
  }
  if (auth.status === 'out') {
    return <AuthPage onAuthed={(user) => setAuth({ status: 'in', user })} />;
  }

  const currency = settings?.currency ?? '₹';
  const showMonthPicker = tab === 'transactions';

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white">L</div>
            <span className="text-lg font-bold">Ledgerly</span>
          </div>

          <nav className="hidden gap-1 sm:flex" aria-label="Main">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => goTo(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  tab === t.id
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 text-sm">
            <span className="hidden max-w-[200px] truncate text-slate-500 dark:text-slate-400 md:inline" title={auth.user.email}>
              {auth.user.email}
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="relative flex h-8 w-14 items-center rounded-full border border-slate-300 bg-slate-200 p-1 transition-colors duration-200 dark:border-slate-700/80 dark:bg-slate-800/90"
            >
              <span
                className={`flex h-6 w-6 items-center justify-center rounded-full shadow-sm transition-transform duration-200 ${
                  isDark
                    ? 'translate-x-0 bg-slate-700 text-amber-400'
                    : 'translate-x-6 bg-white text-indigo-600'
                }`}
              >
                {isDark ? (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                  </svg>
                ) : (
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                )}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-3 pb-28 pt-4 sm:space-y-6 sm:px-4 sm:pb-8 sm:pt-6">
        {showMonthPicker && (
          <div className="flex items-center justify-between gap-2">
            <h1 className="min-w-0 truncate text-lg font-bold sm:text-xl">{monthLabel(month)}</h1>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button onClick={() => setMonth((m) => shiftMonth(m, -1))} className="btn btn-secondary w-11 px-0 sm:w-auto sm:px-3 sm:py-1.5" aria-label="Previous month">‹</button>
              <button onClick={() => setMonth(currentMonth())} className="btn btn-secondary px-3 sm:py-1.5" disabled={month === currentMonth()}>Today</button>
              <button onClick={() => setMonth((m) => shiftMonth(m, 1))} className="btn btn-secondary w-11 px-0 sm:w-auto sm:px-3 sm:py-1.5" aria-label="Next month">›</button>
            </div>
          </div>
        )}

        <Suspense fallback={<p className="p-8 text-center text-sm text-slate-500">Loading…</p>}>
          {tab === 'dashboard' && (
            <Dashboard
              month={currentMonth()}
              refreshKey={refreshKey}
              currency={currency}
              onChanged={changed}
              onOpenSettings={() => goTo('settings')}
            />
          )}
          {tab === 'transactions' && (
            <TransactionsPage month={month} refreshKey={refreshKey} currency={currency} onChanged={changed} />
          )}
          {tab === 'debts' && <DebtsPage currency={currency} />}
          {tab === 'settings' && (
            <SettingsPage
              settings={settings}
              onSettingsSaved={(s) => {
                setSettings(s);
                changed();
              }}
              onChanged={changed}
              onLogout={logout}
            />
          )}
        </Suspense>
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <ul className="mx-auto grid max-w-md grid-cols-4">
          {TABS.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => goTo(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  tab === t.id
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 active:text-slate-700 dark:text-slate-400'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
