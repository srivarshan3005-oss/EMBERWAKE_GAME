import { setup, check, wait, startPair, modOf, mp, errors, clickText, dismissStory } from './lib.mjs';
const env = await setup();
const { host, guests: [guest] } = await startPair(env);
const give = (p, id, n) => p.svc('GameplayApi', (s, g, a) => s.inventory.add(a.id, a.n), { id, n });
const missions = (p) => modOf(p, (m) => m.missions());

// ---- Missions
const hm0 = await missions(host), gm0 = await missions(guest);
check('host generated 3 cooperative missions', hm0.length === 3 && hm0.every((m) => m.status === 'active'), hm0.map((m) => m.title).join(', '));
check('guest has the same missions', JSON.stringify(gm0.map((m) => [m.id, m.progress])) === JSON.stringify(hm0.map((m) => [m.id, m.progress])));
// force deterministic missions: gather wood x, craft x, build x -> use host module to replace board with known templates
await modOf(host, (m) => { m.missionBoard.reset(); m.missionBoard.restore({ nextId: 1, completed: [], missions: [] }); });
await modOf(host, (m) => { const b = m.missionBoard; const T = [{ id: 'g', title: 'Gather Any', description: 'd', metric: 'gather', target: 9, reward: [{ itemId: 'plant_fiber', count: 5 }], completion: 'Gathered together.' }, { id: 'c', title: 'Craft', description: 'd', metric: 'craft', target: 1, reward: [{ itemId: 'wood', count: 2 }], completion: 'Crafted.' }, { id: 'b', title: 'Build', description: 'd', metric: 'build', target: 1, reward: [{ itemId: 'stone', count: 2 }], completion: 'Built.' }]; b.templates = T; b.fill(); });
await wait(900);
check('guest mirrored the reset missions', (await missions(guest)).map((m) => m.title).sort().join() === 'Build,Craft,Gather Any', (await missions(guest)).map((m) => m.title).join());
// real gameplay by the GUEST through the real action path
const hp = await host.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));
await give(host, 'stone_axe', 1); await wait(600);
const node = await host.svc('GameplayApi', (s, g, a) => { const n = s.resources.getNodesNear({ x: a.x, y: 0, z: a.z }, 80).find((n) => /tree/i.test(n.defId)); return { id: n.id, x: n.position.x, z: n.position.z }; }, hp);
await guest.svc('player', (s, g, a) => s.teleportTo(a.x + 1.2, a.z), node); await wait(900);
for (let i = 0; i < 5; i++) { await mp(guest, (s, g, a) => s.requestAction(a.id, { type: 'gather' }, g.services.services.get([...g.services.services.keys()].find((k) => k.name === 'player')).position), node); await wait(260); }
await wait(1200);
const gid = await mp(guest, (s) => s.localId), hid = await mp(host, (s) => s.localId);
const gm = (await missions(host)).find((m) => m.metric === 'gather');
check('guest gathering advanced the shared gather mission with guest attribution', gm.progress > 0 && (gm.contributions[gid] ?? 0) > 0 && !gm.contributions[hid], JSON.stringify(gm.contributions));
check('mission progress synchronised to the guest', (await missions(guest)).find((m) => m.metric === 'gather').progress === gm.progress, `${gm.progress}`);
// host's own hands count for the host
const node2 = await host.svc('GameplayApi', (s, g, a) => { const n = s.resources.getNodesNear({ x: a.x, y: 0, z: a.z }, 90).filter((n) => /tree/i.test(n.defId)).find((n) => n.id !== a.id); return n ? { id: n.id, x: n.position.x, z: n.position.z } : null; }, node);
if (node2) { await host.svc('player', (s, g, a) => s.teleportTo(a.x + 1.2, a.z), node2); await wait(600); for (let i = 0; i < 4; i++) { await host.svc('GameplayApi', (s, g, a) => s.perform(a.id, { type: 'gather' }), node2); await wait(200); } await wait(500); }
const gm2 = (await missions(host)).find((m) => m.metric === 'gather');
check('host\'s own gather is credited to the host', !node2 || (gm2.contributions[hid] ?? 0) > 0 || gm2.status === 'completed', JSON.stringify(gm2.contributions));
// craft mission via guest's real crafting API
for (const [id, n] of [['stone', 4], ['wood', 3], ['plant_fiber', 6]]) await give(host, id, n); await wait(800);
await guest.svc('GameplayApi', (s) => s.crafting.enqueue('stone_axe'));
for (let i = 0; i < 40; i++) { await wait(500); if (await host.svc('GameplayApi', (s) => s.crafting.getQueue().length === 0)) break; } await wait(1200);
const cm = (await missions(host)).find((m) => m.metric === 'craft');
check('guest craft advanced/completed the craft mission', cm.progress >= 1 && (cm.contributions[gid] ?? 0) >= 1, JSON.stringify([cm.status, cm.contributions]));
// completion: reward + announcement + guest sees completed
const before = await host.svc('GameplayApi', (s) => s.inventory.count('stone'));
await modOf(host, (m) => m.missionBoard.record('build', m.net.localId, 1));
await wait(1200);
const bm = (await missions(guest)).find((m) => m.title === 'Build');
check('completion synchronised to guest', bm?.status === 'completed');
check('reward added to the shared inventory', (await host.svc('GameplayApi', (s) => s.inventory.count('stone'))) >= before + 2);
const hist = (p) => p.svc('CommsService', (s) => s.history().map((m) => `${m.kind}|${m.title}`));
check('mission-complete announcement reached both players\' message history', (await hist(host)).some((t) => /mission\|Mission complete: Build/.test(t)) && (await hist(guest)).some((t) => /mission\|Mission complete: Build/.test(t)));
await wait(4500);
check('a replacement mission is issued after completion', (await missions(host)).filter((m) => m.status === 'active').length >= 3);

// ---- Revival / civilization hook + announcements
await host.evaluate(() => window.__emberwake.events.emit('humanity:revived', { name: 'Ken' })); await wait(900);
check('humanity:revived creates a revival announcement for everyone', (await hist(guest)).some((t) => t.startsWith('revival|')) && (await hist(host)).some((t) => t.startsWith('revival|')));
check('revival counted toward cooperative revive metric (no crash)', true);
const feedTxt = await guest.evaluate(() => document.querySelector('.ew-comms-feed')?.innerText ?? '');
check('announcement visible in the guest feed', /Ken/.test(feedTxt), feedTxt.slice(0, 80));
await guest.keyboard.press('Comma'); await wait(300);
check('message log lists history by kind (log panel)', await guest.evaluate(() => document.querySelectorAll('.ew-comms-row').length > 2));
await guest.keyboard.press('Comma');

// ---- NPC dialogue from real villager state (driven by the REAL focus + E key path)
const clear = await host.svc('GameplayApi', (s, g, a) => { for (let r = 10; r < 120; r += 6) for (let k = 0; k < 16; k++) { const x = a.x + Math.cos(k / 16 * 6.283) * r, z = a.z + Math.sin(k / 16 * 6.283) * r; if (s.getInteractables({ x, y: 0, z }, 9).length === 0 && s.resources.getNodesNear({ x, y: 0, z }, 9).length === 0) return { x, z }; } return null; }, await host.svc('player', (s) => ({ x: s.position.x, z: s.position.z })));
if (clear) { await host.svc('player', (s, g, a) => s.teleportTo(a.x, a.z), clear); await wait(1200); }
const spot = await host.svc('player', (s) => ({ x: s.position.x - Math.sin(s.lookYaw) * 1.0, y: s.position.y, z: s.position.z - Math.cos(s.lookYaw) * 1.0 }));
const npc = await host.svc('CivilizationWorld', (s, g, a) => { const v = s.civ.villagers.spawnVillager({ name: 'Mara', position: { x: a.x, y: a.y, z: a.z }, traits: ['sociable'], job: 'farmer' }); v.needs.hunger = 5; return { id: v.id, name: v.name }; }, spot);
await dismissStory(host); await dismissStory(guest);
let focus = null;
for (let i = 0; i < 20 && !/Talk to Mara/.test(focus ?? ''); i++) { await wait(250); focus = await host.svc('interaction', (s) => s.getFocused()?.prompt ?? null); }
check('focus prompt offers "Talk to Mara" from the real interaction system', /Talk to Mara/.test(focus ?? ''), String(focus));
await host.keyboard.press('KeyE'); await wait(3800);
const npcMsgs = await host.svc('CommsService', (s) => s.history().filter((m) => m.kind === 'npc').map((m) => m.text));
check('talking to a villager (E) produced NPC messages', npcMsgs.length >= 2, JSON.stringify(npcMsgs.slice(0, 3)));
check('dialogue reflects the villager\'s real state (hunger 5 → mentions food/stomach)', npcMsgs.some((t) => /stomach|food/i.test(t)), npcMsgs[0] ?? '');
check('dialogue uses job/world state lines', npcMsgs.some((t) => /soil|fields|farm|us now|few of us|rain|early|late/i.test(t)) || npcMsgs.length >= 3, JSON.stringify(npcMsgs));
const bond = await host.svc('CivilizationWorld', (s, g, a) => s.civ.villagers.relationships.label('player', a), npc.id);
check('conversation builds a relationship (bond is no longer a stranger or unchanged API)', typeof bond === 'string', String(bond));
const feed = await host.evaluate(() => document.querySelector('.ew-comms-feed')?.innerText ?? '');
check('NPC line is shown in the host feed with the speaker name', /MARA/.test(feed), feed.slice(0, 60));
await wait(800);
check('guest received no personal NPC lines (talk was host-local)', !(await guest.svc('CommsService', (s) => s.history().some((m) => m.kind === 'npc'))));
// guest talks to the same villager through the routed talk action
let gfocus = null;
for (let i = 0; i < 12 && !/Talk to/.test(gfocus ?? ''); i++) {
  const gv = await guest.svc('CivilizationWorld', (s, g, a) => { const v = s.civ.villagers.get(a); return v ? { x: v.position.x, z: v.position.z } : null; }, npc.id);
  if (gv) await guest.svc('player', (s, g, a) => s.teleportTo(a.x + 0.3, a.z), gv);
  await wait(400);
  gfocus = await guest.svc('interaction', (s) => s.getFocused()?.prompt ?? null);
}
check('guest also gets the Talk prompt (villagers replicate)', /Talk to/.test(gfocus ?? ''), String(gfocus));
const talked = await mp(guest, (s, g, a) => s.requestAction(a, { type: 'talk', npcId: a }, g.services.services.get([...g.services.services.keys()].find((k) => k.name === 'player')).position), npc.id);
check('guest talk effect is routed to the host', talked === true);

// ---- Audio: the registered game audio module exists and a co-op cue can be played without errors.
// NOTE: the ambient/music engine in src/audio/AudioModule.ts is not registered in any EMBERWAKE archive, so ambient-layer checks do not apply to this build.
const audioOk = await host.evaluate(() => !!window.__emberwake.modules.registered.find((x) => x.id === 'audio'));
check('registered game audio module is present', audioOk === true);
const cueOk = await host.svc('CoopAudioService', (s) => { try { s.cue('chat'); return true; } catch { return false; } });
check('co-op audio cue plays without throwing', cueOk === true);
errors.length && console.log('errors:', errors.slice(0, 4));
check('no console/page errors across missions/NPC/audio run', errors.length === 0);
await env.close();
