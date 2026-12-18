#!/usr/bin/env node
// Starts the cooperative server and the Vite dev server together for local multi-tab / multi-device testing (up to four players).
// The game finds ws://localhost:8787/ws automatically when served from localhost.
import { spawn } from 'node:child_process';

const children = [];
function run(label, command, args, env = {}) {
  const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  child.on('exit', (code) => { console.log(`[dev-coop] ${label} exited (${code ?? 'signal'})`); shutdown(code ?? 0); });
  children.push(child);
}
let closing = false;
function shutdown(code) {
  if (closing) return;
  closing = true;
  for (const c of children) { try { c.kill(); } catch { /* already gone */ } }
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('[dev-coop] cooperative server → ws://localhost:8787/ws');
console.log('[dev-coop] open the game in up to four tabs/devices (use --host for LAN access) and use Co-op → Host a room / Join room.');
run('server', process.execPath, ['server/index.mjs'], { EMBERWAKE_HOST: '0.0.0.0' });
run('vite', process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', '--host']);
