import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { queryGet, queryRun, withTx } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { csrfProtect } from '../middleware/security.js';
import { HttpError, h, parse } from '../lib/http.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  loginSchema,
  resetPasswordSchema,
  signupWithPinSchema,
  updatePinSchema,
} from '../lib/validation.js';

const router = Router();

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

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', config.bcryptCost);

async function createUser(email, passwordHash, pinHash) {
  return withTx(async (tx) => {
    const { lastInsertRowid } = await tx.run(
      'INSERT INTO users (email, password_hash, recovery_pin_hash) VALUES (?, ?, ?)',
      [email, passwordHash, pinHash],
    );
    await tx.run('INSERT INTO settings (user_id) VALUES (?)', [lastInsertRowid]);
    return { id: Number(lastInsertRowid), email };
  });
}

function issueSession(res, user) {
  const csrf = crypto.randomBytes(32).toString('hex');
  const token = jwt.sign({ csrf }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: `${config.sessionDays}d`,
    subject: String(user.id),
  });
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return csrf;
}

function clearAuthCookie(res) {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    path: '/',
  });
}

router.get('/config', (req, res) => {
  res.json({ allowSignup: config.allowSignup, googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '' });
});

router.post(
  '/signup',
  signupLimiter,
  h(async (req, res) => {
    if (!config.allowSignup) throw new HttpError(403, 'Sign-ups are disabled on this server');
    const { email, password, recoveryPin } = parse(signupWithPinSchema, req.body);
    const [passwordHash, pinHash] = await Promise.all([
      bcrypt.hash(password, config.bcryptCost),
      bcrypt.hash(recoveryPin, 10),
    ]);

    let user;
    try {
      user = await createUser(email, passwordHash, pinHash);
    } catch (err) {
      if (
        err.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
        String(err.message || '').includes('UNIQUE constraint failed')
      ) {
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
    const row = await queryGet('SELECT id, email, password_hash FROM users WHERE email = ?', [email]);
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Invalid email or password');

    const user = { id: Number(row.id), email: row.email };
    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);


router.post(
  '/google',
  loginLimiter,
  h(async (req, res) => {
    const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!googleClientId) throw new HttpError(503, 'Google Sign-In is not configured');
    const credential = typeof req.body?.credential === 'string' ? req.body.credential.trim() : '';
    if (!credential) throw new HttpError(400, 'Missing Google credential');

    let payload;
    try {
      const oauth = new OAuth2Client(googleClientId);
      const ticket = await oauth.verifyIdToken({ idToken: credential, audience: googleClientId });
      payload = ticket.getPayload();
    } catch {
      throw new HttpError(401, 'Invalid or expired Google sign-in token');
    }

    if (!payload?.email || !payload.email_verified) {
      throw new HttpError(401, 'Google account email is not verified');
    }

    const email = payload.email.trim().toLowerCase();
    let row = await queryGet('SELECT id, email FROM users WHERE email = ?', [email]);
    let user;
    if (row) {
      user = { id: Number(row.id), email: row.email };
    } else {
      if (!config.allowSignup) throw new HttpError(403, 'Sign-ups are disabled on this server');
      const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), config.bcryptCost);
      user = await createUser(email, randomPasswordHash, null);
    }

    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);

router.post(
  '/reset-password',
  loginLimiter,
  h(async (req, res) => {
    const { email, recoveryPin, newPassword } = parse(resetPasswordSchema, req.body);
    const row = await queryGet(
      'SELECT id, email, recovery_pin_hash FROM users WHERE email = ?',
      [email],
    );
    const pinOk = await bcrypt.compare(
      recoveryPin,
      row?.recovery_pin_hash ? row.recovery_pin_hash : DUMMY_HASH,
    );
    if (!row || !row.recovery_pin_hash || !pinOk) {
      throw new HttpError(401, 'Invalid email or recovery PIN');
    }

    const passwordHash = await bcrypt.hash(newPassword, config.bcryptCost);
    await queryRun('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, row.id]);

    const user = { id: Number(row.id), email: row.email };
    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);

router.put(
  '/recovery-pin',
  requireAuth,
  csrfProtect,
  h(async (req, res) => {
    const { recoveryPin } = parse(updatePinSchema, req.body);
    const pinHash = await bcrypt.hash(recoveryPin, 10);
    await queryRun('UPDATE users SET recovery_pin_hash = ? WHERE id = ?', [
      pinHash,
      req.user.id,
    ]);
    res.json({ ok: true });
  }),
);

router.put(
  '/password',
  requireAuth,
  csrfProtect,
  h(async (req, res) => {
    const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);
    const row = await queryGet('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    const ok = await bcrypt.compare(currentPassword, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Current password is incorrect');

    const nextHash = await bcrypt.hash(newPassword, config.bcryptCost);
    await queryRun('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, req.user.id]);
    res.json({ ok: true });
  }),
);

router.post(
  '/delete-account',
  requireAuth,
  csrfProtect,
  h(async (req, res) => {
    const { password } = parse(deleteAccountSchema, req.body);
    const row = await queryGet('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) throw new HttpError(401, 'Password is incorrect');

    await queryRun('DELETE FROM users WHERE id = ?', [req.user.id]);
    clearAuthCookie(res);
    res.json({ ok: true });
  }),
);

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user, csrfToken: req.csrf });
});

router.post('/logout', requireAuth, csrfProtect, (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

export default router;
