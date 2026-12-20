// The on-screen interaction prompt must name the key that really performs the action. Real key presses only (teleport = setup).
import { results, setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Prompt', { server: false });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
await skipIntro(page); await dismissStory(page); await wait(800);
const inv = () => page.svc('GameplayApi', (s) => { let n = 0; for (const x of s.inventory.slots) if (x) n += x.count; return n; });
const nodes = await page.svc('GameplayApi', (s) => { const seen = new Map(); for (const r of [40, 90, 160, 260]) for (const n of s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, r)) { const d = s.resources.getDef(n.defId); if (!d.tool && !seen.has(n.defId)) seen.set(n.defId, { name: d.name, x: n.position.x, y: n.position.y, z: n.position.z }); } return [...seen.values()]; });
check('toolless resource nodes exist', nodes.length >= 3, nodes.map((n) => n.name).join(', '));
const prompt = () => page.evaluate(() => { const el = document.querySelector('.ew-prompt'); return el && getComputedStyle(el).display !== 'none' ? { key: el.querySelector('b')?.textContent ?? '', text: el.textContent ?? '' } : null; });
const freeNames = new Set(nodes.map((n) => n.name));
let ok = 0; let judged = 0; const log = [];
for (const n of nodes.slice(0, 5)) {
  await page.svc('player', (s, g, a) => s.teleportTo(a.x + 1.0, a.z, a.y + 2), n); await wait(1200);
  const p = await prompt();
  if (!p) { log.push(`${n.name}: NO PROMPT`); continue; }
  const code = p.key === 'E' ? 'KeyE' : p.key === 'X' ? 'KeyX' : null;
  const label = p.text.replace(/^[A-Z]+Gather /, '');
  if (!freeNames.has(label)) { log.push(`"${p.text}" (tool-gated, skipped)`); continue; }
  judged++;
  const before = await inv();
  if (code) for (let i = 0; i < 4 && (await inv()) <= before; i++) { await page.keyboard.press(code); await wait(700); }
  const after = await inv();
  log.push(`"${p.text}" key=${p.key}: ${before}->${after}`);
  if (/Gather/i.test(p.text) && code && after > before) ok++;
}
check('every displayed "Gather" prompt names a key that really gathers', judged >= 3 && ok === judged, log.join(' | '));
check('no uncaught page errors', problems.length === 0, problems.join(' ; '));
await env.close();
process.exit(results.some((r) => !r.ok) ? 1 : 0);
