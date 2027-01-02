// A gatherable node and a petrified sleeper both in reach: the on-screen prompt names the target and E acts on that one only.
// REAL INPUT: E. SHORTCUTS: a sleeper is moved beside a resource node, the player is teleported and turned.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Target', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 600, height: 340 });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1200);

const node = await gp((s) => {
  const all = s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, 400);
  const n = all.find((a) => !s.resources.getDef(a.defId).tool && s.resources.getDef(a.defId).hits === 1 && Math.hypot(a.position.x, a.position.z) > 40
    && all.every((b) => b === a || Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 8));
  return n ? { x: n.position.x, y: n.position.y, z: n.position.z, name: s.resources.getDef(n.defId).name } : null;
});
check('found a resource node standing on its own', !!node);
const moveSleeper = (dz) => page.svc('RevivalSystem', (s, g, a) => { const x = s.allStatues().find((o) => !o.revived); x.position.x = a.x; x.position.y = a.y; x.position.z = a.z; }, { x: node.x, y: node.y, z: node.z + dz });
const stand = (yaw) => page.svc('player', (s, g, a) => { s.teleportTo(a.x, a.z, a.y + 1); s.rig.yaw = a.yaw; }, { x: node.x, y: node.y, z: node.z + 1.5, yaw });
const state = () => page.evaluate(() => {
  const g = window.__emberwake; const sv = (n) => [...g.services.services.entries()].find(([k]) => k.name === n)?.[1];
  const e = document.querySelector('.ew-prompt:not(.ew-hint)');
  return { prompt: e && getComputedStyle(e).display !== 'none' ? e.textContent : '', locked: sv('player').controlsLocked,
    items: sv('GameplayApi').inventory.serialize ? JSON.stringify(sv('GameplayApi').inventory.serialize()) : '' };
});
const press = async () => { await page.keyboard.press('KeyE'); await wait(900); };

// Sleeper farther than 3 m: the node beside you comes first.
await moveSleeper(-2.2); await stand(0); await wait(1500); await dismissStory(page); await wait(400);
let before = await state();
check('node beside you, sleeper farther off: the prompt names the node', before.prompt.includes(node.name), before.prompt);
await press();
let after = await state();
check('E gathers from the node and opens no panel', after.items !== before.items && !after.locked, JSON.stringify({ locked: after.locked }));

// Sleeper ahead, node behind and more than 1.2 m away: the sleeper is now the target.
await moveSleeper(3.5); await stand(Math.PI); await wait(1500); await dismissStory(page); await wait(400);
before = await state();
check('turned to the sleeper: the prompt names it', /Examine the petrified human/.test(before.prompt), before.prompt);
await press();
after = await state();
check('E examines the sleeper and gathers nothing', after.locked && after.items === before.items, JSON.stringify({ locked: after.locked }));
// Sleeper within reach and the node beside you: the sleeper wins.
await page.evaluate(() => window.__emberwake.modules.registered.find((m) => m.panel?.close && m.system?.allStatues).panel.close()); await wait(800); // shortcut: close the sleeper panel
await moveSleeper(-0.8); await stand(0); await wait(1500); await dismissStory(page); await wait(400);
before = await state();
check('both adjacent: the prompt names the sleeper', /Examine the petrified human/.test(before.prompt), before.prompt);
await press();
after = await state();
check('E examines the adjacent sleeper and gathers nothing', after.locked && after.items === before.items, JSON.stringify({ locked: after.locked }));
// Story sleepers (named, CharacterModule) follow the same distance tiers as revival sleepers.
await page.evaluate(() => window.__emberwake.modules.registered.find((m) => m.panel?.close && m.system?.allStatues).panel.close()); await wait(800); // shortcut: close the sleeper panel
await moveSleeper(40); // setup: get the revival sleeper out of reach
// The first node is used up by now, so pick a fresh one.
const node2 = await gp((s, g, a) => { const all = s.resources.getNodesNear({ x: 0, y: 0, z: 0 }, 400); const n = all.find((c) => !s.resources.getDef(c.defId).tool && Math.hypot(c.position.x - a.x, c.position.z - a.z) > 20 && Math.hypot(c.position.x, c.position.z) > 40 && all.every((b) => b === c || Math.hypot(c.position.x - b.position.x, c.position.z - b.position.z) > 8)); return n ? { x: n.position.x, y: n.position.y, z: n.position.z, name: s.resources.getDef(n.defId).name } : null; }, node);
check('found a second resource node', !!node2);
const moveStory = (dz) => page.evaluate((a) => { const d = window.__emberwake.modules.registered.find((m) => m.petrified).petrified.defs[0]; d.x = a.x; d.z = a.z; return d.name; }, { x: node2.x, z: node2.z + dz });
const stand2 = () => page.svc('player', (s, g, a) => { s.teleportTo(a.x, a.z + 1.5, a.y + 1); s.rig.yaw = 0; }, node2);
await moveStory(-2.6); await stand2(); await wait(1500); await dismissStory(page); await wait(400);
before = await state();
check('node beside you, story sleeper farther off: the prompt names the node', before.prompt.includes(node2.name), before.prompt);
const storyName = await moveStory(-0.8); await stand2(); await wait(1500); await dismissStory(page); await wait(400);
before = await state();
check('story sleeper adjacent: the prompt is the story sleeper', /Examine petrified /.test(before.prompt), `${storyName}: ${before.prompt}`);
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
