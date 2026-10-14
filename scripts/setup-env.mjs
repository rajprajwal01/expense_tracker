// Creates server/.env from server/.env.example with a freshly generated JWT secret.
// Safe to run repeatedly: it never overwrites an existing .env.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const example = path.join(root, 'server', '.env.example');
const target = path.join(root, 'server', '.env');

if (fs.existsSync(target)) {
  console.log('server/.env already exists - leaving it untouched.');
  process.exit(0);
}

const secret = crypto.randomBytes(48).toString('hex');
const content = fs
  .readFileSync(example, 'utf8')
  .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`);

fs.writeFileSync(target, content, { mode: 0o600 });
console.log('Created server/.env with a new random JWT_SECRET.');
