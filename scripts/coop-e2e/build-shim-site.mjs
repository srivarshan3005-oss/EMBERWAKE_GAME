#!/usr/bin/env node
// FALLBACK ONLY. Bundles the real game sources with a minimal, no-render stand-in for three.js and serves it, so the
// co-op scenarios can run where WebGL/three cannot be used (for example, a sandbox without the real dependency).
// The game logic, UI, networking, voice and audio code under test are the real modules; only rendering is stubbed.
// Prefer `node scripts/coop-e2e/run.mjs`, which tests the real production build.
//   node scripts/coop-e2e/build-shim-site.mjs [port]      then:  E2E_URL=http://localhost:<port> node scripts/coop-e2e/run.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(root, '.e2e-shim-site');
const { build } = await import('esbuild');
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: [path.join(root, 'src/main.ts')], bundle: true, outfile: path.join(out, 'game.js'), format: 'esm', target: 'es2022',
  alias: { '@': path.join(root, 'src'), three: path.join(here, 'shim/three-shim.js') },
  define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"MODE":"test"}' }, logLevel: 'error',
});
fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('src="/src/main.ts"', 'src="/game.js"'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  for (const base of [out, path.join(root, 'public')]) {
    const file = path.join(base, rel === '/' ? '/index.html' : rel);
    if (file.startsWith(base) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' }); fs.createReadStream(file).pipe(res); return; }
  }
  res.writeHead(404).end('not found');
});
const port = Number(process.argv[2] ?? 4180);
server.listen(port, 'localhost', () => console.log(`[shim-site] http://localhost:${port}  (stand-in renderer; see header comment)`));
