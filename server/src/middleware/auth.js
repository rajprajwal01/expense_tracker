import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { queryGet } from '../db.js';

// Verifies the httpOnly session cookie (JWT, HS256 only) and loads the user.
export async function requireAuth(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) return res.status(401).json({ error: 'Not authenticated' });

  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    const user = await queryGet('SELECT id, email FROM users WHERE id = ?', [Number(payload.sub)]);
    if (!user || typeof payload.csrf !== 'string') {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    req.user = { id: Number(user.id), email: user.email };
    req.csrf = payload.csrf;
    return next();
  } catch {
    return res.status(401).json({ error: 'Not authenticated' });
  }
}
