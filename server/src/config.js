import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverDir, '.env') });

const env = process.env;

const jwtSecret = env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  throw new Error(
    'JWT_SECRET is missing or too short (need at least 32 characters).\n' +
      'Run "npm run setup" from the project root, or generate one with:\n' +
      '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
  );
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const nodeEnv = env.NODE_ENV || 'development';

export const config = {
  nodeEnv,
  isProd: nodeEnv === 'production',
  port: Number(env.PORT) || 4000,
  host: env.HOST || '127.0.0.1',
  jwtSecret,
  sessionDays: 7,
  cookieName: 'et_session',
  cookieSecure: env.COOKIE_SECURE === 'true',
  dbPath: env.DB_PATH ? env.DB_PATH : path.join(serverDir, 'data', 'expenses.db'),
  allowSignup: env.ALLOW_SIGNUP !== 'false',
  bcryptCost: clamp(Number(env.BCRYPT_COST) || 12, 4, 15),
  trustProxy: Number(env.TRUST_PROXY) || false,
  // Origins allowed to make state-changing requests besides the server's own host.
  // Outside production the Vite dev server origins are included so local development works
  // regardless of how the proxy rewrites the Host header. The CSRF token is still required.
  allowedOrigins: [
    ...(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ...(nodeEnv === 'production' ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173']),
  ],
  authRateMax: Number(env.AUTH_RATE_MAX) || 10,
  clientDist: path.resolve(serverDir, '..', 'client', 'dist'),
};
