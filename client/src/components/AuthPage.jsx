import { useEffect, useRef, useState } from 'react';
import { api, setCsrfToken } from '../api.js';

export default function AuthPage({ onAuthed }) {
  const [googleClientId, setGoogleClientId] = useState('');
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleBtnRef = useRef(null);

  useEffect(() => {
    api
      .get('/auth/config')
      .then((c) => {
        if (c.googleClientId) setGoogleClientId(c.googleClientId);
      })
      .catch(() => setServerError('Could not load sign-in configuration.'))
      .finally(() => setLoadingConfig(false));
  }, []);

  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;

    let cancelled = false;
    async function handleCredential(response) {
      if (!response?.credential) return;
      setServerError('');
      setBusy(true);
      try {
        const data = await api.post('/auth/google', { credential: response.credential });
        setCsrfToken(data.csrfToken);
        onAuthed(data.user);
      } catch (err) {
        setServerError(err.message || 'Google sign-in failed');
      } finally {
        setBusy(false);
      }
    }

    function renderButton() {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: handleCredential,
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: 300,
      });
    }

    if (window.google?.accounts?.id) {
      renderButton();
    } else {
      let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (!script) {
        script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', renderButton);
      return () => {
        cancelled = true;
        script.removeEventListener('load', renderButton);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [googleClientId, onAuthed]);

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-xl font-bold text-white">
            L
          </div>
          <h1 className="text-2xl font-bold">Ledgerly</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Your private daily expense tracker</p>
        </div>

        <div className="card space-y-5 text-center">
          <div>
            <h2 className="text-lg font-semibold">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              One-tap sign in with your Google account.
            </p>
          </div>

          {loadingConfig ? (
            <p className="py-2 text-sm text-slate-500 dark:text-slate-400">Loading…</p>
          ) : googleClientId ? (
            <div className="flex justify-center py-1">
              <div ref={googleBtnRef} />
            </div>
          ) : (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              Google Sign-In is not configured on the server yet.
            </p>
          )}

          {busy && (
            <p className="text-sm text-slate-500 dark:text-slate-400">Signing you in…</p>
          )}

          {serverError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {serverError}
            </p>
          )}

          <p className="text-xs text-slate-400 dark:text-slate-500">
            By continuing, you agree to our{' '}
            <a href="/privacy" className="underline hover:text-slate-600 dark:hover:text-slate-300">
              Privacy Policy
            </a>.
          </p>
        </div>
        <p className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">
        Private by design. Zero ads. · Built by{" "}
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
    </div>
  );
}
