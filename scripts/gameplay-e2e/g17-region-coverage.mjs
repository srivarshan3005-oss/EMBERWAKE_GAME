import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Hazard', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 480, height: 270 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await page.fill('[aria-label="World seed (optional)"]', '1337'); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(800);
const stand = (x, z, tx, tz) => page.svc('player', (s, g, a) => { s.teleportTo(a.x, a.z, [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'world')[1].getHeightAt(a.x, a.z) + 1); s.rig.yaw = Math.atan2(a.x - a.tx, a.z - a.tz); }, { x, z, tx, tz });
/** Hold W for up to `seconds`, releasing and pressing again after story scenes, until `done`. */
const walk = async (done, seconds) => {
  for (let i = 0; i < seconds; i++) { await dismissStory(page); await page.keyboard.down('KeyW'); await wait(1000); await page.keyboard.up('KeyW'); if (await done()) return true; }
  return false;
};
// Region coverage. REAL INPUT: W and Ctrl. SHORTCUTS: teleports, mission prerequisites marked complete, three days skipped, predator made hungry, health refilled.
const MODE = process.env.MODE ?? 'mission';
const hp = () => page.svc('GameplayApi', (s) => s.vitals.state.health);
if (MODE === 'mission') {
  for (const [region, id, need] of [['sunken_plains', 'exp_survey_plains', 1], ['endless_coast', 'exp_coastline', 2], ['ironback_highlands', 'exp_mountain_mines', 3], ['mistveil_wetlands', 'exp_wetlands', 3], ['forgotten_reach', 'main_reach', 0], ['silverflow_basin', null, 1]]) {
    const list = await page.svc('RevivalSystem', (s, g, a) => {
      if (a.id) { const pre = { exp_survey_plains: ['main_sleepers'], main_reach: ['main_sleepers', 'main_stone_skin', 'main_first_waking', 'main_hands', 'main_pattern'] }[a.id] ?? ['main_sleepers', 'main_stone_skin', 'main_first_waking', 'main_hands']; for (const p of pre) s.missions.set(p, { status: 'completed', day: 1 }); s.refreshMissions(); }
      return s.allStatues().filter((o) => o.region === a.region).map((o) => ({ x: o.position.x, z: o.position.z, id: o.characterId }));
    }, { region, id });
    if (id === 'main_reach') await page.svc('RevivalSystem', (s) => { let n = 0; for (const o of s.allStatues()) if (o.region !== 'forgotten_reach' && n < 15) { o.discovered = true; n++; } });
    let got = 0;
    for (const sl of list.slice(0, need || 1)) {
      await stand(sl.x + 20, sl.z, sl.x, sl.z); await wait(1200);
      if (await walk(() => page.svc('RevivalSystem', (s, g, c) => s.allStatues().find((o) => o.characterId === c).discovered, sl.id), 20)) got++;
    }
    await wait(3000);
    const status = id ? await page.svc('RevivalSystem', (s, g, i) => s.missionStatus(i), id) : 'mission covered by g18-silverflow';
    check(`${region}: sleepers found by walking${id ? `, ${id} completes` : ''}`, got === (need || 1) && (!id || status === 'completed'), `found ${got}, ${status}`);
  }
} else if (MODE === 'predator') {
  await page.svc('CivilizationWorld', (w) => { for (let i = 0; i < 3; i++) w.advanceDay(); });
  for (const region of ['verdant_expanse', 'mistveil_wetlands', 'sunken_plains', 'ironback_highlands', 'forgotten_reach']) {
    const find = () => page.svc('CivilizationWorld', (w, g, r) => { const c = w.wildlife.list().find((a) => a.region === r && a.ageDays >= 16 && ['stripe_cat', 'ash_wolf', 'ember_bear', 'tuskboar'].includes(a.species) && Math.hypot(a.position.x, a.position.z) > 130); if (c) c.hunger = 50; return c ? { x: c.position.x, z: c.position.z, id: c.id, sp: c.species } : null; }, region);
    const cat = await find();
    if (!cat) { check(`${region}: predator attacks`, false, 'no predator in region'); continue; }
    await page.svc('GameplayApi', (s) => { s.vitals.state.health = 100; });
    await stand(cat.x + 8, cat.z, cat.x, cat.z); await wait(800);
    const before = await hp();
    const hurt = await walk(async () => {
      await page.svc('player', (s, g, id) => { const c = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'CivilizationWorld')[1].wildlife.list().find((a) => a.id === id); if (c) s.rig.yaw = Math.atan2(s.position.x - c.position.x, s.position.z - c.position.z); }, cat.id);
      return (await hp()) < before - 3;
    }, 20);
    check(`${region}: predator attacks`, hurt, `${cat.sp} ${before.toFixed(0)} -> ${(await hp()).toFixed(0)}`);
  }
} else {
  // Dive spots need more than 2 m: in shallower water the head stays above the surface and breath never drops.
  for (const region of ['endless_coast', 'silverflow_basin']) {
    const shore = await page.svc('world', (w, g, region) => {
      const c = region === 'endless_coast' ? [0, 860] : [620, 300];
      for (let r = 0; r < 500; r += 4) for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2, at = (d) => [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d];
        if (!w.isWater(...at(r)) && w.getRegionAt(...at(r + 12)) === region && [6, 9, 12, 16].every((m) => w.waterLevel - w.getHeightAt(...at(r + m)) > 2.2)) return { x: at(r)[0], z: at(r)[1], tx: at(r + 16)[0], tz: at(r + 16)[1] };
      }
      return null;
    }, region);
    if (!shore) { check(`${region}: drowning`, false, 'no deep shore found'); continue; }
    await page.svc('GameplayApi', (s) => { s.vitals.state.health = 100; });
    await stand(shore.x, shore.z, shore.tx, shore.tz); await wait(1000);
    const swam = await walk(() => page.svc('player', (s) => s.swimming), 20);
    const before = await hp(); let hurt = false;
    if (swam) { await page.keyboard.down('ControlLeft'); for (let i = 0; i < 90 && !hurt; i++) { await wait(1000); hurt = (await page.svc('player', (s) => s.breath)) <= 0 && (await hp()) < before - 5; } await page.keyboard.up('ControlLeft'); }
    check(`${region}: drowning`, swam && hurt, `swam ${swam}, ${before.toFixed(0)} -> ${(await hp()).toFixed(0)}`);
  }
}
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
