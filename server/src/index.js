import { config } from './config.js';
import { initDb } from './db.js';
import { createApp } from './app.js';

await initDb();
const app = createApp();

app.listen(config.port, '0.0.0.0', () => {
  const storage = process.env.TURSO_DATABASE_URL ? 'Turso cloud SQLite' : `local SQLite (${config.dbPath})`;
  console.log(`Expense tracker API listening on http://${config.host}:${config.port} [${storage}]`);
  if (!config.allowSignup) console.log('Sign-ups are disabled (ALLOW_SIGNUP=false).');
});
