import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { csrfProtect } from '../middleware/security.js';
import { HttpError, h, parse } from '../lib/http.js';
import { loginSchema, signupSchema } from '../lib/validation.js';

const router = Router();

const googleClientId =
  process.env.GOOGLE_CLIENT_ID ||
  '797121057435-gqd1hf89sk0c7ja94locp0c62j8fft0b.apps.googleusercontent.com';
const googleClient = new OAuth2Client(googleClientId);

// Only failed logins count toward the limit, so normal use is never throttled.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateMax,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.authRateMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

// Compared against when the email is unknown so response time does not reveal valid emails.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', config.bcryptCost);

const findByEmail = db.prepare('SELECT id, email, password_hash FROM users WHERE email = ?');
const insertUser = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)');
const insertSettings = db.prepare('INSERT INTO settings (user_id) VALUES (?)');
const createUser = db.transaction((email, hash) => {
  const { lastInsertRowid } = insertUser.run(email, hash);
  insertSettings.run(lastInsertRowid);
  return { id: Number(lastInsertRowid), email };
});

function issueSession(res, user) {
  const csrf = crypto.randomBytes(32).toString('hex');
  const token = jwt.sign({ csrf }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: `${config.sessionDays}d`,
    subject: String(user.id),
  });
  res.cookie(config.cookieName, token, {
    httpOnly: true, // not readable from JavaScript (limits XSS impact)
    sameSite: 'strict', // not sent on cross-site requests (CSRF defence)
    secure: config.cookieSecure,
    maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return csrf;
}

router.get('/config', (req, res) => {
  res.json({ allowSignup: config.allowSignup });
});

router.post(
  '/signup',
  signupLimiter,
  h(async (req, res) => {
    if (!config.allowSignup) throw new HttpError(403, 'Sign-ups are disabled on this server');
    const { email, password } = parse(signupSchema, req.body);
    const hash = await bcrypt.hash(password, config.bcryptCost);

    let user;
    try {
      user = createUser(email, hash);
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new HttpError(409, 'Could not create an account with those details');
      }
      throw err;
    }
    const csrfToken = issueSession(res, user);
    res.status(201).json({ user, csrfToken });
  }),
);

router.post(
  '/login',
  loginLimiter,
  h(async (req, res) => {
    const { email, password } = parse(loginSchema, req.body);
    const row = findByEmail.get(email);
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Invalid email or password');

    const user = { id: row.id, email: row.email };
    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);

router.post(
  '/google',
  loginLimiter,
  h(async (req, res) => {
    const { credential } = req.body;
    if (!credential) throw new HttpError(400, 'Missing Google credential');

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
    } catch {
      throw new HttpError(401, 'Invalid or expired Google token');
    }

    const email = payload?.email?.toLowerCase();
    if (!email || !payload.email_verified) {
      throw new HttpError(400, 'Google account email not verified');
    }

    const row = findByEmail.get(email);
    let user;
    if (row) {
      user = { id: row.id, email: row.email };
    } else {
      if (!config.allowSignup) {
        throw new HttpError(403, 'Sign-ups are disabled on this server');
      }
      const lockedHash = '!GOOGLE_AUTH_' + crypto.randomBytes(32).toString('hex');
      user = createUser(email, lockedHash);
    }

    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user, csrfToken: req.csrf });
});

router.post('/logout', requireAuth, csrfProtect, (req, res) => {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    path: '/',
  });
  res.json({ ok: true });
});

export default router;
