import { useEffect, useRef, useState } from 'react';
import { api, setCsrfToken } from '../api.js';
import { validateAuth } from '../lib/validate.js';

export default function AuthPage({ onAuthed }) {
  const [mode, setMode] = useState('login');
  const [allowSignup, setAllowSignup] = useState(true);
  const [googleClientId, setGoogleClientId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryPin, setRecoveryPin] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const googleBtnRef = useRef(null);

  useEffect(() => {
    api
      .get('/auth/config')
      .then((c) => {
        setAllowSignup(c.allowSignup);
        if (c.googleClientId) setGoogleClientId(c.googleClientId);
        if (!c.allowSignup && mode === 'signup') setMode('login');
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!googleClientId || mode === 'reset' || !googleBtnRef.current) return;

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
        width: 320,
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
  }, [googleClientId, mode, onAuthed]);

  function switchMode(next) {
    setMode(next);
    setErrors({});
    setServerError('');
    setPassword('');
    setRecoveryPin('');
  }

  async function submit(e) {
    e.preventDefault();
    setServerError('');
    const errs = validateAuth({ mode, email, password, recoveryPin });
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      let data;
      if (mode === 'signup') {
        data = await api.post('/auth/signup', {
          email: email.trim(),
          password,
          recoveryPin: recoveryPin.trim(),
        });
      } else if (mode === 'reset') {
        data = await api.post('/auth/reset-password', {
          email: email.trim(),
          recoveryPin: recoveryPin.trim(),
          newPassword: password,
        });
      } else {
        data = await api.post('/auth/login', { email: email.trim(), password });
      }
      setCsrfToken(data.csrfToken);
      setPassword('');
      setRecoveryPin('');
      onAuthed(data.user);
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const isSignup = mode === 'signup';
  const isReset = mode === 'reset';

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

        <form onSubmit={submit} noValidate className="card space-y-4">
          <h2 className="text-lg font-semibold">
            {isSignup ? 'Create your account' : isReset ? 'Reset password' : 'Sign in'}
          </h2>

          {googleClientId && !isReset && (
            <div className="space-y-3">
              <div ref={googleBtnRef} className="flex justify-center" />
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
                <span className="mx-3 flex-shrink text-xs uppercase text-slate-400">or</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="email" className="label">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`input ${errors.email ? 'input-error' : ''}`}
              aria-invalid={Boolean(errors.email)}
            />
            {errors.email && <p className="field-error">{errors.email}</p>}
          </div>

          {(isSignup || isReset) && (
            <div>
              <label htmlFor="recovery-pin" className="label">
                {isSignup ? '6-Digit Recovery PIN' : 'Your 6-Digit Recovery PIN'}
              </label>
              <input
                id="recovery-pin"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="e.g. 482910"
                value={recoveryPin}
                onChange={(e) => setRecoveryPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className={`input tracking-widest ${errors.recoveryPin ? 'input-error' : ''}`}
                aria-invalid={Boolean(errors.recoveryPin)}
              />
              {errors.recoveryPin ? (
                <p className="field-error">{errors.recoveryPin}</p>
              ) : (
                isSignup && (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Save this 6-digit PIN—you'll use it if you ever forget your password.
                  </p>
                )
              )}
            </div>
          )}

          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="password" className="label">
                {isReset ? 'New Password' : 'Password'}
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <input
              id="password"
              type="password"
              autoComplete={isSignup || isReset ? 'new-password' : 'current-password'}
              maxLength={200}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`input ${errors.password ? 'input-error' : ''}`}
              aria-invalid={Boolean(errors.password)}
            />
            {errors.password && <p className="field-error">{errors.password}</p>}
            {(isSignup || isReset) && !errors.password && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                At least 10 characters, with letters and numbers.
              </p>
            )}
          </div>

          {serverError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {serverError}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            {busy ? 'Please wait…' : isSignup ? 'Sign up' : isReset ? 'Reset & sign in' : 'Sign in'}
          </button>

          {isReset ? (
            <p className="text-center text-sm text-slate-500 dark:text-slate-400">
              Remembered your password?{' '}
              <button
                type="button"
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                onClick={() => switchMode('login')}
              >
                Back to sign in
              </button>
            </p>
          ) : (
            allowSignup && (
              <p className="text-center text-sm text-slate-500 dark:text-slate-400">
                {isSignup ? 'Already have an account?' : 'New here?'}{' '}
                <button
                  type="button"
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  onClick={() => switchMode(isSignup ? 'login' : 'signup')}
                >
                  {isSignup ? 'Sign in' : 'Create an account'}
                </button>
              </p>
            )
          )}
        </form>
      </div>
    </div>
  );
}
