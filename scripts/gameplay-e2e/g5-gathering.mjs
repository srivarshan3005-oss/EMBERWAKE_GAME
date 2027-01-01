// Real-input gathering regression: the ONLY gameplay actions are real key presses (X = gather, E = examine).
// Teleporting next to a real resource node is test setup (walking across the world would make the test slow and flaky).
import { results, setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Gatherer', { server: false });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
await skipIntro(page); await dismissStory(page); await wait(800);
check('controls unlocked', (await page.svc('player', (s) => s.controlsLocked)) === false);

const inv = () => page.svc('GameplayApi', (s) => { const o = {}; for (const x of s.inventory.slots) if (x) o[x.itemId] = (o[x.itemId] ?? 0) + x.count; return o; });
const nearest = () => page.svc('GameplayApi', (s, g) => { const pl = [...g.services.services.entries()].find(([k]) => k.name === 'player')[1]; const p = pl.position; const t = s.getInteractables({ x: p.x, y: p.y, z: p.z }, 4.6).filter((i) => i.kind === 'resource').sort((a, b) => Math.hypot(a.position.x - p.x, a.position.z - p.z) - Math.hypot(b.position.x - p.x, b.position.z - p.z))[0]; return t ? { id: t.id, label: t.label, d: Math.hypot(t.position.x - p.x, t.position.z - p.z) } : null; });
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);

// Real nodes around the start (the world seed differs per run, so choose nodes from the live node list).
const kinds = await page.svc('GameplayApi', (s) => { const seen = new Map(); for (const r of [40, 90, 160, 260]) for (const n of s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, r)) { const d = s.resources.getDef(n.defId); if (!seen.has(n.defId)) seen.set(n.defId, { defId: n.defId, name: d.name, tool: !!d.tool, x: n.position.x, y: n.position.y, z: n.position.z }); } return [...seen.values()]; });
// Story scenes can open at any moment and take over input; click through them (as a player would) before each key press.
const press = async (key) => { await dismissStory(page); await page.keyboard.press(key); };
const free = kinds.filter((k) => !k.tool); const gated = kinds.filter((k) => k.tool);
check('several toolless and tool-gated node types exist near the start', free.length >= 3 && gated.length >= 1, `free: ${free.map((k) => k.name).join(', ')} | gated: ${gated.map((k) => k.name).join(', ')}`);
const goTo = async (k) => { await page.svc('player', (s, g, a) => s.teleportTo(a.x + 1.2, a.z, a.y + 2), k); await wait(900); };

// 1) Real X press next to a toolless node.
await goTo(free[0]);
const n0 = await nearest();
check('a resource node is within reach after walking up to it', !!n0, JSON.stringify(n0));
const before = await inv();
let presses = 0;
for (; presses < 4 && total(await inv()) <= total(before); ) { await press('KeyX'); presses++; await wait(800); }
const after = await inv();
const why = total(after) > total(before) ? "" : JSON.stringify(await page.evaluate(() => { const sv = (n) => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1]; const p = sv("player"); return { locked: p.controlsLocked, grounded: p.grounded, swimming: p.swimming, pos: [p.position.x, p.position.y, p.position.z].map((v) => Math.round(v)), enabled: sv("input").gameplayEnabled, toasts: [...document.querySelectorAll(".ew-toast")].map((e) => e.textContent.slice(0, 70)) }; }));
check("pressing X (gather) increases the inventory", total(after) > total(before), `${free[0].name}: ${total(before)} -> ${total(after)} after ${presses} press(es) ${JSON.stringify(n0)} ${why}`);

// 2) Several different toolless node types, each gathered with real key presses.
let gathered = 0; const log = [];
for (const k of free.slice(0, 6)) {
  await goTo(k);
  const b = total(await inv());
  for (let i = 0; i < 3; i++) { await press('KeyX'); await wait(700); }
  const a = total(await inv());
  log.push(`${k.name}: ${b}->${a}`);
  if (a > b) gathered++;
}
check('X gathers from at least 3 distinct toolless node types', gathered >= 3, log.join(' | '));

// 2b) Tool-gated node is refused without a tool: nothing is added to the pack.
// X gathers the nearest node that needs no tool, so pick a gated node with none of those beside it.
const alone = await page.svc('GameplayApi', (s, g, names) => {
  const all = s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, 600);
  const def = (n) => s.resources.getDef(n.defId);
  const n = all.find((a) => def(a).name === names && all.every((b) => def(b).tool || Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 8));
  return n ? { x: n.position.x, y: n.position.y, z: n.position.z } : null;
}, gated[0].name);
check(`found a ${gated[0].name} standing on its own`, !!alone);
await goTo(alone ?? gated[0]);
const gb = total(await inv());
for (let i = 0; i < 3; i++) { await press('KeyX'); await wait(600); }
check(`${gated[0].name} needs a tool: X without it yields nothing`, total(await inv()) === gb, `${gb} -> ${total(await inv())}`);

// 3) E is the world-examine key and must not crash or desync gathering; X must still work afterwards.
await press('KeyE'); await wait(400);
check('flow stays in exploration after pressing E', (await page.svc('flow', (s) => s.state)) === 'exploration');
check('no uncaught page errors', problems.length === 0, problems.join(' ; '));
await env.close();
const failed = results.filter((r) => !r.ok).length;
process.exit(failed ? 1 : 0);
