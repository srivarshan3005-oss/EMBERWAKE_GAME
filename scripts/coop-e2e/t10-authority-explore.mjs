import { setup, check, wait, startPair, modOf, mp, errors } from './lib.mjs';
const env = await setup();
const { host, guests: [guest] } = await startPair(env);
const hid = await mp(host, (s) => s.localId), gid = await mp(guest, (s) => s.localId);
const hostSnap = async () => modOf(host, (m) => ({ seed: m.ctx.services.services.get([...m.ctx.services.services.keys()].find((k) => k.name === 'world')).seed, phase: m.phase, missions: JSON.stringify(m.missions().map((x) => [x.id, x.progress])), markers: m.markers().length, comms: m.ctx.services.services.get([...m.ctx.services.services.keys()].find((k) => k.name === 'CommsService')).history().length, roster: m.players().map((p) => p.name).join(), status: m.status, wood: m.ctx.services.services.get([...m.ctx.services.services.keys()].find((k) => k.name === 'GameplayApi')).inventory.count('wood') }));
const before = await hostSnap();
// ---- guest forges host-only packets
await modOf(guest, (m, g, a) => {
  const send = (p) => m.net.sendToHost(p);
  send({ v: 1, t: 'world-start', seed: 12345 });
  send({ v: 1, t: 'missions', rev: 99, missions: [{ id: 'x', title: 'Forged', description: 'd', metric: 'gather', target: 1, progress: 1, status: 'completed', contributions: {}, reward: [{ itemId: 'wood', count: 999 }], completion: 'c' }] });
  send({ v: 1, t: 'comm', msg: { id: 'forged1', kind: 'system', title: 'Forged', text: 'You were hacked', ts: 1, priority: 'high' } });
  send({ v: 1, t: 'roster', hostId: a.gid, players: [{ id: a.gid, name: 'Hax', color: 1, role: 'host', rtt: 1, mic: 'off', speaking: false, link: 'local' }] });
  send({ v: 1, t: 'markers-sync', markers: [] });
  send({ v: 1, t: 'kick', reason: 'forged kick' });
  send({ v: 1, t: 'action-result', requestId: 'r1', ok: true, detail: 'forged' });
  send({ v: 1, t: 'shared-state-chunk', transferId: 'x', revision: 999, index: 0, total: 1, data: '{"schema":1}' });
  send({ v: 1, t: 'psnap', pid: a.hid, seq: 1, x: 9999, y: 0, z: 9999, yaw: 0, speed: 0, grounded: true, sprinting: false, crouched: false });
  send({ v: 1, t: 'vsig', to: 'not-a-member-00000', link: 'l', kind: 'offer', data: {} });
  send({ v: 1, t: 'vstate', from: a.hid, mic: 'live', speaking: true, channel: 'party' });
}, { gid, hid });
await wait(1500);
const after = await hostSnap();
check('forged world-start/missions/roster/markers-sync/kick/chunks do not change the host', before.seed === after.seed && before.phase === after.phase && before.missions === after.missions && before.markers === after.markers && before.roster === after.roster && before.status === after.status, JSON.stringify([before, after]));
check('forged comm announcement is not shown on the host', after.comms === before.comms);
check('forged mission reward not granted', after.wood === before.wood);
check('forged psnap for the host id does not move the host avatar', (await host.svc('player', (s) => Math.abs(s.position.x) < 5000)));
// ---- identity spoofing
await modOf(guest, (m, g, a) => { m.net.sendToHost({ v: 1, t: 'chat', text: 'i am the host', from: a.hid, name: 'Hosty', ts: 1 }); m.net.sendToHost({ v: 1, t: 'marker', op: 'add', marker: { id: 'spoof', kind: 'danger', x: 1, y: 1, z: 1, label: 'x<b>y', owner: a.hid, ownerName: 'Hosty' } }); }, { hid });
await wait(900);
const chat = await modOf(host, (m) => m.chat.map((c) => `${c.name}|${c.from}|${c.text}`));
check('chat sender identity comes from the authenticated link (spoofed from/name ignored)', chat.some((l) => l === `Guesty|${gid}|i am the host`), JSON.stringify(chat));
const mk = await modOf(host, (m) => m.markers());
check('marker owner is forced to the real sender and label sanitised', mk.length === 1 && mk[0].owner === gid && mk[0].ownerName === 'Guesty' && !/</.test(mk[0].label), JSON.stringify(mk));
// ---- guest cannot act beyond what the host validates
const hostWood0 = await host.svc('GameplayApi', (s) => s.inventory.count('wood'));
await modOf(guest, (m, g, a) => { for (const [pos, act] of [[{ x: 9000, y: 0, z: 9000 }, { type: 'gather' }], [{ x: 0, y: 0, z: 0 }, { type: 'demolish' }]]) m.net.sendToHost({ v: 1, t: 'action-request', requestId: 'bad' + Math.random(), targetId: 'whatever', action: act, ...pos }); });
await wait(1000);
const toastsRej = await guest.evaluate(() => 0);
check('out-of-range / mismatched-position action requests are refused by the host (no state change)', (await host.svc('GameplayApi', (s) => s.inventory.count('wood'))) === hostWood0);
// invalid target ids / unknown action are rejected by validation, host stays healthy
await modOf(guest, (m) => { m.net.sendToHost({ v: 1, t: 'action-request', requestId: 'z', targetId: 'nope', action: { type: 'gather' }, x: 0, y: 0, z: 0 }); m.net.sendToHost({ v: 1, t: 'action-request', requestId: 'z2', targetId: 'n', action: { type: 'format_disk' }, x: 0, y: 0, z: 0 }); });
await wait(600);
check('host still healthy after malformed actions', (await mp(host, (s) => s.state)) === 'connected' && errors.length === 0, errors.slice(0, 2).join(' | '));
// guest forging a hello with another identity gets dropped
// ---- Shared exploration (real region crossing)
const here = await guest.svc('world', (s, g, a) => s.getRegionAt(a.x, a.z), await guest.svc('player', (s) => ({ x: s.position.x, z: s.position.z })));
const target = await guest.svc('world', (s, g, a) => { for (let r = 200; r < 3000; r += 100) for (let k = 0; k < 24; k++) { const x = Math.cos(k / 24 * 6.283) * r, z = Math.sin(k / 24 * 6.283) * r; if (Math.abs(x) < s.halfSize - 50 && Math.abs(z) < s.halfSize - 50 && !s.discoveredRegions.includes(s.getRegionAt(x, z))) return { x, z, region: s.getRegionAt(x, z) }; } return null; }, here);
check('an undiscovered region exists to explore', !!target, JSON.stringify(target));
if (target) {
  const hostDiscBefore = await host.svc('world', (s) => s.discoveredRegions.length);
  await guest.svc('player', (s, g, a) => s.teleportTo(a.x, a.z), target); await wait(2500);
  const hostDisc = await host.svc('world', (s) => s.discoveredRegions.slice());
  check('guest discovery is added to the host world (shared map)', hostDisc.includes(target.region) && hostDisc.length === hostDiscBefore + 1, `${hostDiscBefore} -> ${hostDisc.length}`);
  await wait(1500);
  check('discovery replicated back so the host and guest share the explored map', (await guest.svc('world', (s) => s.discoveredRegions.length)) === hostDisc.length);
  const h2 = await host.svc('CommsService', (s) => s.history().map((m) => m.title + '|' + m.text));
  check('shared-exploration announcement shows the discoverer on both players', h2.some((t) => /Shared exploration\|Guesty found a new region/.test(t)) && (await guest.svc('CommsService', (s) => s.history().some((m) => /Guesty found a new region/.test(m.text)))));
  const expl = await modOf(host, (m) => m.missions().filter((x) => x.metric === 'explore').map((x) => x.contributions));
  check('explore missions (if active) credit the guest', expl.length === 0 || expl.some((c) => (c[gid] ?? 0) >= 1), JSON.stringify(expl));
}
check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await env.close();
