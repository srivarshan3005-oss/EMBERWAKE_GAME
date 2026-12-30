// One hazard and one mission with real input. Hazard: a stripe cat attacks once the grace days are over. Water: swimming is free, but diving past your air supply drowns you.
// Mission: walking up to a petrified sleeper completes "The Sleepers in the Grass".
// REAL INPUT: the W key. SHORTCUTS: teleports and turning to face the target; three days skipped before the cat.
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
// 3) the animal hazard: walk up to a stripe cat once the new-settler grace is over.
// SHORTCUTS: three civilization days are skipped, and the player is placed 25 m from a cat.
await page.svc('CivilizationWorld', (w) => { for (let i = 0; i < 3; i++) w.advanceDay(); });
const cat = await page.svc('CivilizationWorld', (w) => { const c = w.wildlife.list().filter((a) => a.species === 'stripe_cat' && !a.domesticated && Math.hypot(a.position.x, a.position.z) > 130)[0]; return c ? { id: c.id, x: c.position.x, z: c.position.z } : null; });
check('there is a stripe cat outside the camp ring', !!cat);
await stand(cat.x + 10, cat.z, cat.x, cat.z); await wait(1500);
// Keep turning toward wherever the cat is now.
const distanceToCat = () => page.evaluate((id) => { const sv = (n) => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1]; const pl = sv('player'); const c = sv('CivilizationWorld').wildlife.list().find((a) => a.id === id); return c ? Math.hypot(c.position.x - pl.position.x, c.position.z - pl.position.z) : Infinity; }, cat.id);
const chase = () => page.evaluate((id) => { const sv = (n) => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1]; const pl = sv('player'); const c = sv('CivilizationWorld').wildlife.list().find((a) => a.id === id); if (!c) return Infinity; const d = Math.hypot(c.position.x - pl.position.x, c.position.z - pl.position.z); pl.rig.yaw = Math.atan2(pl.position.x - c.position.x, pl.position.z - c.position.z); return Math.round(d); }, cat.id);
const health = () => page.svc('GameplayApi', (s) => s.vitals.state.health);
const before = await health();
const hurt = await walk(async () => { await chase(); return (await health()) < before - 5; }, 40);
check('a stripe cat attacks and costs health', hurt, `${before.toFixed(0)} -> ${(await health()).toFixed(0)}, cat ${await chase()} m away, day ${await page.svc('CivilizationWorld', (w) => w.civ.day)}`);
// The player responds: turn away and run until the attacks stop.
const gapToCat = await chase();
const flee = async () => { const d = await chase(); await page.svc('player', (s) => { s.rig.yaw += Math.PI; }); return d; };
let far = gapToCat; const healthBeforeFlee = await health();
for (let i = 0; i < 30 && far < 40; i++) { await dismissStory(page); far = await flee(); await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); await wait(1500); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft'); }
far = await distanceToCat();
await wait(5000);
const healthAfterFlee = await health();
check('running away ends the attack with the player alive', far >= 40 && healthAfterFlee > 0 && healthAfterFlee >= healthBeforeFlee - 0.5, `cat ${far.toFixed(1)} m, health ${healthBeforeFlee.toFixed(0)} -> ${healthAfterFlee.toFixed(0)}`);
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
