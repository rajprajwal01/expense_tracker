import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import './db.js';
import { requireAuth } from './middleware/auth.js';
import { csrfProtect, originCheck } from './middleware/security.js';
import authRoutes from './routes/auth.js';
import transactionRoutes from './routes/transactions.js';
import settingsRoutes from './routes/settings.js';
import summaryRoutes from './routes/summary.js';
import csvRoutes from './routes/csv.js';
import debtRoutes from './routes/debts.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  // Security headers. The strict CSP blocks inline/third-party scripts, which is the main XSS defence
  // on top of React escaping all rendered text.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://accounts.google.com/gsi/client"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style"], // Recharts sets inline style attributes
          imgSrc: ["'self'", "data:", "https://*.googleusercontent.com"],
          connectSrc: ["'self'", "https://accounts.google.com/gsi/"],
          frameSrc: ["'self'", "https://accounts.google.com/gsi/"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    }),
  );

  app.use(cookieParser());
  app.use(originCheck);

  // The import route accepts a larger body; it must be registered before the global small limit.
  app.get("/api/health", (_req, res) => res.status(200).json({ ok: true }));
app.use('/api/import', express.json({ limit: '2.5mb' }));
  app.use(express.json({ limit: '50kb' }));

  app.use(
    '/api',
    rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false }),
  );
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  
  app.get('/privacy', (req, res) => {
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy Policy — Ledgerly</title><style>body{font-family:system-ui,-apple-system,sans-serif;max-width:680px;margin:48px auto;padding:0 20px;line-height:1.6;color:#1e293b}h1{color:#4f46e5}a{color:#4f46e5}</style></head><body><h1>Ledgerly Privacy Policy</h1><p>Ledgerly is a personal daily expense tracker. When you sign in with Google, we only access your email address to create or identify your Ledgerly account.</p><p>Your expense records, budgets, and debt logs are stored privately for your account and are never sold or shared with third parties. You can delete your account and all associated data at any time from Settings.</p><p><a href="/">← Back to Ledgerly</a></p></body></html>`);
  });

  app.use('/api/auth', authRoutes);

  const protectedApi = express.Router();
  protectedApi.use(requireAuth, csrfProtect);
  protectedApi.use('/transactions', transactionRoutes);
  protectedApi.use('/settings', settingsRoutes);
  protectedApi.use('/summary', summaryRoutes);
  protectedApi.use('/debts', debtRoutes);
  protectedApi.use('/', csvRoutes); // /export and /import
  app.use('/api', protectedApi);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // In production the built React app is served by this same server (same origin = simplest and safest).
  const dist = config.clientDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '30d', immutable: true }));
    app.use(express.static(dist, { index: false }));
    app.get(/^(?!\/api).*/, (req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  // Central error handler: never leaks stack traces or internals to the client.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.status && err.expose !== false && err.type) {
      // body-parser errors (bad JSON, payload too large)
      const msg = err.type === 'entity.too.large' ? 'Request body too large' : 'Invalid request body';
      return res.status(err.status).json({ error: msg });
    }
    if (typeof err.status === 'number' && err.status < 500) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    console.error(err);
    return res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
