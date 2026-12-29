// Clay walk: REAL INPUT is the W key. SHORTCUT: teleport to 12 m from the nearest Clay Bank, on 8 bearings (dry starts only).
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Clay', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 600, height: 340 });
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
await page.fill('[aria-label="World seed (optional)"]', process.env.SEED ?? '1337');
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);
const camp = await page.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));
const bank = await page.svc('GameplayApi', (s, g, c) => { const d = (n) => Math.hypot(n.position.x - c.x, n.position.z - c.z); s.resources.populateArea({ minX: c.x - 450, maxX: c.x + 450, minZ: c.z - 450, maxZ: c.z + 450 }); const n = s.resources.getNodesNear({ x: c.x, y: 0, z: c.z }, 450, true).filter((n) => n.defId === 'clay_bank').sort((a, b) => d(a) - d(b))[0]; return n ? { x: n.position.x, z: n.position.z, dist: d(n) } : null; }, camp);
if (!bank) throw new Error('no clay bank within 450 m of camp ' + JSON.stringify(camp));
console.log('bank', JSON.stringify(bank));
const pos = () => page.svc('player', (s) => ({ x: s.position.x, y: s.position.y, z: s.position.z }));
let tried = 0;
for (let k = 0; k < 8; k++) {
  const t = k * Math.PI / 4, dx = Math.cos(t), dz = Math.sin(t);
  const start = await page.svc('world', (w, g, a) => w.isWater(a.x, a.z) ? null : { x: a.x, z: a.z, y: w.getHeightAt(a.x, a.z) }, { x: bank.x + dx * 12, z: bank.z + dz * 12 });
  if (!start) { console.log(`bearing ${k * 45}: start is water, skipped`); continue; }
  tried++;
  await page.svc('player', (s, g, a) => { s.teleportTo(a.x, a.z, a.y + 1); s.rig.yaw = a.yaw; }, { ...start, yaw: Math.atan2(dx, dz) });
  await wait(1000); await dismissStory(page);
  let best = 99; await page.keyboard.down('KeyW');
  for (let i = 0; i < 24 && best > 2.5; i++) {
    await wait(500);
    if (await dismissStory(page)) { await page.keyboard.up('KeyW'); await page.keyboard.down('KeyW'); }
    const p = await pos(); best = Math.min(best, Math.hypot(p.x - bank.x, p.z - bank.z));
  }
  await page.keyboard.up('KeyW');
  let detail = '';
  if (best > 2.5) detail = JSON.stringify(await page.svc('world', (w, g, a) => ({ at: a.p, water: w.isWater(a.p.x, a.p.z), heightsToBank: [0, 0.5, 1, 2].map((d) => { const l = Math.hypot(a.b.x - a.p.x, a.b.z - a.p.z); return +w.getHeightAt(a.p.x + (a.b.x - a.p.x) * d / l, a.p.z + (a.b.z - a.p.z) * d / l).toFixed(2); }) }), { p: await pos(), b: bank }));
  check(`bearing ${k * 45}: reaches the bank`, best <= 2.5, `closest ${best.toFixed(1)} m ${detail}`);
}
check('at least one dry start', tried > 0, `${tried}`);
await env.close();
