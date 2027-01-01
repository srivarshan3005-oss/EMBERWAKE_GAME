import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
// Civilization tier and siege damage: two real revivals raise the tier past "Stranded"; a siege started from the game's own
// panel damages a building, and E repairs it.
// REAL INPUT: place (panel click), build (E), examine (E), Revive (button click), siege start (map panel click), repair (E).
// SHORTCUTS: the revival research chain is marked complete (the research UI is covered by g9), materials and revival
// fluid are granted, teleports between sites, the civilization day is advanced (sieges unlock after 20 minutes) and the
// assault is reset before the repair. The tier, villagers and damage come from the running game.
import { reopenPanel, closePanel, clickCard, panelCards } from './flow.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Tier', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 720, height: 405 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
const press = async (key) => { await dismissStory(page); await page.keyboard.press(key); };
const open = async (key) => { await dismissStory(page); await reopenPanel(page, key); };
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);

await gp((s) => { for (const id of ['fire_control', 'foraging_lore', 'communal_hearth', 'record_keeping', 'petrification_studies', 'revival_fluid']) s.science.completed.add(id); }); // shortcut
const stock = () => gp((s) => { for (const [id, n] of [['wood', 30], ['stone', 20], ['clay', 10], ['revival_fluid', 8], ['plant_fiber', 20]]) { const need = n - s.inventory.count(id); if (need > 0) s.inventory.add(id, need); } }); // shortcut
await stock();
const of = (id) => gp((s, g, a) => s.construction.getAll().filter((x) => x.blueprintId === a).map((x) => ({ id: x.id, hp: x.hp, complete: !!x.complete, x: x.position.x, y: x.position.y, z: x.position.z })), id);
const home = await page.svc('player', (s) => ({ x: s.position.x, y: s.position.y, z: s.position.z }));
const prompt = () => page.evaluate(() => { const e = document.querySelector('.ew-prompt:not(.ew-hint)'); return e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).opacity !== '0' && e.getClientRects().length ? e.textContent : ''; }); // only what the player can see
/** Stand beside a structure where the on-screen prompt names it. */
async function approach(site, name, face = false) {
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2; const r = k % 2 ? 2.2 : 1.5;
    await page.svc('player', (s, g, p) => { s.teleportTo(p.x, p.z, p.y); if (p.yaw !== null) s.rig.yaw = p.yaw; }, { x: site.x + Math.cos(a) * r, z: site.z + Math.sin(a) * r, y: site.y + 2, yaw: face ? Math.atan2(Math.cos(a), Math.sin(a)) : null }); // buildings only: face it, so a node behind you does not take E
    await wait(900); if ((await prompt()).includes(name)) return true;
  }
  return false;
}
let slot = 0;
async function placeAndBuild(id, name) {
  await stock();
  let site; let why = '';
  for (let k = 0; k < 8 && !site; k++, slot++) {
    await page.svc('player', (s, g, p) => { s.teleportTo(p.home.x, p.home.z, p.home.y + 2); s.rig.yaw = p.yaw; }, { home, yaw: slot * (Math.PI / 4) }); await wait(900);
    await open('KeyB'); const r = await clickCard(page, name, 'Place site'); why = r.why ?? ''; await closePanel(page);
    for (let t = 0; t < 12 && !site; t++) { await wait(500); site = (await of(id)).find((x) => !x.complete); }
  }
  check(`placed a ${name} site from the Structures panel`, !!site, why);
  if (!site) return null;
  await approach(site, name);
  for (let i = 0; i < 60 && !(await of(id)).find((x) => x.id === site.id)?.complete; i++) { await press('KeyE'); await wait(450); }
  const done = (await of(id)).find((x) => x.id === site.id);
  check(`built the ${name} with E`, done?.complete === true, done?.complete ? '' : JSON.stringify(await page.evaluate((b) => { const g = window.__emberwake; const sv = (n) => [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; const f = sv('interaction').getFocused(); return { focus: f && [f.id, f.prompt, f.priority], locked: sv('player').controlsLocked, sleeperToSiteM: +Math.min(...sv('RevivalSystem').allStatues().map((s) => Math.hypot(s.position.x - b.x, s.position.z - b.z))).toFixed(1) }; }, site)));
  return done;
}
const report = () => page.svc('RevivalSystem', (s) => { const r = s.getReport(); return { tier: r.tier, tierName: r.tierName, population: r.metrics.population, housing: r.metrics.housing, index: r.index, revived: r.revived }; });
const start = await report();
check('the journey starts Stranded', start.tier === 0, JSON.stringify(start));
// Record what hurts the player, so a death during the run can be explained.
await page.evaluate(() => { const g = window.__emberwake; const ev = [...g.services.services.entries()].find(([k]) => k.name === 'events')?.[1] ?? g.events; window.__hurt = { attacks: {}, died: [] }; const sv = (n) => [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; const fromCamp = () => { const p = sv('player').position, c = sv('world').spawnPoint; return Math.round(Math.hypot(p.x - c.x, p.z - c.z)); }; ev.on('wildlife:playerAttack', (a) => { const k = a.species ?? '?'; window.__hurt.attacks[k] = (window.__hurt.attacks[k] ?? 0) + 1; window.__hurt.at = window.__hurt.at ?? []; window.__hurt.at.push(fromCamp()); }); ev.on('player:died', (d) => window.__hurt.died.push(`${d.cause} ${fromCamp()}m`)); });
await placeAndBuild('revival_basin', 'Revival Basin');
await placeAndBuild('lean_to', 'Lean-to Shelter');
const sleepers = await page.svc('RevivalSystem', (s) => s.allStatues().map((x) => ({ id: x.id, x: x.position.x, y: x.position.y, z: x.position.z, d: Math.hypot(x.position.x, x.position.z) })).sort((a, b) => a.d - b.d).slice(0, 2));
for (const [n, z] of sleepers.entries()) {
  await stock();
  const near = await approach(z, 'Examine the petrified human');
  await press('KeyE'); await wait(1200);
  const button = page.locator('button:visible', { hasText: /^Revive$/ }).and(page.locator(':enabled')).first();
  const ready = (await button.count()) > 0;
  if (ready) await button.click();
  check(`revival ${n + 1}: E examines the sleeper and the Revive button starts it`, near && ready, ready ? '' : JSON.stringify(await page.evaluate((z) => { const g = window.__emberwake; const sv = (n) => [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; const f = sv('interaction').getFocused(); const p = sv('player').position; const v = sv('RevivalSystem').getStatue(z.id); const panel = g.modules.registered.find((m) => m.id === 'revival').panel; return { opened: panel.opened, scene: panel.cutOpen, buttons: [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => b.textContent.slice(0, 18) + (b.disabled ? '(off)' : '')).slice(0, 14), focus: f && [f.id, f.prompt, f.priority], sleeperM: +Math.hypot(v.position.x - p.x, v.position.z - p.z).toFixed(1), dy: +(v.position.y - p.y).toFixed(1), locked: sv('player').controlsLocked, fluid: sv('GameplayApi').inventory.count('revival_fluid'), eligible: sv('RevivalSystem').checkRevival?.(z.id)?.eligible }; }, z)));
  if (!ready) { console.log('HURT', JSON.stringify(await page.evaluate(() => window.__hurt))); break; }
  let done = false;
  for (let i = 0; i < 60 && !done; i++) { await wait(1000); await dismissStory(page); done = await page.svc('RevivalSystem', (s, g, id) => s.getStatue(id).revived, z.id); }
  check(`revival ${n + 1}: the sleeper wakes as a villager`, done);
}
let now = await report();
for (let i = 0; i < 30 && now.tier < 1; i++) { await wait(1000); now = await report(); }
check('two revived villagers and real housing raise the civilization tier past Stranded', now.tier >= 1 && now.revived >= 2 && now.housing > 0, JSON.stringify(now));

const buildings = () => gp((s) => s.construction.getAll().map((x) => ({ id: x.id, blueprint: x.blueprintId, hp: x.hp, x: x.position.x, y: x.position.y, z: x.position.z })));
const intact = await buildings();
await open('KeyM'); const locked = (await panelCards(page)).find((c) => c.title === 'Siege status'); await closePanel(page);
check('on the first day the siege button says when it unlocks', JSON.stringify(locked ?? '').includes('first full day'), JSON.stringify(locked));
// SHORTCUT: sieges unlock after the first full civilization day (20 minutes of play); advance one day instead of waiting.
await page.svc('CivilizationWorld', (w) => w.advanceDay());
await open('KeyM'); const siege = await clickCard(page, 'Siege status', 'Start three-wave siege'); await closePanel(page);
check('a siege starts from the game panel', siege.ok, siege.why);
let hit;
for (let i = 0; i < 100 && !hit; i++) { await wait(1000); hit = (await buildings()).find((b) => b.hp < intact.find((o) => o.id === b.id).hp); }
check('the siege damages a building', !!hit, hit ? `${hit.blueprint} now ${hit.hp} hp` : 'no damage within 100 s');
await page.svc('phase7-siege', (s) => s.system.reset?.()); // end the assault so the repair can be checked on its own
if (hit) {
  await stock();
  await gp((s) => { for (const [id, n] of [['plant_fiber', 20], ['wood', 30], ['stone', 20], ['clay', 10]]) s.inventory.add(id, n); }); // shortcut
  const name = await gp((s, g, id) => s.construction.getBlueprint(id).name, hit.blueprint);
  await approach(hit, name, true);
  const before = (await buildings()).find((b) => b.id === hit.id).hp;
  await press('KeyE'); await wait(1000);
  const after = (await buildings()).find((b) => b.id === hit.id).hp;
  check('E repairs the siege damage', after > before, `${before} -> ${after}`);
}
console.log('HURT', JSON.stringify(await page.evaluate(() => window.__hurt)));
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
