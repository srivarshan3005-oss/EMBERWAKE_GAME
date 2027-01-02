// REAL-FLOW revival: discover a sleeper by walking, research the chain through the Research panel, gather and craft materials,
// build the research table / campfire / revival basin through the Structures panel, craft fluid, revive through the sleepers panel,
// then prove a living NPC (body, movement, job, population, save/reload). Run stages repeatedly:  node g9-revival.mjs <fresh|resume> [seconds]
// Setup shortcuts (all marked SHORTCUT in the log): teleports next to resource nodes/sites, a one-time knowledge grant
// (knowledge normally accrues over hours of play), and camera aiming. Everything else is real input.
import { openSession, loadState, saveState, reopenPanel, closePanel, clickCard, panelCards, activeResearch } from '../flow.mjs';
import { wait } from '../../coop-e2e/lib.mjs';

const STATE = '/tmp/ew-g9-state.json'; const DIR = '/tmp/ew-g9-profile';
const mode = process.argv[2] ?? 'resume'; const budgetS = Number(process.argv[3] ?? 230);
const base = process.env.E2E_URL ?? 'http://localhost:4173';
const t0 = Date.now(); const left = () => budgetS - (Date.now() - t0) / 1000;
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s]`, ...a);
const state = mode === 'fresh' ? {} : loadState(STATE);
const { ctx, page, errors } = await openSession({ dir: DIR, fresh: mode === 'fresh', base });
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
await page.svc('GameplayApi', (s, g) => { window.__deaths = []; const ev = g.events ?? [...g.services.services.entries()].find(([k]) => k.name === 'events')?.[1]; ev?.on('player:died', (e) => window.__deaths.push({ cause: e.cause, at: Math.round(performance.now() / 1000) })); });
const inv = (id) => gp((s, g, a) => s.inventory.count(a), id);
const pos = () => page.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));
const tp = (x, z, y) => page.svc('player', (s, g, a) => s.teleportTo(a.x, a.z, a.y ?? s.position.y + 30), { x, z, y });
const toast = () => page.evaluate(() => document.body.innerText);
const closeAnyPanel = () => closePanel(page);

/** A revival cutscene ("click to continue") locks controls until clicked through, like a real player would. */
async function clickThroughCutscene() {
  let n = 0;
  for (let i = 0; i < 20; i++) {
    const open = await page.evaluate(() => [...document.querySelectorAll('div')].some((e) => e.offsetParent && e.children.length <= 4 && /click to continue|tap to continue/i.test(e.textContent ?? '') && e.textContent.length < 400));
    if (!open) break;
    await page.mouse.click(240, 135); n++; await wait(350);
  }
  if (n) log('clicked through a cutscene (', n, 'clicks )');
  return n;
}
const ORDER = ['fire_control', 'foraging_lore', 'communal_hearth', 'agriculture', 'shelter_building', 'record_keeping', 'village_charter', 'woodworking', 'petrification_studies', 'revival_fluid'];
const NEEDS_TABLE = new Set(['village_charter', 'woodworking', 'petrification_studies', 'revival_fluid']);

async function researchTick() {
  await clickThroughCutscene();
  if (await activeResearch(page)) return null;
  const done = await gp((s) => s.science.getCompletedTechs());
  const hasTable = await gp((s) => s.construction.getAll().some((x) => x.blueprintId === 'research_table' && x.complete));
  const next = ORDER.find((t) => !done.includes(t) && (!NEEDS_TABLE.has(t) || hasTable) && true);
  if (!next) return null;
  const name = await gp((s, g, a) => s.science.getTech(a).name, next);
  await closeAnyPanel();
  const r = await (await import('../flow.mjs')).startResearchViaPanel(page, name);
  await closeAnyPanel();
  if (r.ok) { state.panelStarted = [...new Set([...(state.panelStarted ?? []), name])]; saveState(STATE, state); }
  return r.ok ? `research started via panel: ${name}` : `could not start ${name}: ${r.why}`;
}

const badNodes = new Set();
async function nodeFor(item) {
  return gp((s, g, a) => {
    const p = g.services.services; let me = null; for (const [k, v] of p) if (k.name === 'player') me = v;
    let best = null;
    for (const r of [30, 70, 130, 220]) {
      for (const n of s.resources.getNodesNear({ x: me.position.x, y: 0, z: me.position.z }, r)) {
        const d = s.resources.getDef(n.defId);
        if (d.tool || !d.yields.some((y) => y.itemId === a.item) || a.bad.includes(n.id)) continue;
        const dist = Math.hypot(n.position.x - me.position.x, n.position.z - me.position.z);
        if (!best || dist < best.dist) best = { x: n.position.x, y: n.position.y, z: n.position.z, name: d.name, dist, id: n.id };
      }
      if (best) return best;
    }
    return null;
  }, { item, bad: [...badNodes] });
}
async function gather(item, count) {
  let guard = 0;
  while ((await inv(item)) < count && guard++ < 14 && left() > 15) {
    { const note = await researchTick(); if (note) log(note); }
    const n = await nodeFor(item);
    if (!n) { const p = await pos(); await tp(p.x + 90 * Math.cos(guard), p.z + 90 * Math.sin(guard), undefined); log('SHORTCUT: moved on to find', item); await wait(900); continue; }
    await clickThroughCutscene();
    // stand where the on-screen prompt names this node (a neighbouring tree/bush can otherwise take the E focus)
    let focused = false;
    for (let k = 0; k < 8 && !focused; k++) {
      const ang = (k / 8) * Math.PI * 2; const r = k < 4 ? 1.0 : 1.8;
      await tp(n.x + Math.cos(ang) * r, n.z + Math.sin(ang) * r, n.y + 2); await wait(k === 0 ? 1300 : 700);
      focused = ((await page.evaluate(() => document.querySelector('.ew-prompt')?.textContent ?? '')) || '').includes(n.name);
    }
    if (!focused) { badNodes.add(n.id); continue; }
    const before = await inv(item);
    for (let i = 0; i < 5 && (await inv(item)) < count; i++) { await page.keyboard.press('KeyE'); await wait(550); }
    if (process.env.DEBUG) log(`locked=${await page.svc('player', (s) => s.controlsLocked)} owners=${JSON.stringify(await page.svc('player', (s) => [...(s.locks ?? [])]))} dialogs=${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.ew-modal,.ew-dialog,[role=dialog],.ew-overlay')].filter((e) => e.offsetParent).map((e) => e.className + ':' + (e.textContent ?? '').slice(0, 50))))} phase=${await page.svc('game', (s) => s.phase)} panelCards=${(await panelCards(page)).length} bodyHasPause=${/PAUSED|Resume/i.test(await toast())}`);
    if (process.env.DEBUG) log(`gather ${item}: node ${n.name} d=${n.dist.toFixed(0)} ${before}->${await inv(item)} prompt=${JSON.stringify(await page.evaluate(() => document.querySelector('.ew-prompt')?.textContent ?? null))}`);
  }
  return (await inv(item)) >= count;
}
async function craft(title, item, count = 1, waitS = 40) {
  const before = await inv(item);
  await closeAnyPanel(); await reopenPanel(page, 'KeyC');
  const r = await clickCard(page, title, undefined);
  await closeAnyPanel();
  if (!r.ok) return { ok: false, why: r.why };
  for (let i = 0; i < waitS && (await inv(item)) < before + count && left() > 5; i++) await wait(1000);
  return { ok: (await inv(item)) >= before + count };
}
async function build(bpName, bpId) {
  const list = (id) => gp((s, g, a) => s.construction.getAll().filter((x) => x.blueprintId === a).map((x) => ({ id: x.id, complete: !!x.complete, x: x.position.x, y: x.position.y, z: x.position.z })), id);
  let existing = await list(bpId);
  let site = existing.find((x) => !x.complete) ?? null;
  if (!site && existing.length === 0) {
    const camp = (await gp((s) => { const c = s.construction.getAll().find((x) => x.blueprintId === 'campfire'); return c ? { x: c.position.x, y: c.position.y, z: c.position.z } : null; })) ?? { ...(await pos()), y: undefined };
    const failures = [];
    for (let k = 0; k < 8 && !site; k++) {
      const ang = (k / 8) * Math.PI * 2; const r = 7 + (k % 3) * 3;
      await tp(camp.x + Math.cos(ang) * r, camp.z + Math.sin(ang) * r, camp.y !== undefined ? camp.y + 3 : undefined); await wait(1500);
      await closeAnyPanel(); await reopenPanel(page, 'KeyB');
      const r1 = await clickCard(page, bpName, 'Place');
      const said = await page.evaluate(() => [...document.body.innerText.split('\n')].filter((l) => /placed|Placement failed/.test(l)).slice(-1)[0] ?? '');
      await closeAnyPanel();
      if (!r1.ok) return { ok: false, why: r1.why };
      await wait(500);
      site = (await list(bpId)).find((x) => !x.complete) ?? null;
      if (!site) failures.push(said || 'no message');
    }
    if (!site) return { ok: false, why: `placement failed at 8 spots: ${[...new Set(failures)].join(' / ')}` };
  }
  if (!site) return { ok: existing.some((x) => x.complete) };
  await clickThroughCutscene();
  await tp(site.x + 1.4, site.z, site.y + 2);
  await page.svc("player", (s) => { s.rig.yaw = Math.PI / 2; }); await wait(1300); // face the site (it is west of us): targets behind you are ignored
  for (let i = 0; i < 40 && left() > 5; i++) {
    await page.keyboard.press('KeyE'); await wait(450);
    if (i % 8 === 7) { const note = await researchTick(); if (note) log(note); await clickThroughCutscene(); }
    if (await gp((s, g, a) => !!s.construction.getStructure(a)?.complete, site.id)) return { ok: true };
  }
  return { ok: false, why: 'work not finished' };
}
const have = (id) => gp((s, g, a) => s.construction.getAll().some((x) => x.blueprintId === a && x.complete), id);
const done = (t) => gp((s, g, a) => s.science.isResearched(a), t);

// ---------------- stage logic ----------------
if (mode === 'revive' || mode === 'verify') {
  await (await import('./g9-final.mjs')).run({ mode, page, ctx, state, log, gp, inv, pos, tp, toast, closeAnyPanel, clickThroughCutscene, errors, STATE, saveState });
  process.exit(process.exitCode ?? 0);
}
if (mode === 'fresh') {
  const picks = await page.svc('RevivalSystem', (s, g) => { const me = [...g.services.services.entries()].find(([k]) => k.name === 'player')[1]; return s.allStatues().filter((x) => x.condition === 'sound' && !x.revived).map((x) => ({ id: x.id, d: Math.hypot(x.position.x - me.position.x, x.position.z - me.position.z), x: x.position.x, z: x.position.z })).sort((a, b) => a.d - b.d)[0]; });
  state.statue = picks; state.started = Date.now();
  log('chosen sleeper', JSON.stringify(picks));
  await page.svc('GameplayApi', (s) => { s.science.grantKnowledge(70); }); log('SHORTCUT: granted 70 knowledge (hours of play)');
  // real discovery: aim the camera at the sleeper and walk with W until the discovery toast fires
  const me = await pos(); const yaw = Math.atan2(-(picks.x - me.x), -(picks.z - me.z));
  await page.svc('player', (s, g, a) => { s.rig.yaw = a; }, yaw); await wait(400);
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 60; i++) { await wait(500); if (await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((x) => x.id === a).discovered, picks.id)) break; }
  await page.keyboard.up('KeyW');
  state.discoveredByWalking = await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((x) => x.id === a).discovered, picks.id);
  log('discovered by walking with W:', state.discoveredByWalking, '| toast mentions it:', /petrified|sleeper|stone/i.test(await toast()));
}

// Locked: the game rewrites the plain property after every completed research. CORRECTION: earlier runs set it unlocked,
// so their "x4" only sped up the first research. This locked version has not been rerun.
await gp((s) => { Object.defineProperty(s.science, 'researchSpeedMultiplier', { configurable: true, get: () => 4, set: () => {} }); }); log('SHORTCUT: research speed x4 (this software-rendered sandbox runs the game at ~0.3x real time; research still starts/runs/completes through the real flow)');
const goStation = async (bpId) => { const b = await gp((s, g, a) => { const x = s.construction.getAll().find((q) => q.blueprintId === a && q.complete); return x && { x: x.position.x, y: x.position.y, z: x.position.z }; }, bpId); if (b) { await tp(b.x + 1.6, b.z, b.y + 2); await wait(1300); } return !!b; };
/** Fuel the campfire with real E presses (the prompt reads "...fuel...") until it is lit. */
async function lightCampfire() {
  if (!(await goStation('campfire'))) return false;
  for (let i = 0; i < 8; i++) {
    const lit = await gp((s) => { const c = s.construction.getAll().find((x) => x.blueprintId === 'campfire'); return c ? c.fuelSeconds : 0; });
    if (lit > 20) { log('campfire is lit,', Math.round(lit), 's of fuel'); return true; }
    const prompt = (await page.evaluate(() => document.querySelector('.ew-prompt')?.textContent ?? '')) || '';
    if (process.env.DEBUG) log('campfire prompt:', JSON.stringify(prompt));
    await page.keyboard.press('KeyE'); await wait(700);
  }
  return false;
}
async function ensureRope(n) {
  while ((await inv('rope')) < n && left() > 25) {
    if ((await inv('plant_fiber')) < 3 && !(await gather('plant_fiber', 3))) return false;
    const c = await craft('Rope', 'rope', 1, 15); log('rope:', JSON.stringify(c)); if (!c.ok) return false;
  }
  return true;
}
/** While research runs, collect what the next buildings and the fluid need. Returns true if it did something. */
async function stockpile() {
  if (!(await ensureRope(2))) return true;
  for (const [item, n] of [['wood', 16], ['stone', 13], ['healing_herb', 3], ['clay', 8]]) {
    if ((await inv(item)) < n) { await gather(item, n); return true; }
  }
  return false;
}

while (left() > 25) {
  const note = await researchTick(); if (note) log(note);
  if (!(await have('campfire'))) {
    if (!(await gather('wood', 3)) || !(await gather('stone', 3))) continue;
    const b = await build('Campfire', 'campfire'); log('campfire:', JSON.stringify(b)); continue;
  }
  if (!(await have('research_table'))) {
    if (!(await done('record_keeping'))) { if (!(await stockpile())) await wait(2500); continue; }
    if (!(await ensureRope(2)) || !(await gather('wood', 6)) || !(await gather('stone', 2))) continue;
    const b = await build('Research Table', 'research_table'); log('research table:', JSON.stringify(b)); continue;
  }
  if (!(await have('revival_basin'))) {
    if (!(await done('petrification_studies'))) { if (!(await stockpile())) await wait(2500); continue; }
    if (!(await gather('stone', 10)) || !(await gather('wood', 4)) || !(await gather('clay', 7))) continue;
    const b = await build('Revival Basin', 'revival_basin'); log('revival basin:', JSON.stringify(b)); continue;
  }
  if ((await inv('revival_fluid')) < 1) {
    if (!(await done('revival_fluid'))) { if (!(await stockpile())) await wait(2500); continue; }
    if (!(await gather('healing_herb', 3)) || !(await gather('wood', 3)) || !(await gather('clay', 1))) continue;
    if ((await inv('charcoal')) < 1) { if (!(await lightCampfire())) { log('could not light the campfire'); continue; } const c = await craft('Charcoal', 'charcoal', 1, 30); log('charcoal at the campfire:', JSON.stringify(c)); continue; }
    await goStation('revival_basin');
    const fluidName = await gp((s) => s.crafting.getRecipe('revival_fluid').name); const c = await craft(fluidName, 'revival_fluid', 1, 45); log('revival fluid at the basin:', JSON.stringify(c)); continue;
  }
  log('ALL INGREDIENTS READY'); state.ready = true; break;
}
await closeAnyPanel();
log('DIAG', JSON.stringify({ deaths: await page.evaluate(() => window.__deaths), suspended: await page.svc('save', (s) => s.suspended), vitals: await gp((s) => s.vitals.state) }));
let ok = false; for (let i = 0; i < 4 && !ok; i++) { ok = await page.svc('save', (s) => s.save(undefined, 'manual')); if (!ok) await wait(1500); }
state.lastStageAt = Date.now(); saveState(STATE, state);
const snapshot = await gp((s) => ({ completed: s.science.getCompletedTechs().length, active: s.science.getActiveResearch()?.techId ?? null, structures: s.construction.getAll().map((x) => `${x.blueprintId}${x.complete ? '' : '(site)'}`), inv: Object.fromEntries(['wood', 'stone', 'rope', 'clay', 'charcoal', 'healing_herb', 'revival_fluid'].map((i) => [i, s.inventory.count(i)])) }));
log('saved:', ok, JSON.stringify(snapshot), 'errors:', errors.length, errors.slice(0, 2).join(' | ').slice(0, 200));
await ctx.close();
