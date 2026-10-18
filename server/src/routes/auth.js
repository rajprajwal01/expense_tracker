import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.js';
import { db } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { csrfProtect } from '../middleware/security.js';
import { HttpError, h } from '../lib/http.js';

const router = Router();

const googleClientId =
  process.env.GOOGLE_CLIENT_ID ||
  '797121057435-gqd1hf89sk0c7ja94locp0c62j8fft0b.apps.googleusercontent.com';
const googleClient = new OAuth2Client(googleClientId);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateMax,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

const findByEmail = db.prepare('SELECT id, email FROM users WHERE email = ?');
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
    httpOnly: true,
    sameSite: 'strict',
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
