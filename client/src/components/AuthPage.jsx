import { useState } from 'react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { api, setCsrfToken } from '../api.js';

const GOOGLE_CLIENT_ID = '797121057435-gqd1hf89sk0c7ja94locp0c62j8fft0b.apps.googleusercontent.com';

export default function AuthPage({ onAuthed }) {
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);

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

  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <div className="flex min-h-dvh items-center justify-center px-4 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-sm">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-xl font-bold text-white shadow-sm">
              L
            </div>
            <h1 className="text-2xl font-bold">Ledgerly</h1>
            <p className="mt-1 text-sm text-slate-500">Your private daily expense tracker</p>
          </div>

          <div className="card space-y-5 text-center">
            <div>
              <h2 className="text-lg font-semibold">Welcome</h2>
              <p className="text-sm text-slate-500 mt-1">Sign in or create your account with Google</p>
            </div>

            <div className="flex justify-center pt-2">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={() => setServerError('Google sign-in was unsuccessful')}
                shape="pill"
                size="large"
                theme="outline"
                width="100%"
              />
            </div>

            {busy && (
              <p className="text-xs text-slate-400 animate-pulse">Authenticating with Google…</p>
            )}

            {serverError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {serverError}
              </p>
            )}
          </div>
        </div>
      </div>
    </GoogleOAuthProvider>
  );
}
