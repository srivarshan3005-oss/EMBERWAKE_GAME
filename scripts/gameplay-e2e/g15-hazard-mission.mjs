// One hazard and one mission with real input. Hazard: swimming is free, but diving past your air supply drowns you, and surfacing is the way out.
// Animals are not tested here: whether one reaches you depends on where it has wandered.
// Mission: walking up to a petrified sleeper completes "The Sleepers in the Grass".
// REAL INPUT: the W and Ctrl keys. SHORTCUTS: teleports and turning to face the target.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Hazard', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 480, height: 270 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await page.fill('[aria-label="World seed (optional)"]', '1337'); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(800);
const toasts = () => page.evaluate(() => window.__toasts);
await page.evaluate(() => { window.__toasts = []; new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.classList?.contains('ew-toast')) window.__toasts.push(n.textContent); }).observe(document.body, { childList: true, subtree: true }); });
const stand = (x, z, tx, tz) => page.svc('player', (s, g, a) => { s.teleportTo(a.x, a.z, [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'world')[1].getHeightAt(a.x, a.z) + 1); s.rig.yaw = Math.atan2(a.x - a.tx, a.z - a.tz); }, { x, z, tx, tz });
/** Hold W for up to `seconds`, releasing and pressing again after story scenes, until `done`. */
const walk = async (done, seconds) => {
  for (let i = 0; i < seconds; i++) { await dismissStory(page); await page.keyboard.down('KeyW'); await wait(1000); await page.keyboard.up('KeyW'); if (await done()) return true; }
  return false;
};
// 1) the sleeper mission
const sleeper = await page.svc('RevivalSystem', (s) => { const x = s.allStatues().filter((o) => !o.discovered).sort((a, b) => Math.hypot(a.position.x, a.position.z) - Math.hypot(b.position.x, b.position.z))[0]; return x ? { x: x.position.x, z: x.position.z, id: x.id } : null; });
check('there is an undiscovered sleeper to find', !!sleeper);
await stand(sleeper.x + 30, sleeper.z, sleeper.x, sleeper.z); await wait(1500);
const found = () => page.svc('RevivalSystem', (s) => s.discoveredCount());
const doneToast = async () => (await toasts()).some((t) => /Mission complete: The Sleepers/.test(t));
const walked = await walk(async () => (await found()) > 0 && (await doneToast()), 45);
check('walking toward a sleeper discovers one and completes the mission', walked, JSON.stringify({ discovered: await found(), toasts: (await toasts()).filter((t) => /Mission/.test(t)) }));
// 2) the water hazard
const shore = await page.svc('world', (w) => {
  for (let r = 20; r < 500; r += 3) for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2, at = (d) => [Math.cos(a) * d, Math.sin(a) * d];
    if (!w.isWater(...at(r)) && [3, 6, 9, 12].every((m) => w.waterLevel - w.getHeightAt(...at(r + m)) > (m > 4 ? 1.4 : 0))) return { x: at(r)[0], z: at(r)[1], tx: at(r + 12)[0], tz: at(r + 12)[1] };
  }
  return null;
});
check('there is a shore with deep water ahead', !!shore);
await stand(shore.x, shore.z, shore.tx, shore.tz); await wait(1500);
const swam = await walk(() => page.svc('player', (s) => s.swimming), 30);
check('walking into deep water starts swimming', swam);
// Diving (hold Ctrl while swimming): air runs out after about 24 s of play, then drowning costs health. Surfacing refills it.
const hp = () => page.svc('GameplayApi', (s) => s.vitals.state.health);
const air = () => page.svc('player', (s) => ({ breath: s.breath, under: s.submerged }));
const wet = await hp(); let lowest = 1; let drowned = false;
await dismissStory(page); await page.keyboard.down('ControlLeft');
for (let i = 0; i < 90 && !drowned; i++) { await wait(1000); const a = await air(); lowest = Math.min(lowest, a.breath); drowned = a.breath <= 0 && (await hp()) < wet - 5; }
check('diving drains the air supply and then drowning costs health', drowned, `lowest air ${lowest.toFixed(2)}, health ${wet.toFixed(0)} -> ${(await hp()).toFixed(0)}`);
await page.keyboard.up('ControlLeft'); await wait(6000);
const up = await air(); const safe = await hp(); await wait(3000);
check('surfacing refills the air and stops the damage', !up.under && up.breath > 0.5 && (await hp()) >= safe - 0.5, JSON.stringify(up));
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
