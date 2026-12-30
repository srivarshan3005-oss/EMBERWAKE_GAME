// S3 first pass: visit each of the seven regions in the running game and record what is actually there.
// SHORTCUT: teleports to each region anchor. Set G13_SEED to choose the world. Hazards and missions are NOT checked here.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Regions', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 600, height: 340 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
// A fixed seed, typed into the game's own field. G13_SEED picks one; 1337 by default.
const SEED = process.env.G13_SEED ?? '1337';
await page.fill('[aria-label="World seed (optional)"]', SEED);
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);
check(`the world uses seed ${SEED}`, String(await page.svc('world', (w) => w.seed)) === SEED);
const anchors = { verdant_expanse: [0, 0], ironback_highlands: [-600, -520], silverflow_basin: [620, 300], endless_coast: [0, 860], sunken_plains: [-650, 260], mistveil_wetlands: [600, -450], forgotten_reach: [40, -860] };
const seen = [];
for (const [id, [x, z]] of Object.entries(anchors)) {
  await page.evaluate(({ x, z }) => { const s = (n) => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1]; const w = s('world'); let px = x, pz = z; for (let r = 0; r < 200 && w.isWater(px, pz); r += 8) { px = x + r; pz = z + r / 2; } s('player').teleportTo(px, pz, w.getHeightAt(px, pz) + 2); }, { x, z });
  await wait(5000); await dismissStory(page);
  const facts = await page.evaluate(({ ax, az }) => {
    const s = (n) => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1];
    const w = s('world'); const p = s('player').position; const gp = s('GameplayApi'); const heights = []; let water = 0;
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) { heights.push(w.getHeightAt(p.x + i * 8, p.z + j * 8)); if (w.isWater(p.x + i * 8, p.z + j * 8)) water++; }
    const near = (o) => Math.hypot(o.position.x - p.x, o.position.z - p.z) < 160;
    return { region: w.getRegionAt(p.x, p.z), relief: Math.round(Math.max(...heights) - Math.min(...heights)), waterPct: Math.round(water / heights.length * 100),
      nodes: [...new Set(gp.resources.getNodesNear(p, 100).map((n) => n.defId))].sort(),
      wildlife: (() => { const animals = s('CivilizationWorld').wildlife.list(); const mine = animals.filter((a) => a.region === w.getRegionAt(p.x, p.z));
        const by = {}; for (const a of mine) by[a.species] = (by[a.species] ?? 0) + 1;
        const d = animals.map((a) => Math.hypot(a.position.x - p.x, a.position.z - p.z));
        const drawn = window.__emberwake.modules.registered.find((m) => m.id === 'creature-visuals').animals;
        return { inRegion: by, within160m: animals.filter((a) => Math.hypot(a.position.x - ax, a.position.z - az) < 160).length, /* from the anchor: the coast anchor is open sea and the player stands on land */ nearestM: Math.round(Math.min(...d)), drawn: [...drawn.values()].filter((v) => v.group.visible).length }; })() };
  }, { ax: x, az: z });
  console.log('REGION', id, JSON.stringify(facts));
  check(`${id}: live animals are near the anchor`, facts.wildlife.within160m > 0, JSON.stringify(facts.wildlife));
  check(`${id}: the player is in that region and it has resources`, facts.region === id && facts.nodes.length > 0, facts.region);
  seen.push(facts);
}
check('no two regions offer the same set of resources', new Set(seen.map((f) => f.nodes.join())).size === seen.length);
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
