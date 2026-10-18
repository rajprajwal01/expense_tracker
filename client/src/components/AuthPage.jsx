import { useEffect, useState } from 'react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { api, setCsrfToken } from '../api.js';
import { validateAuth } from '../lib/validate.js';

const GOOGLE_CLIENT_ID = '797121057435-gqd1hf89sk0c7ja94locp0c62j8fft0b.apps.googleusercontent.com';

export default function AuthPage({ onAuthed }) {
  const [mode, setMode] = useState('login');
  const [allowSignup, setAllowSignup] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get('/auth/config')
      .then((c) => {
        setAllowSignup(c.allowSignup);
        if (!c.allowSignup) setMode('login');
      })
      .catch(() => {});
  }, []);

  async function submit(e) {
    e.preventDefault();
    setServerError('');
    const errs = validateAuth({ mode, email, password });
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const data = await api.post(`/auth/${mode}`, { email: email.trim(), password });
      setCsrfToken(data.csrfToken);
      setPassword('');
      onAuthed(data.user);
    } catch (err) {
      setServerError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleSuccess(credentialResponse) {
    setServerError('');
    setBusy(true);
    try {
      const data = await api.post('/auth/google', {
        credential: credentialResponse.credential,
      });
      setCsrfToken(data.csrfToken);
      onAuthed(data.user);
    } catch (err) {
      setServerError(err.message || 'Google sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  const isSignup = mode === 'signup';

  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <div className="flex min-h-dvh items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-xl font-bold text-white">
              L
            </div>
            <h1 className="text-2xl font-bold">Ledgerly</h1>
            <p className="mt-1 text-sm text-slate-500">Your private daily expense tracker</p>
          </div>

          <div className="card space-y-4">
            <h2 className="text-lg font-semibold">{isSignup ? 'Create your account' : 'Sign in'}</h2>

            <div className="flex justify-center pt-1">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setServerError('Google sign-in was unsuccessful')}
                shape="pill"
                size="large"
                width="100%"
                text={isSignup ? 'signup_with' : 'signin_with'}
              />
            </div>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200"></div>
              <span className="mx-3 text-xs uppercase text-slate-400">or with email</span>
              <div className="flex-grow border-t border-slate-200"></div>
            </div>

            <form onSubmit={submit} noValidate className="space-y-4">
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

              <div>
                <label htmlFor="password" className="label">Password</label>
                <input
                  id="password"
                  type="password"
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  maxLength={200}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`input ${errors.password ? 'input-error' : ''}`}
                  aria-invalid={Boolean(errors.password)}
                />
                {errors.password && <p className="field-error">{errors.password}</p>}
                {isSignup && !errors.password && (
                  <p className="mt-1 text-xs text-slate-500">At least 10 characters, with letters and numbers.</p>
                )}
              </div>

              {serverError && (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {serverError}
                </p>
              )}

              <button type="submit" disabled={busy} className="btn btn-primary w-full">
                {busy ? 'Please wait…' : isSignup ? 'Sign up' : 'Sign in'}
              </button>

              {allowSignup && (
                <p className="text-center text-sm text-slate-500">
                  {isSignup ? 'Already have an account?' : 'New here?'}{' '}
                  <button
                    type="button"
                    className="font-semibold text-indigo-600 hover:underline"
                    onClick={() => {
                      setMode(isSignup ? 'login' : 'signup');
                      setErrors({});
                      setServerError('');
                    }}
                  >
                    {isSignup ? 'Sign in' : 'Create an account'}
                  </button>
                </p>
              )}
            </form>
          </div>
        </div>
      </div>
    </GoogleOAuthProvider>
  );
}
