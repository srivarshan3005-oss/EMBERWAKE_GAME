// The Silverflow region mission, completed by walking up to two sleepers there.
// REAL INPUT: the W key. SHORTCUTS: the mission's prerequisite is marked complete and the player is placed 30 m from
// each sleeper, facing it.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Silver', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 480, height: 270 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await page.fill('[aria-label="World seed (optional)"]', '1337'); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(800);
const status = () => page.svc('RevivalSystem', (s) => s.missionStatus('exp_silverflow'));
check('the mission is locked at the start', (await status()) === 'locked', await status());
await page.svc('RevivalSystem', (s) => { s.missions.set('main_hands', { ...(s.missions.get('main_hands') ?? {}), id: 'main_hands', status: 'completed' }); s.refreshMissions(); }); // shortcut
check('it opens after its prerequisite', (await status()) === 'active', await status());
const sleepers = await page.svc('RevivalSystem', (s) => s.allStatues().filter((x) => x.region === 'silverflow_basin').map((x) => ({ id: x.id, x: x.position.x, z: x.position.z })));
check('Silverflow Basin has at least two sleepers', sleepers.length >= 2, `${sleepers.length}`);
for (const [n, z] of sleepers.slice(0, 2).entries()) {
  await page.evaluate((a) => { const sv = (k) => [...window.__emberwake.services.services.entries()].find(([t]) => t.name === k)?.[1]; const w = sv('world'), p = sv('player');
    // Start on dry ground 30 m away.
    let x = a.x + 30, zz = a.z; for (let k = 0; k < 16 && w.isWater(x, zz); k++) { x = a.x + Math.cos(k * 0.4) * 30; zz = a.z + Math.sin(k * 0.4) * 30; }
    p.teleportTo(x, zz, w.getHeightAt(x, zz) + 1); p.rig.yaw = Math.atan2(x - a.x, zz - a.z); }, z);
  await wait(1200);
  const found = () => page.svc('RevivalSystem', (s, g, id) => s.getStatue(id).discovered, z.id);
  for (let i = 0; i < 40 && !(await found()); i++) { await dismissStory(page); await page.keyboard.down('KeyW'); await wait(900); await page.keyboard.up('KeyW'); }
  check(`walking up discovers sleeper ${n + 1}`, await found());
}
for (let i = 0; i < 20 && (await status()) !== 'completed'; i++) await wait(1000);
check('the mission completes', (await status()) === 'completed', await status());
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
