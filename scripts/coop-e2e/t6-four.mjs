import { setup, check, wait, startPair, modOf, avatars, mp, errors, newPage, joinViaUi, skipIntro, clickText, dismissStory } from './lib.mjs';
const env = await setup();
const { host, guests, code } = await startPair(env, ['Hosty', 'Anna', 'Ben', 'Cleo']);
const all = [host, ...guests]; const names = ['Hosty', 'Anna', 'Ben', 'Cleo'];
await wait(2500);
for (let i = 0; i < 4; i++) {
  const pl = await mp(all[i], (s) => s.players().map((p) => p.name).sort());
  check(`${names[i]} sees a roster of 4 players`, pl.length === 4 && pl.join() === [...names].sort().join(), pl.join());
}
check('room membership on the server is 4/4', (await env.app.rooms.get(code)?.members.size) === 4);
// distinct positions, everyone sees everyone
for (let i = 0; i < 4; i++) await all[i].svc('player', (s, g, a) => s.teleportTo(a * 12, a * -7), i);
for (let i = 0; i < 4; i++) {
  const expected = [0, 1, 2, 3].filter((k) => k !== i).map((k) => [k * 12, k * -7]);
  let av = [], ok = false;
  for (let tries = 0; tries < 60 && !ok; tries++) { av = await avatars(all[i]); ok = av.length === 3 && expected.every(([x, z]) => av.some((a) => Math.hypot(a.x - x, a.z - z) < 3)); if (!ok) await wait(500); }
  check(`${names[i]} sees 3 avatars at the correct positions`, ok, JSON.stringify(av.map((a) => [Math.round(a.x), Math.round(a.z)])));
}
// chat among all four
await modOf(guests[2], (m) => m.sendChat('from Cleo'));
for (let i = 0; i < 40; i++) { const ls = await Promise.all(all.map((p) => modOf(p, (m) => m.chat.map((c) => c.text)))); if (ls.every((l) => l.includes('from Cleo'))) break; await wait(300); }
check('chat from guest 3 reaches all four players', (await Promise.all(all.map((p) => modOf(p, (m) => m.chat.map((c) => c.text))))).every((l) => l.includes('from Cleo')));
// pings from different guests
// Guests click through the opening story scene first: it holds their controls, so the ping key would do nothing.
for (const g of [guests[0], guests[1]]) for (let i = 0; i < 12; i++) { await dismissStory(g); await wait(300); if (!(await g.evaluate(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'player')[1].controlsLocked))) break; }
await guests[0].keyboard.press('Slash'); await wait(300); await guests[1].keyboard.press('Slash'); await wait(900);
check('two guests\' pings visible to all four', (await Promise.all(all.map((p) => modOf(p, (m) => m.markers().length)))).every((n) => n === 2));
// shared state: host item visible to everyone
await host.svc('GameplayApi', (s) => s.inventory.add('wood', 7)); await wait(1500);
check('shared inventory replicated to all 3 guests', (await Promise.all(guests.map((g) => g.svc('GameplayApi', (s) => s.inventory.count('wood'))))).every((n) => n === 7));
// missions reach everyone
const mm = await Promise.all(all.map((p) => modOf(p, (m) => m.missions().map((x) => x.id).join())));
check('all four see the same missions', new Set(mm).size === 1 && mm[0].length > 0);
// voice mesh: all four enable mic
for (const p of all) await p.evaluate(() => { const g = window.__emberwake; const m = g.modules.registered.find((x) => x.id === 'multiplayer'); return m.voice.enableMic(); });
await wait(9000);
const vs = await Promise.all(all.map((p) => modOf(p, (m) => m.voice.peerStates().map((x) => x.link))));
check('voice mesh: every player has 3 connected voice links (6 pairs)', vs.every((l) => l.length === 3 && l.every((x) => x === 'connected')), JSON.stringify(vs));
const mics = await Promise.all(all.map((p) => modOf(p, (m) => m.players().map((x) => x.mic).join())));
check('mic state reported to everyone (live)', mics.every((s) => (s.match(/live/g) ?? []).length === 4), mics.join(' | '));

// graceful leave: Ben navigates away (real pagehide)
await guests[1].goto('about:blank');
await wait(3000);
for (const [i, p] of [[0, host], [1, guests[0]], [3, guests[2]]]) {
  const n = (await mp(p, (s) => s.players().length)), av = (await avatars(p)).length;
  check(`${names[i]} sees Ben leave at once (roster 3, avatars 2)`, n === 3 && av === 2, `roster ${n} avatars ${av}`);
}
check('server room shows 3 members', env.app.rooms.get(code)?.members.size === 3);
// same profile reopens the game in a new page of the SAME browser context and joins by code
const ben2 = await guests[1].context().newPage(); ben2.setDefaultTimeout(120000);
ben2.on('pageerror', (e) => errors.push('[ben2] ' + e.message));
await ben2.goto(`${env.base}/?debug=1&server=ws://127.0.0.1:${env.sport}/ws`);
await ben2.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 120000 });
ben2.svc = (n, fn, arg) => ben2.evaluate(({ n, src, arg }) => { const g = window.__emberwake; const t = [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; return new Function('s', 'g', 'a', `return (${src})(s, g, a)`)(t, g, arg); }, { n, src: fn.toString(), arg });
await joinViaUi(ben2, code);
await ben2.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 120000 });
await skipIntro(ben2); await wait(3500);
const all2 = [host, guests[0], guests[2], ben2];
for (const p of all2) check('after rejoin each player sees 4 players', (await mp(p, (s) => s.players().length)) === 4);
check('rejoined player received shared state (inventory wood=7)', (await ben2.svc('GameplayApi', (s) => s.inventory.count('wood'))) === 7);
check('rejoined player received missions + markers', (await modOf(ben2, (m) => m.missions().length)) > 0 && (await modOf(ben2, (m) => m.markers().length)) === 2);
// abrupt loss: Cleo's tab is killed without any goodbye
// simulate a hung/crashed client: it stops sending anything (no goodbye) and its server socket drops
await modOf(guests[2], (m) => { m.net.sendRaw = () => false; m.getSignaling().disconnect(); });
const t0 = Date.now(); let sawReconnecting = false, removedAt = 0;
while (Date.now() - t0 < 50000 && !removedAt) {
  await wait(1000);
  const rows = await mp(host, (s) => s.players().map((p) => [p.name]));
  const st = await modOf(host, (m) => m.net.list().find((x) => x.name === 'Cleo')?.state ?? 'gone');
  if (st === 'reconnecting') sawReconnecting = true;
  if (rows.length === 3 && st === 'gone') removedAt = Date.now() - t0;
}
check('abrupt loss (client goes silent, no goodbye): host marks Cleo reconnecting, then removes her within 50 s', sawReconnecting && removedAt > 0, `reconnecting seen=${sawReconnecting}, removed after ${removedAt} ms`);
await wait(1500);
check('abrupt loss: avatar removed on the remaining guests', (await avatars(guests[0])).length === 2);
// room capacity: a 5th player is refused while 3 (+ Ben) are in; fill back to 4 first
for (let i = 0; i < 20 && env.app.rooms.get(code).members.size > 3; i++) await wait(1000);
const dana = await newPage(env, 'Dana'); await joinViaUi(dana, code);
await dana.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 120000 });
const fifth = await newPage(env, 'Extra'); await joinViaUi(fifth, code); await wait(2500);
check('fifth player is refused (room full) and stays at the Arena-first startup screen', (await fifth.svc('game', (s) => s.phase)) === 'menu' && (await modOf(fifth, (m) => m.status)) !== 'connected');
console.log('errors:', errors.length, errors.slice(0, 4));
check('no console/page errors in four-player run', errors.length === 0);
await env.close();
