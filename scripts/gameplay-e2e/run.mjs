#!/usr/bin/env node
// Runs the single-player, Arena, mobile/PWA and layout gameplay scenarios against a served build of the real game.
//   node scripts/gameplay-e2e/run.mjs                 # builds (if needed) and serves with `vite preview`
//   E2E_URL=http://localhost:4173 node scripts/gameplay-e2e/run.mjs [name-filter]
// Requires: npm ci, `npm i -D playwright && npx playwright install chromium`. Exit code 1 if any check fails.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const filter = process.argv[2] ?? '';
let preview = null;
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const tscCli = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

async function waitFor(url, ms = 30_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if ((await fetch(url)).ok) return true; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 300)); }
  return false;
}

if (!process.env.E2E_URL) {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    console.log('[e2e] no dist/ found: running `npm run build` …');
    const tsc = spawnSync(process.execPath, [tscCli, '--noEmit'], { cwd: root, stdio: 'inherit', windowsHide: true });
    if (tsc.status !== 0) { console.error('[e2e] TypeScript check failed'); process.exit(1); }
    const build = spawnSync(process.execPath, [viteCli, 'build'], { cwd: root, stdio: 'inherit', windowsHide: true });
    if (build.status !== 0) { console.error('[e2e] Vite build failed'); process.exit(1); }
  }
  preview = spawn(process.execPath, [viteCli, 'preview', '--port', '4173', '--strictPort', '--host', 'localhost'], { cwd: root, stdio: 'ignore', windowsHide: true });
  preview.on('error', (error) => console.error(`[e2e] preview process failed: ${error.message}`));
  const stopPreview = () => { if (preview && preview.exitCode === null && !preview.killed) preview.kill(); };
  process.once('exit', stopPreview);
  process.env.E2E_URL = 'http://localhost:4173';
  if (!(await waitFor(process.env.E2E_URL))) { console.error('[e2e] preview server did not start'); stopPreview(); process.exit(1); }
}
console.log(`[e2e] game under test: ${process.env.E2E_URL}`);

const files = fs.readdirSync(here).filter((f) => /^g\d+-.*\.mjs$/.test(f) && f.includes(filter)).sort((a, b) => Number(a.match(/^g(\d+)/)[1]) - Number(b.match(/^g(\d+)/)[1]));
let pass = 0; let fail = 0; const failed = [];
for (const f of files) {
  console.log(`\n=== ${f}`);
  const r = spawnSync(process.execPath, [path.join(here, f)], { env: process.env, encoding: 'utf8', timeout: 900_000, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  process.stdout.write(out);
  const p = (out.match(/^PASS /gm) ?? []).length; const x = (out.match(/^FAIL /gm) ?? []).length;
  pass += p; fail += x;
  if (r.status !== 0 || x > 0) { failed.push(f); if (x === 0) fail++; }
}
if (preview && preview.exitCode === null && !preview.killed) preview.kill();
console.log(`\n[e2e] ${files.length} scenario files · ${pass} checks passed · ${fail} failed${failed.length ? ` · failing: ${failed.join(', ')}` : ''}`);
process.exit(fail ? 1 : 0);
