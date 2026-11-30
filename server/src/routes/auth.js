import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.js';
import { queryGet, queryRun, withTx } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { csrfProtect } from '../middleware/security.js';
import { HttpError, h } from '../lib/http.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateMax,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

async function createUser(email, passwordHash) {
  return withTx(async (tx) => {
    const { lastInsertRowid } = await tx.run(
      'INSERT INTO users (email, password_hash, recovery_pin_hash) VALUES (?, ?, ?)',
      [email, passwordHash, null],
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
  res.json({
    allowSignup: config.allowSignup,
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  });
});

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
    const row = await queryGet('SELECT id, email FROM users WHERE email = ?', [email]);
    let user;
    if (row) {
      user = { id: Number(row.id), email: row.email };
    } else {
      if (!config.allowSignup) throw new HttpError(403, 'Sign-ups are disabled on this server');
      const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), config.bcryptCost);
      user = await createUser(email, randomPasswordHash);
    }

    const csrfToken = issueSession(res, user);
    res.json({ user, csrfToken });
  }),
);

router.post('/signup', (req, res) => res.status(403).json({ error: 'Please sign in with Google' }));
router.post('/login', (req, res) => res.status(403).json({ error: 'Please sign in with Google' }));
router.post('/reset-password', (req, res) => res.status(403).json({ error: 'Please sign in with Google' }));

router.post(
  '/delete-account',
  requireAuth,
  csrfProtect,
  h(async (req, res) => {
    if (req.body?.confirm !== 'DELETE') {
      throw new HttpError(400, 'Type DELETE to confirm account deletion');
    }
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
