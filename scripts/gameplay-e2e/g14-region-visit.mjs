// Walking into each of the seven regions earns its "region visited" credit. G14_SEED chooses the world (default 1337).
// REAL INPUT: the W key. SHORTCUTS: teleport to just outside each border, turn to face in, and clear any credit for
// that region picked up by an earlier teleport.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Visit', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 600, height: 340 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const SEED = process.env.G14_SEED ?? '1337';
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
await page.fill('[aria-label="World seed (optional)"]', SEED);
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);
const anchors = { verdant_expanse: [0, 0], ironback_highlands: [-600, -520], silverflow_basin: [620, 300], endless_coast: [0, 860], sunken_plains: [-650, 260], mistveil_wetlands: [600, -450], forgotten_reach: [40, -860] };
const visited = () => page.svc('CivilizationWorld', (w) => w.story.serialize().visited);
for (const [id, [ax, az]] of Object.entries(anchors)) {
  // Border crossings around the anchor where both sides are dry: start 8 m outside, facing in.
  const spots = await page.svc('world', (w, g, a) => {
    const out = [];
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * Math.PI * 2, dx = Math.cos(t), dz = Math.sin(t);
      for (let r = 8; r < 700; r += 4) {
        const at = (d) => [a.x + dx * d, a.z + dz * d];
        if (w.getRegionAt(...at(r)) === a.id) continue;
        const line = [r + 8, r + 4, r, r - 4, r - 8, r - 12].map(at);
        if (line.every(([x, z]) => !w.isWater(x, z) && Math.abs(x) < w.halfSize && Math.abs(z) < w.halfSize) && w.getRegionAt(...at(r - 4)) === a.id && w.getRegionAt(...at(r + 8)) !== a.id) {
          const [x, z] = at(r + 8); out.push({ x, z, y: w.getHeightAt(x, z), yaw: Math.atan2(dx, dz) });
        }
        break;
      }
    }
    return out;
  }, { id, x: ax, z: az });
  let credited = false; let tries = 0; let started = false;
  for (const spot of spots.filter((_, i) => i % 3 === 0).concat(spots)) {
    if (credited || tries >= 6) break;
    tries++;
    await page.svc('player', (s, g, p) => { s.teleportTo(p.x, p.z, p.y + 1); s.rig.yaw = p.yaw; }, spot); await wait(800); await dismissStory(page);
    await page.svc('CivilizationWorld', (w, g, a) => { w.story.visited.delete(a); }, id); await wait(600);
    if ((await visited()).includes(id)) continue; // already inside: try another crossing
    started = true;
    await page.keyboard.down('KeyW');
    for (let i = 0; i < 24 && !credited; i++) { await wait(500); credited = (await visited()).includes(id); }
    await page.keyboard.up('KeyW');
  }
  check(`${id}: walking in earns the visit credit`, started && credited, `crossings ${spots.length}, tries ${tries}`);
}
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
