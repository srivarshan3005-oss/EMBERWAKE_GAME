// Science and building: research from the Research panel unlocks blueprints in the world; place, construct, repair and
// upgrade through real clicks and E presses; settlement level and civilization report follow the real state.
// REAL INPUT: research (panel clicks), place (panel clicks), build (E), repair (E), upgrade (panel click).
// SHORTCUTS: knowledge and materials are granted, research runs x20, teleports to sites, and damage is applied through
// the API because no player input damages a building (storms and raids do). The tier and level are read from game state.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
import { reopenPanel, closePanel, clickCard, panelCards } from './flow.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Science', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 600, height: 340 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
const press = async (key) => { await dismissStory(page); await page.keyboard.press(key); };
const open = async (key) => { await dismissStory(page); await reopenPanel(page, key); };
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);

// shortcuts: knowledge, and research speed locked at x20 (the game rewrites the plain property after every research)
await gp((s) => { s.science.grantKnowledge(200); Object.defineProperty(s.science, 'researchSpeedMultiplier', { configurable: true, get: () => 20, set: () => {} }); });
const stock = () => gp((s) => { for (const [id, n] of [['wood', 30], ['stone', 20], ['plant_fiber', 30], ['rope', 8]]) { const need = n - s.inventory.count(id); if (need > 0) s.inventory.add(id, need); } }); // shortcut
await stock();

const listed = async (name) => { await open('KeyB'); const c = (await panelCards(page)).some((x) => x.title === name); await closePanel(page); return c; };
check('Storage Chest is not offered before its research', !(await listed('Storage Chest')));
check('Thatch Hut is not offered before its research', !(await listed('Thatch Hut')));

async function research(id) {
  const name = await gp((s, g, a) => s.science.getTech(a).name, id);
  await open('KeyT'); const r = await clickCard(page, name, 'Start research'); await closePanel(page);
  for (let i = 0; i < 90 && !(await gp((s, g, a) => s.science.isResearched(a), id)); i++) await wait(1000);
  check(`researched "${name}" from the Research panel`, r.ok && (await gp((s, g, a) => s.science.isResearched(a), id)), r.why);
}
for (const id of ['fire_control', 'foraging_lore', 'communal_hearth']) await research(id);
check('Communal Hearth now offers the Storage Chest', await listed('Storage Chest'));
await research('shelter_building');
check('Shelter Building now offers the Thatch Hut', await listed('Thatch Hut'));

const of = (id) => gp((s, g, a) => s.construction.getAll().filter((x) => x.blueprintId === a).map((x) => ({ id: x.id, hp: x.hp, complete: !!x.complete, x: x.position.x, y: x.position.y, z: x.position.z })), id);
const home = await page.svc('player', (s) => ({ x: s.position.x, y: s.position.y, z: s.position.z }));
const prompt = () => page.evaluate(() => { const e = document.querySelector('.ew-prompt:not(.ew-hint)'); return e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).opacity !== '0' && e.getClientRects().length ? e.textContent : ''; }); // only what the player can see
/** Stand beside a structure where the on-screen prompt names it. */
async function approach(site, name) {
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2; const r = k % 2 ? 2.2 : 1.5;
    // Face the building, as a player would: a node behind you no longer competes for E.
    await page.svc('player', (s, g, p) => { s.teleportTo(p.x, p.z, p.y); s.rig.yaw = p.yaw; }, { x: site.x + Math.cos(a) * r, z: site.z + Math.sin(a) * r, y: site.y + 2, yaw: Math.atan2(Math.cos(a), Math.sin(a)) });
    await wait(600); if ((await prompt()).includes(name)) return true;
  }
  return false;
}
let slot = 0;
async function placeAndBuild(id, name, fits) {
  await stock();
  let site; let why = '';
  for (let k = 0; k < 8 && !site; k++, slot++) {
    // The site is 8 m ahead; a building that will be upgraded needs ground the bigger one also fits on.
    if (fits && (await gp((s, g, p) => s.construction.validatePlacement(p.fits, p.x - Math.sin(p.yaw) * 8, p.z - Math.cos(p.yaw) * 8, p.yaw), { fits, x: home.x, z: home.z, yaw: slot * (Math.PI / 4) }))) continue;
    await page.svc('player', (s, g, p) => { s.teleportTo(p.home.x, p.home.z, p.home.y + 2); s.rig.yaw = p.yaw; }, { home, yaw: slot * (Math.PI / 4) }); await wait(900);
    await open('KeyB'); const r = await clickCard(page, name, 'Place site'); why = r.why ?? ''; await closePanel(page);
    for (let t = 0; t < 12 && !site; t++) { await wait(500); site = (await of(id)).find((x) => !x.complete); }
  }
  check(`placed a ${name} site from the Structures panel`, !!site, why);
  if (!site) return null;
  await approach(site, name);
  for (let i = 0; i < 60 && !(await of(id)).find((x) => x.id === site.id)?.complete; i++) { await press('KeyE'); await wait(300); }
  const done = (await of(id)).find((x) => x.id === site.id);
  check(`built the ${name} with E`, done?.complete === true, done?.complete ? '' : `prompt: ${await prompt()}`);
  return done;
}
const level = () => gp((s) => s.settlement.getLevelName());
const report = () => page.svc('RevivalSystem', (s) => { const r = s.getReport(); return { tier: r.tier, tierName: r.tierName, housing: r.metrics.housing, index: r.index }; });
const levelBefore = await level(); const before = await report();
await placeAndBuild('campfire', 'Campfire');
check('a campfire raises the settlement level from real state', levelBefore === 'Wilderness' && (await level()) === 'Camp', `${levelBefore} -> ${await level()}`);
const lean = await placeAndBuild('lean_to', 'Lean-to Shelter', 'thatch_hut');
let after = await report();
for (let i = 0; i < 40 && !(after.housing > before.housing); i++) { await wait(1000); after = await report(); }
check('exactly one campfire and one lean-to exist', (await of('campfire')).length === 1 && (await of('lean_to')).length === 1);
check('building a shelter raises the civilization housing metric', after.housing > before.housing, JSON.stringify({ before, after }));

if (lean) {
  await gp((s, g, id) => s.construction.damage(id, 30), lean.id); // shortcut: storms and raids do this in play
  const hurt = (await of('lean_to'))[0].hp;
  await stock(); await approach(lean, 'Lean-to');
  check('a damaged shelter offers Repair', /Repair/.test(await prompt()), await prompt());
  const wood = await gp((s) => s.inventory.count('wood'));
  await press('KeyE'); await wait(900);
  const mended = (await of('lean_to'))[0].hp;
  check('E repairs it and consumes materials', mended > hurt && (await gp((s) => s.inventory.count('wood'))) < wood, `${hurt} -> ${mended}`);
  await approach(lean, 'Lean-to');
  check('E on a sound shelter still rests', /Rest/.test(await prompt()), await prompt());
  await open('KeyB'); const up = await clickCard(page, 'Upgrade Lean-to Shelter', 'Upgrade'); await closePanel(page); await wait(600);
  const huts = await of('thatch_hut');
  check('the Structures panel upgrades the lean-to into a thatch hut', up.ok && huts.length === 1 && huts[0].id === lean.id && (await of('lean_to')).length === 0, JSON.stringify({ up, huts, leans: await of('lean_to'), focus: await page.svc('interaction', (s) => s.getFocused()?.prompt ?? null), refusal: await gp((s, g, id) => { const x = s.construction.getAll().find((o) => o.id === id); const to = x && s.construction.getUpgradeTarget(id); return to ? s.construction.validatePlacement(to.id, x.position.x, x.position.z, x.rotationY, id) : 'no-target'; }, lean.id), toasts: await page.evaluate(() => [...document.querySelectorAll('.ew-toast')].map((e) => e.textContent)) }));
}
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
