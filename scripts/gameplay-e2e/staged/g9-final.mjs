// Final stages of the real-flow revival test: revive the discovered sleeper with the fluid we crafted, then prove a living NPC.
import { wait, check, results } from '../../coop-e2e/lib.mjs';
import { clickCard, reopenPanel, panelCards } from '../flow.mjs';

const villagerInfo = (page, id) => page.mod('character', (m, g, a) => {
  const v = m.civ.civ.villagers.list().find((x) => x.id === a); if (!v) return null;
  const cv = g.modules.registered.find((x) => x.id === 'creature-visuals');
  const entry = cv && cv.villagers.get(a); const grp = entry && entry.group;
  let inScene = false; for (let p = grp; p; p = p.parent) if (p === g.scene) inScene = true;
  let meshes = 0; if (grp) grp.traverse((o) => { if (o.isMesh) meshes++; });
  return { id: v.id, name: v.name, job: v.job ?? null, pos: { x: v.position.x, z: v.position.z }, hasBody: !!grp, inScene, bodyVisible: !!(grp && grp.visible), meshes, bodyPos: grp ? { x: grp.position.x, z: grp.position.z } : null, total: m.civ.civ.villagers.list().length };
}, id);
// The counter is the first line of the map caption.
const hudVillagers = (page) => page.evaluate(() => { for (const e of document.querySelectorAll("div,span")) { const m = e.children.length === 0 && (e.textContent ?? "").match(/^\s*Villagers:\s*(\d+)/); if (m) return m[1]; } return null; });

export async function run(c) {
  const { mode, page, ctx, state, log, gp, inv, tp, closeAnyPanel, clickThroughCutscene, errors, STATE, saveState } = c;
  const sid = state.statue.id;
  if (mode === 'revive') {
    check('fluid from the real crafting flow is in the pack', (await inv('revival_fluid')) >= 1);
    const before = await page.mod('character', (m) => m.civ.civ.villagers.list().length);
    state.popBefore = before; state.hudBefore = await hudVillagers(page);
    const statue = await page.svc('RevivalSystem', (s, g, a) => { const x = s.allStatues().find((q) => q.id === a); return { x: x.position.x, y: x.position.y, z: x.position.z, discovered: x.discovered, revived: x.revived }; }, sid);
    check('the sleeper was discovered earlier by walking and is not yet revived', statue.discovered === true && statue.revived === false);
    await tp(statue.x + 2.2, statue.z, statue.y + 2); await wait(1500);
    const req = await page.svc('RevivalSystem', (s, g, a) => { const r = s.checkRevival(a); return { eligible: r.eligible ?? r.ok ?? null, reqs: (r.requirements ?? []).map((q) => `${q.label}:${q.met}`) }; }, sid);
    log('requirements:', JSON.stringify(req));
    // real interaction: E on the statue opens the sleepers panel, then the Revive button of that sleeper's card
    let opened = false; let prompt = '';
    for (let i = 0; i < 6 && !opened; i++) {
      prompt = (await page.evaluate(() => document.querySelector('.ew-prompt')?.textContent ?? '')) || '';
      await page.keyboard.press('KeyE'); await wait(800);
      opened = (await panelCards(page)).length > 0;
    }
    log('statue prompt was:', JSON.stringify(prompt), '| panel opened:', opened);
    const cards = await panelCards(page);
    const mine = cards.find((x) => x.buttons.some((b) => /revive/i.test(b.label)) && !x.buttons.every((b) => b.disabled)) ?? cards.find((x) => x.buttons.some((b) => /revive/i.test(b.label)));
    log('sleeper card:', JSON.stringify(mine ?? cards.slice(0, 2)).slice(0, 300));
    const name = await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((q) => q.id === a).characterId, sid);
    let clicked = { ok: false, why: 'no card' };
    for (const x of cards) { if (x.buttons.some((b) => /revive/i.test(b.label) && !b.disabled)) { clicked = await clickCard(page, x.title, 'Revive'); if (clicked.ok) break; } }
    check('the Revive button on the sleepers panel starts the ceremony (real click)', clicked.ok, JSON.stringify(clicked));
    await closeAnyPanel();
    // the ceremony needs the player to stay near; clicking through its cutscene like a player would
    for (let i = 0; i < 70; i++) {
      await wait(1000); await clickThroughCutscene();
      if (await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((q) => q.id === a).revived, sid)) break;
    }
    const revived = await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((q) => q.id === a).revived, sid);
    check('the registry marks the sleeper revived', revived === true);
    check('the revival fluid was consumed', (await inv('revival_fluid')) === 0);
    await wait(3000);
    const after = await page.mod('character', (m) => m.civ.civ.villagers.list().length);
    check('the settlement population grew by one (villager list)', after === before + 1, `${before} -> ${after}`);
    const hudAfter = await hudVillagers(page);
    check('the HUD "Villagers:" counter agrees', hudAfter !== null && Number(hudAfter) === Number(state.hudBefore ?? 0) + 1, `${state.hudBefore} -> ${hudAfter}`);
    const v = await page.mod('character', (m, g, a) => { const l = m.civ.civ.villagers.list(); return l[l.length - 1].id; }); state.villagerId = v;
    log('NPC id', v, JSON.stringify(await villagerInfo(page, v)));
    // schedule: sample position over time
    const samples = [];
    for (let i = 0; i < 6; i++) { samples.push(await villagerInfo(page, v)); await wait(9000); }
    const moved = Math.max(...samples.map((q) => Math.hypot(q.pos.x - samples[0].pos.x, q.pos.z - samples[0].pos.z)));
    const info = samples[samples.length - 1];
    check('a living NPC has a body in the scene (entity, not a counter)', info.hasBody && info.inScene && info.bodyVisible, JSON.stringify({ hasBody: info.hasBody, inScene: info.inScene, visible: info.bodyVisible }));
    check('the body is at the NPC position', info.bodyPos && Math.hypot(info.bodyPos.x - info.pos.x, info.bodyPos.z - info.pos.z) < 6, JSON.stringify({ pos: info.pos, body: info.bodyPos }));
    check('the NPC has a job', !!info.job, JSON.stringify(info.job));
    check('the NPC moves over time (schedule/wander)', moved > 0.5, `max displacement ${moved.toFixed(1)} m over ${samples.length} samples ~${samples.length * 9}s`);
    state.after = { name: info.name, job: info.job, pos: info.pos, total: info.total }; saveState(STATE, state);
    let ok = false; for (let i = 0; i < 4 && !ok; i++) { ok = await page.svc('save', (s) => s.save(undefined, 'manual')); if (!ok) await wait(1500); }
    check('manual save succeeds', ok === true);
  } else {
    const v = state.villagerId; const info = await villagerInfo(page, v);
    check('after reload the revived NPC still exists with the same id', !!info, JSON.stringify(info));
    check('...with a body in the scene (visible, many meshes)', !!info && info.hasBody && info.inScene && info.bodyVisible && info.meshes > 20, JSON.stringify({ meshes: info?.meshes }));
    check('...at its NPC position', !!info && !!info.bodyPos && Math.hypot(info.bodyPos.x - info.pos.x, info.bodyPos.z - info.pos.z) < 6, JSON.stringify({ pos: info?.pos, body: info?.bodyPos }));
    check('...with the same name and a job', !!info && info.name === state.after.name && !!info.job, `${state.after.name}/${JSON.stringify(state.after.job)} -> ${info?.name}/${JSON.stringify(info?.job)}`);
    check('...and the population still includes them', !!info && info.total === state.after.total, `${state.after.total} -> ${info?.total}`);
    const hud = await hudVillagers(page);
    check('the HUD villagers counter shows the population (or the HUD is hidden at this tiny viewport)', hud === null || Number(hud) === info?.total, `hud=${hud}`);
    const samples = []; for (let i = 0; i < 5; i++) { samples.push(await villagerInfo(page, v)); await wait(8000); }
    const moved = Math.max(...samples.map((q) => Math.hypot(q.pos.x - samples[0].pos.x, q.pos.z - samples[0].pos.z)));
    check('after reload the NPC keeps moving on its schedule', moved > 0.5, `max displacement ${moved.toFixed(1)} m`);
    const bodyMoved = Math.hypot(samples[4].bodyPos.x - samples[0].bodyPos.x, samples[4].bodyPos.z - samples[0].bodyPos.z);
    check('...and the body follows the NPC', bodyMoved > 0.5, `body moved ${bodyMoved.toFixed(1)} m`);
    check('the sleeper stays revived', await page.svc('RevivalSystem', (s, g, a) => s.allStatues().find((q) => q.id === a).revived, state.statue.id));
  }
  check('no uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
  process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
}
