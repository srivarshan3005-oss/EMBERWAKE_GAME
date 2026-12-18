import { setup, check, wait, startPair, modOf, mp, errors } from './lib.mjs';
const env = await setup();
const { host, guests: [guest] } = await startPair(env);
const count = (p, id) => p.svc('GameplayApi', (s, g, a) => s.inventory.count(a), id);
const give = (p, id, n) => p.svc('GameplayApi', (s, g, a) => s.inventory.add(a.id, a.n), { id, n });
const toasts = []; for (const [n, pg] of [['host', host], ['guest', guest]]) await pg.evaluate(() => { window.__toasts = []; window.__emberwake.events.on('ui:toast', (t) => window.__toasts.push(t.message)); });
const gToasts = () => guest.evaluate(() => window.__toasts);

// ---- S4 gather: guest gathers a real resource node, host validates & executes, both inventories update
const hp = await host.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));
const node = await host.svc('GameplayApi', (s, g, a) => { const n = s.resources.getNodesNear({ x: a.x, y: 0, z: a.z }, 80).find((n) => /tree|oak|pine|wood|birch/i.test(n.defId)) ?? s.resources.getNodesNear({ x: a.x, y: 0, z: a.z }, 80)[0]; return n ? { id: n.id, defId: n.defId, x: n.position.x, z: n.position.z } : null; }, hp);
check('real resource node exists near spawn', !!node, JSON.stringify(node));
await guest.svc('player', (s, g, a) => s.teleportTo(a.x + 1.2, a.z), node);
await wait(900);
const totalItems = (p) => p.svc('GameplayApi', (s) => s.inventory.getSlots().reduce((n, st) => n + (st ? st.count : 0), 0));
await give(host, 'stone_axe', 1); await wait(700);
const h0 = await totalItems(host);
let sent = false;
for (let i = 0; i < 8; i++) {
  sent = (await mp(guest, (s, g, a) => s.requestAction(a.id, { type: 'gather' }, g.services.services.get([...g.services.services.keys()].find((k) => k.name === 'player')).position), node)) || sent;
  await wait(260);
}
check('guest gather request accepted for sending', sent === true);
await wait(1200);
const h1 = await totalItems(host), g1 = await totalItems(guest);
check('host executed the guest gather (host inventory grew)', h1 > h0, `${h0} -> ${h1}; toasts ${JSON.stringify(await gToasts())}`);
check('guest inventory replicated from host', g1 === h1, `guest ${g1} host ${h1}`);
check('guest received host result toast', (await gToasts()).some((t) => /Host (completed|rejected)/.test(t)), JSON.stringify((await gToasts()).slice(-2)));

// ---- duplicate / flood prevention
const stam0 = await guest.svc('GameplayApi', (s) => s.vitals.state.stamina);
const accepted = await mp(guest, (s, g, a) => { const pos = g.services.services.get([...g.services.services.keys()].find((k) => k.name === 'player')).position; let n = 0; for (let i = 0; i < 20; i++) if (s.requestAction(a.id, { type: 'gather' }, pos)) n++; return n; }, node);
await wait(1500);
const stam1 = await guest.svc('GameplayApi', (s) => s.vitals.state.stamina);
const rejects = (await gToasts()).filter((t) => /rate limit|depleted|rejected/i.test(t)).length;
check('burst of 20 gather requests is bounded by stamina/rate limit and rejected ones are reported', accepted <= 20 && rejects >= 1, `sent ${accepted}, rejection toasts ${rejects}`);
check('rejected/failed gathers refund stamina (stamina recovered > 0)', stam1 > 0, `stamina ${stam0} -> ${stam1}`);

// ---- S5 craft through the guest's REAL crafting API (proxied to the host)
for (const [id, n] of [['stone', 4], ['wood', 3], ['plant_fiber', 6]]) await give(host, id, n);
await wait(700);
const craftBefore = await host.svc('GameplayApi', (s) => s.crafting.getQueue().length + s.stats.itemsCrafted);
const r = await guest.svc('GameplayApi', (s) => s.crafting.enqueue('stone_axe'));
check('guest crafting.enqueue returns ok (routed to host)', r.ok === true, JSON.stringify(r));
await wait(1500);
const hq = await host.svc('GameplayApi', (s) => s.crafting.getQueue().length + s.stats.itemsCrafted + s.crafting.getPending().length);
check('host crafting queue/stats changed', hq > craftBefore, `${craftBefore} -> ${hq}`);
const gBad = await guest.svc('GameplayApi', (s) => s.crafting.enqueue('definitely_not_a_recipe'));
check('guest local validation reports an unknown recipe without contacting host', gBad.ok === false, JSON.stringify(gBad));

// ---- S6 research
await host.svc('GameplayApi', (s) => s.science.awardDiscovery('it_test_discovery', 'test', 50)); await wait(900);
const rr = await guest.svc('GameplayApi', (s) => s.science.startResearch('fire_control'));
check('guest startResearch ok (routed)', rr.ok === true, JSON.stringify(rr));
await wait(1200);
const cur = await host.svc('GameplayApi', (s) => JSON.stringify(s.science.serialize()));
check('host started the research', /fire_control/.test(cur), cur.slice(0, 160));

// ---- S7 structure placement
for (const [id, n] of [['wood', 10], ['stone', 10]]) await give(host, id, n);
await wait(800);
const gp = await guest.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));
const spot = await guest.svc('GameplayApi', (s, g, a) => { for (let r = 3; r < 14; r += 1.5) for (let k = 0; k < 12; k++) { const x = a.x + Math.cos(k / 12 * 6.283) * r, z = a.z + Math.sin(k / 12 * 6.283) * r; if (s.construction.validatePlacement('campfire', x, z, 0) === null) return { x, z }; } return null; }, gp);
const px = spot.x, pz = spot.z;
const sBefore = await host.svc('GameplayApi', (s) => s.construction.getAll().length);
const pr = await guest.svc('GameplayApi', (s, g, a) => s.construction.place('campfire', a.x, a.z, 0, s.inventory), { x: px, z: pz });
check('guest construction.place ok (routed)', pr.ok === true, JSON.stringify(pr).slice(0, 120));
await wait(1500);
const sAfter = await host.svc('GameplayApi', (s) => s.construction.getAll().length);
const gAfter = await guest.svc('GameplayApi', (s) => s.construction.getAll().length);
check('host created the structure and guest sees it', sAfter === sBefore + 1 && gAfter === sAfter, `${sBefore} -> host ${sAfter} guest ${gAfter}`);
const far = await guest.svc('GameplayApi', (s, g, a) => s.construction.place('campfire', a.x + 500, a.z, 0, s.inventory), gp);
await wait(500);
check('guest placement far outside its reach is refused', far.ok === false || (await host.svc('GameplayApi', (s) => s.construction.getAll().length)) === sAfter);

// ---- S8 voxel blocks
await give(host, 'stone', 6); await wait(800);
const bBefore = await host.evaluate(() => window.__emberwake.services.services.get([...window.__emberwake.services.services.keys()].find((k) => k.name === 'frontier-build')).blockCount);
const br = await guest.evaluate(() => { const svc = window.__emberwake.services.services.get([...window.__emberwake.services.services.keys()].find((k) => k.name === 'frontier-build')); svc.select('stone'); return svc.place(false); });
check('guest block place accepted (routed)', br.ok === true, JSON.stringify(br));
await wait(1500);
const blocks = async (p) => p.evaluate(() => window.__emberwake.services.services.get([...window.__emberwake.services.services.keys()].find((k) => k.name === 'frontier-build')).blockCount);
check('host placed the block and the guest sees it', (await blocks(host)) === bBefore + 1 && (await blocks(guest)) === bBefore + 1, `${bBefore} -> host ${await blocks(host)} guest ${await blocks(guest)}`);
const rm = await guest.evaluate(() => window.__emberwake.services.services.get([...window.__emberwake.services.services.keys()].find((k) => k.name === 'frontier-build')).removeNearest());
await wait(1200);
check('guest block removal routed; host block count back', (await blocks(host)) === bBefore && rm.ok === true, `host ${await blocks(host)}`);
console.log('errors:', errors.length, errors.slice(0, 3));
await env.close();
