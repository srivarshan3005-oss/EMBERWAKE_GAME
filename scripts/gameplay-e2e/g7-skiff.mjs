// Skiff: research gate -> board with E -> steer with WASD -> cannot leave the water -> disembark -> save/reload keeps it.
// Real key presses for every action. Setup shortcuts (teleport, granting the Woodworking tech) are marked "setup".
import { results, setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Skiff', { server: false });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const mod = (id, fn, a) => page.evaluate(({ id, src, a }) => { const m = window.__emberwake.modules.registered.find((x) => x.id === id); return new Function('m', 'g', 'a', `return (${src})(m, g, a)`)(m, window.__emberwake, a); }, { id, src: fn.toString(), a });
const world = (fn, a) => page.svc('world', fn, a);
const boot = async (resume) => {
  await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, resume ? 'RESUME OPERATION' : 'DEPLOY');
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
  await skipIntro(page); await dismissStory(page); await wait(1200);
};
await boot(false);
const boat = () => mod('phase6-world', (m) => ({ x: m.boatX, z: m.boatZ, aboard: m.aboard }));
const inWater = (x, z) => world((s, g, a) => s.isWater(a.x, a.z), { x, z });
const toast = () => page.evaluate(() => document.body.innerText);

// setup: stand on dry land within boarding range of the skiff
const b0 = await boat();
const shore = await world((s, g, a) => { for (const r of [3, 4, 5, 6, 7]) for (let i = 0; i < 36; i++) { const x = a.x + Math.cos(i / 36 * 6.283) * r; const z = a.z + Math.sin(i / 36 * 6.283) * r; if (!s.isWater(x, z) && s.getHeightAt(x, z) > s.waterLevel + 0.2) return { x, z, h: s.getHeightAt(x, z) }; } return null; }, b0);
check('a dry spot within boarding range of the skiff exists', !!shore, JSON.stringify({ boat: b0, shore }));
await page.svc('player', (s, g, a) => s.teleportTo(a.x, a.z, a.h + 1), shore); await wait(1200);

// E acts on whatever the prompt names, so turn (as a player would) until it names the skiff.
const skiffPrompt = async () => {
  await dismissStory(page);
  for (let k = 0; k < 9; k++) {
    const text = await page.evaluate(() => { const e = document.querySelector('.ew-prompt:not(.ew-hint)'); return e && getComputedStyle(e).display !== 'none' ? e.textContent : ''; });
    if (/skiff/.test(text)) return text;
    await page.svc('player', (s, g, a) => { s.rig.yaw = a; }, k * 0.8); await wait(600);
  }
  // Say what took the prompt instead, so a failure can be explained.
  console.log('NO SKIFF PROMPT', JSON.stringify(await mod('phase6-world', (m, g) => { const sv = (n) => [...g.services.services.entries()].find(([t]) => t.name === n)?.[1]; const f = sv('interaction').getFocused(); const p = m.player.position; return { focus: f && [f.id, f.prompt, f.priority], boatDistance: Math.hypot(p.x - m.boatX, p.z - m.boatZ), locked: m.player.controlsLocked, phase: sv('game').phase }; })));
  return '';
};
// 1) research gate
check('the prompt names the skiff before boarding', /Board the skiff \(needs Woodworking\)/.test(await skiffPrompt()));
const known = await page.svc('GameplayApi', (s) => s.science.isResearched('woodworking'));
check('Woodworking is not researched at the start', known === false);
await page.keyboard.press('KeyE'); await wait(900);
check('E without Woodworking does NOT board', (await boat()).aboard === false);
check('...and explains what to research', /Woodworking/.test(await toast()));

// 2) research it (setup: mark the tech complete; the research UI itself is covered by the science test), then board with E
await page.svc('GameplayApi', (s) => { s.science.completed ? s.science.completed.add('woodworking') : s.science.done?.add('woodworking'); });
const nowKnown = await page.svc('GameplayApi', (s) => s.science.isResearched('woodworking'));
check('setup: Woodworking now counts as researched', nowKnown === true);
await skiffPrompt(); await page.keyboard.press('KeyE'); await wait(1000);
check('E with Woodworking boards the skiff', (await boat()).aboard === true);

// 3) steer with real keys; the skiff must stay on water at every sample, and actually move
const trail = []; const start = await boat(); let maxDist = 0;
for (const keys of [['KeyW', 'KeyA'], ['KeyW'], ['KeyW', 'KeyA'], ['KeyW'], ['KeyW', 'KeyD'], ['KeyW'], ['KeyW', 'KeyD'], ['KeyW']]) {
  for (const k of keys) await page.keyboard.down(k);
  for (let t = 0; t < 1500; t += 500) { await wait(500); const p = await boat(); trail.push(p); maxDist = Math.max(maxDist, Math.hypot(p.x - start.x, p.z - start.z)); }
  for (const k of keys) await page.keyboard.up(k);
}
const wet = []; for (const p of trail) wet.push(await inWater(p.x, p.z));
check('WASD moves the skiff (at least 3 m from where it started)', maxDist >= 3, `max ${maxDist.toFixed(1)} m over ${trail.length} samples`);
check('the skiff is on water at every sample (it cannot leave the water)', wet.every(Boolean), `${wet.filter(Boolean).length}/${wet.length}`);

// 4) save while aboard, reload, resume
const aboardBefore = await boat();
const saved = await page.svc('save', (s) => s.save(undefined, 'manual')); check('manual save succeeds', saved === true);
await page.reload(); await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60000 }); await wait(2000);
await boot(true);
const back = await boat();
check('after reload the skiff is where it was (within 3 m)', Math.hypot(back.x - aboardBefore.x, back.z - aboardBefore.z) < 3, `${aboardBefore.x.toFixed(1)},${aboardBefore.z.toFixed(1)} -> ${back.x.toFixed(1)},${back.z.toFixed(1)}`);
check('after reload the player is still aboard', back.aboard === true);
check('the Woodworking unlock survived the reload', await page.svc('GameplayApi', (s) => s.science.isResearched('woodworking')));

// 5) disembark with E
// The random world and scripted steering can end in open water, where the game rightly refuses to land.
// SHORTCUT: bring the skiff back to its starting shore before disembarking.
await mod('phase6-world', (m, g, a) => { m.boatX = a.x; m.boatZ = a.z; m.player.teleportTo(a.x, a.z, m.world.waterLevel + 0.6); }, { x: b0.x, z: b0.z }); await wait(1200);
check('aboard, the prompt offers to leave', /Leave the skiff/.test(await skiffPrompt()));
await page.keyboard.press('KeyE'); await wait(1200);
check('E leaves the skiff', (await boat()).aboard === false);
check('no uncaught page errors', problems.length === 0, problems.join(' ; '));
await env.close();
process.exit(results.some((r) => !r.ok) ? 1 : 0);
