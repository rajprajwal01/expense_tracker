// Runs the API server and the Vite dev server together (no extra dependencies).
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const jobs = [
  ['server', ['--prefix', 'server', 'run', 'dev']],
  ['client', ['--prefix', 'client', 'run', 'dev']],
];

let shuttingDown = false;
const children = jobs.map(([name, args]) => {
  const child = spawn(npm, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  child.on('exit', (code) => {
    if (!shuttingDown) console.log(`[${name}] exited with code ${code}`);
    shutdown();
  });
  return child;
});

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) if (!c.killed) c.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
