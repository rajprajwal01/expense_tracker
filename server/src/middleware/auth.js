import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db.js';

const findUser = db.prepare('SELECT id, email FROM users WHERE id = ?');

// Verifies the httpOnly session cookie (JWT, HS256 only) and loads the user.
export function requireAuth(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    const user = findUser.get(Number(payload.sub));
    if (!user || typeof payload.csrf !== 'string') {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    req.user = user;
    req.csrf = payload.csrf;
    return next();
  } catch {
    return res.status(401).json({ error: 'Not authenticated' });
  }
}
