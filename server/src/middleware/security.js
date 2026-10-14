import crypto from 'node:crypto';
import { config } from '../config.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Blocks state-changing requests that a browser says came from another origin.
// (Requests without an Origin header, e.g. curl, still need the CSRF token below.)
export function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();

  let originHost = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    /* "null" and malformed origins are rejected below */
  }
  if (originHost && (originHost === req.get('host') || config.allowedOrigins.includes(origin))) {
    return next();
  }
  return res.status(403).json({ error: 'Cross-origin request blocked' });
}

// CSRF token check. The random token lives inside the signed session JWT (req.csrf) and the
// frontend echoes it in the X-CSRF-Token header. A third-party site can neither read nor set it.
export function csrfProtect(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const sent = Buffer.from(req.get('x-csrf-token') || '');
  const expected = Buffer.from(req.csrf || '');
  if (sent.length === 0 || sent.length !== expected.length || !crypto.timingSafeEqual(sent, expected)) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }
  return next();
}
