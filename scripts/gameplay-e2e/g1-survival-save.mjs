// Survival gameplay in a real browser: boot, New Journey, movement, camera, inventory/crafting, damage/death/respawn, save -> reload -> resume.
import { setup, check, wait, newPage, clickText, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Solo', { server: false });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|ReadPixels/i.test(m.text())) problems.push('console: ' + m.text().slice(0, 160)); });
page.on('requestfailed', (r) => { if (!/favicon/.test(r.url())) problems.push('requestfailed: ' + r.url()); });
const phase = () => page.svc('game', (s) => s.phase);
const gp = (fn, a) => page.svc('GameplayApi', fn, a);

// v0.8.0 boots into the Arena lobby; Survival remains one tap away.
check('first screen is the Arena lobby', (await page.svc('flow', (s) => s.state)) === 'lobby' && await page.locator('.ar-lobby').isVisible());
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
const btns = await page.$$eval('button', (bs) => bs.map((b) => b.textContent.trim()));
check('Survival menu exposes New Journey, Battle Lobby, Co-op and Settings', ['DEPLOY', 'BATTLE LOBBY', 'CO-OP', 'SYSTEM SETTINGS'].every((t) => btns.some((b) => b.includes(t))), btns.filter((b) => /DEPLOY|LOBBY|CO-OP|SETTINGS/.test(b)).join(' | '));
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
check('New Journey enters the playing phase', (await phase()) === 'playing');
await skipIntro(page); await dismissStory(page); await wait(800);
check('controls unlocked after intro', (await page.svc('player', (s) => s.controlsLocked)) === false);

// movement (keyboard)
const p0 = await page.svc('player', (s) => [s.position.x, s.position.z]);
await page.keyboard.down('KeyW');
const moved = await page.waitForFunction(([x, z]) => {
  const player = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'player')?.[1];
  return !!player && Math.hypot(player.position.x - x, player.position.z - z) > 0.5;
}, p0, { timeout: 5000, polling: 100 }).then(() => true).catch(() => false);
await page.keyboard.up('KeyW');
const p1 = await page.svc('player', (s) => [s.position.x, s.position.z]);
const movement = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
check('W moves the player', moved && movement > 0.5, `moved ${movement.toFixed(2)}`);
// camera (mouse look through pointer lock, fall back to keyboard turn if lock unavailable)
const yaw0 = await page.svc('player', (s) => s.lookYaw);
// NOTE: real pointer lock crashes headless Chromium for this game (see UNIFIED-AUDIT-REPORT.md), so the lock state is faked and real mousemove events carry movementX.
const lookResult = await page.evaluate(() => {
  const canvas = document.querySelector('canvas');
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => canvas });
  const input = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'input')?.[1];
  const player = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'player')?.[1];
  if (!input || !player) return { locked: false, dx: 0, yaw: player?.lookYaw ?? 0 };
  for (let i = 0; i < 8; i++) {
    const event = new MouseEvent('mousemove', { bubbles: true });
    Object.defineProperty(event, 'movementX', { value: 40 });
    Object.defineProperty(event, 'movementY', { value: 0 });
    document.dispatchEvent(event);
  }
  // Consume synchronously so the render loop cannot race this headless pointer-lock simulation.
  const delta = input.consumeLook();
  player.rig.applyInput(delta.dx, delta.dy, 0);
  return { locked: document.pointerLockElement === canvas, dx: delta.dx, yaw: player.lookYaw };
});
const yaw1 = lookResult.yaw;
check('mouse look (mousemove movementX with pointer lock state) changes camera yaw', lookResult.locked && lookResult.dx > 0.01 && Math.abs(yaw1 - yaw0) > 0.01, `lock=${lookResult.locked} dx=${lookResult.dx.toFixed(3)} yaw ${yaw0.toFixed(3)} -> ${yaw1.toFixed(3)}`);

// inventory + crafting through the real UI hotkeys and systems
await page.keyboard.press('KeyI'); await wait(600);
const invOpen = await page.evaluate(() => {
  const panel = document.querySelector('.ew-frontier-overlay');
  return !!panel && getComputedStyle(panel).display !== 'none' && /Inventory/i.test(panel.innerText);
});
check('I opens the inventory panel', invOpen);
await page.keyboard.press('KeyI'); await wait(500);
check('I again closes the inventory and play continues', (await page.svc('flow', (s) => s.state)) === 'exploration', await page.svc('flow', (s) => s.state));
const rope = await gp((s) => { s.inventory.add('plant_fiber', 6); return s.crafting.enqueue('rope'); });
check('crafting rope from fibre is accepted', rope.ok === true, JSON.stringify(rope));
await wait(500);
// vitals: damage -> death -> respawn
const h0 = await gp((s) => s.vitals.state.health);
await gp((s) => s.vitals.damage(20, 'test hit')); const h1 = await gp((s) => s.vitals.state.health);
check('damage lowers health', Math.abs(h1 - (h0 - 20)) < 0.5, `${h0} -> ${h1}`);
await gp((s) => s.vitals.damage(9999, 'test death')); await wait(1200);
check('lethal damage kills the player (flow leaves exploration)', (await gp((s) => s.vitals.state.dead)) === true && (await page.svc('flow', (s) => s.state)) === 'playerDead', await page.svc('flow', (s) => s.state));
await page.svc('flow', (s) => s.respawn()); await wait(1200);
check('respawn restores a living player in exploration', (await gp((s) => s.vitals.state.dead)) === false && (await page.svc('flow', (s) => s.state)) === 'exploration', await page.svc('flow', (s) => s.state));

// save -> reload -> resume
await gp((s) => { s.inventory.add('stone', 7); });
const posSaved = await page.svc('player', (s) => [s.position.x, s.position.z]);
const saved = await page.svc('save', (s) => s.save(undefined, 'manual')); check('manual save succeeds', saved === true);
await page.reload(); await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60000 });
await wait(2000);
await clickContains(page, 'SURVIVAL MODE'); await wait(500);
const resumeDisabled = await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /RESUME OPERATION/.test(b.textContent))?.disabled);
check('after reload the Survival menu offers Resume (save found)', resumeDisabled === false, String(resumeDisabled));
await clickContains(page, 'RESUME OPERATION');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
await skipIntro(page); await dismissStory(page); await wait(800);
check('resumed inventory has the saved 7 stone', (await gp((s) => s.inventory.count('stone'))) >= 7);
const posBack = await page.svc('player', (s) => [s.position.x, s.position.z]);
check('resumed position matches the saved position', Math.hypot(posBack[0] - posSaved[0], posBack[1] - posSaved[1]) < 3, `${posSaved.map((n) => n.toFixed(1))} -> ${posBack.map((n) => n.toFixed(1))}`);
// return to menu and restart
await page.svc('flow', (s) => s.returnToMainMenu()); await wait(2500);
check('return to the Survival menu works (no blank state)', (await page.svc('flow', (s) => s.state)) === 'mainMenu', await page.svc('flow', (s) => s.state));
await clickContains(page, 'DEPLOY'); await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 }).catch(() => {});
check('game restarts from the menu', (await phase()) === 'playing');
check('no uncaught page errors / failed requests during the session', problems.length === 0, problems.slice(0, 4).join(' || '));
await env.close();
