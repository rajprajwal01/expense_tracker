import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { queryGet, queryRun, withTx } from '../db.js';
import { HttpError, h, parse } from '../lib/http.js';
import {
  loginSchema,
  resetPasswordSchema,
  signupWithPinSchema,
  updatePinSchema,
} from '../lib/validation.js';
import { clearSession, issueSession, readSession, requireAuth } from '../middleware/auth.js';
import { csrfProtect } from '../middleware/security.js';

const router = Router();

const DUMMY_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKxGhu67.l2p6o9bI/6B7T2yH5N6H9c6S8G1e';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

router.get('/config', (req, res) => {
  res.json({ allowSignup: config.allowSignup });
});

router.get('/me', (req, res) => {
  const s = readSession(req);
  if (!s) return res.status(401).json({ error: 'Not signed in' });
  res.json({ user: s.user, csrfToken: s.csrfToken });
});

router.post(
  '/signup',
  authLimiter,
  h(async (req, res) => {
    if (!config.allowSignup) {
      throw new HttpError(403, 'Sign-up is disabled on this server');
    }
    const { email, password, recoveryPin } = parse(signupWithPinSchema, req.body);

    const existing = await queryGet('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) throw new HttpError(409, 'An account with that email already exists');

    const [passwordHash, pinHash] = await Promise.all([
      bcrypt.hash(password, config.bcryptCost),
      bcrypt.hash(recoveryPin, 10),
    ]);

    const user = await withTx(async (tx) => {
      const info = await tx.run(
        'INSERT INTO users (email, password_hash, recovery_pin_hash) VALUES (?, ?, ?)',
        [email, passwordHash, pinHash],
      );
      await tx.run('INSERT INTO settings (user_id) VALUES (?)', [info.lastInsertRowid]);
      return { id: info.lastInsertRowid, email };
    });

    const csrfToken = issueSession(res, user);
    res.status(201).json({ user, csrfToken });
  }),
);

router.post(
  '/login',
  authLimiter,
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
  '/reset-password',
  authLimiter,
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

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

export default router;
