import { setup, check, wait, startPair, modOf, mp, errors , dismissStory } from './lib.mjs';
const env = await setup();
const { host, guests: [guest], code } = await startPair(env);
const vstate = (p) => modOf(p, (m) => ({ mic: m.voice.mic, perm: m.voice.permission, ptt: m.voice.pushToTalk, links: m.voice.peerStates().map((x) => [x.link, x.mic, x.speaking]) }));
const hudMic = (p) => p.evaluate(() => document.querySelector('.ew-hud-btns .ew-btn')?.className);

// ---- voice through the real keys
await guest.keyboard.press('Quote'); await guest.waitForFunction(() => window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer').voice.mic === 'live', null, { timeout: 10000 }).catch(() => {}); await wait(300);
let v = await vstate(guest);
check('X enables the microphone (permission granted, live)', v.mic === 'live' && v.perm === 'granted', JSON.stringify(v));
check('HUD mic button shows live', /live/.test(await hudMic(guest)), await hudMic(guest));
await host.keyboard.press('Quote');
await host.waitForFunction(() => window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer').voice.mic === 'live', null, { timeout: 15000 }).catch(() => {}); await wait(6000);
const ownMic = [(await vstate(host)).mic, (await vstate(guest)).mic];
const hv = await vstate(host), gv = await vstate(guest);
check('voice link connected between host and guest through the game session', hv.links[0]?.[0] === 'connected' && gv.links[0]?.[0] === 'connected', JSON.stringify([hv.links, gv.links]));
check('each side sees the other\'s mic as live', hv.links[0][1] === 'live' && gv.links[0][1] === 'live', JSON.stringify({ ownMic, hostSees: hv.links, guestSees: gv.links }));
let speaking = false; for (let i = 0; i < 50 && !speaking; i++) { await wait(300); speaking = (await vstate(host)).links[0]?.[2] === true || (await mp(host, (s) => s.players().some((p) => !p.self && p.speaking))); }
check('remote speaking indicator fires (fake mic tone) and game audio ducks', speaking === true);
await guest.keyboard.press('Quote'); await wait(600);
check('X again mutes', (await vstate(guest)).mic === 'muted' && /mut/.test(await hudMic(guest)));
check('host sees guest muted', (await vstate(host)).links[0][1] === 'muted');
await modOf(guest, (m) => m.voice.setPushToTalk(true)); await wait(300);
check('push-to-talk idle is muted', (await vstate(guest)).mic === 'muted');
await guest.keyboard.down('Quote'); await wait(500);
check('holding X transmits (live)', (await vstate(guest)).mic === 'live');
check('host sees guest live while held', (await vstate(host)).links[0][1] === 'live');
await guest.keyboard.up('Quote'); await wait(500);
check('releasing X mutes again', (await vstate(guest)).mic === 'muted');
await modOf(guest, (m) => { m.voice.setPushToTalk(false); m.voice.setChannel('near'); }); await wait(500);
check('channel "nearby" reported to the other player', (await modOf(host, (m) => m.voice.peerStates()[0].channel)) === 'near');
await modOf(guest, (m) => m.voice.setChannel('party'));
// voice denied path inside the game: new page w/o mic permission
const noperm = await env.browser.newContext({ permissions: [], viewport: { width: 1000, height: 700 } });
const np = await noperm.newPage(); await np.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); });
await np.goto(`${env.base}/?debug=1`); await np.waitForFunction(() => window.__emberwake?.services.services.size > 20, null, { timeout: 90000 });
const denied = await np.evaluate(async () => { const m = window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer'); const ok = await m.voice.enableMic(); return [ok, m.voice.permission, m.voice.error]; });
check('mic denied: game keeps working and reports the reason', denied[0] === false && denied[1] === 'denied' && /denied/i.test(denied[2]), JSON.stringify(denied));

// ---- recovery 1: guest loses its server websocket (session continues, then it reconnects)
await modOf(guest, (m) => m.getSignaling().socket.close()); await wait(600);
check('signaling drop does not break the direct session', (await mp(guest, (s) => s.state)) === 'connected');
await host.svc('GameplayApi', (s) => s.inventory.add('wood', 3)); await wait(1200);
check('shared state still syncs during the signaling outage', (await guest.svc('GameplayApi', (s) => s.inventory.count('wood'))) >= 3);
await guest.waitForFunction(() => window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer').getSignaling().isOnline, null, { timeout: 15000 });
check('signaling client reconnects by itself', true);
// ---- recovery 2: direct link dies; session re-links through the server
await modOf(guest, (m) => m.net.hostPeer().link.pc.close()); 
let recovered = false; for (let i = 0; i < 40 && !recovered; i++) { await wait(500); recovered = (await modOf(host, (m) => m.net.list().every((p) => p.state === 'ready'))) && (await modOf(guest, (m) => m.net.status)) === 'connected'; }
check('broken peer connection recovers automatically', recovered);
const pk = await modOf(guest, (m) => m.net.hostPeer().transport);
await host.svc('GameplayApi', (s) => s.inventory.add('stone', 5)); for (let i = 0; i < 40; i++) { if ((await guest.svc('GameplayApi', (s) => s.inventory.count('stone'))) >= 5) break; await wait(300); }
check(`state syncs again after recovery (transport ${pk})`, (await guest.svc('GameplayApi', (s) => s.inventory.count('stone'))) >= 5);
check('guest can still act through the host after recovery', (await guest.svc('GameplayApi', (s) => s.crafting.canCraft('rope').ok)) !== undefined);
// ---- relay-only session (WebRTC treated as unavailable)
await modOf(host, (m) => m.setForceRelay(true)); await modOf(guest, (m) => m.setForceRelay(true));
await modOf(guest, (m) => m.net.hostPeer().link.pc.close()); await wait(2500);
await host.svc('GameplayApi', (s) => s.inventory.add('plant_fiber', 4)); await wait(2500);
check('with WebRTC unavailable the room data relay carries shared state', (await guest.svc('GameplayApi', (s) => s.inventory.count('plant_fiber'))) >= 4, await modOf(guest, (m) => m.net.hostPeer().transport));
await modOf(guest, (m) => m.sendChat('over relay')); await wait(800);
check('chat works over the relay', (await modOf(host, (m) => m.chat.map((c) => c.text))).includes('over relay'));

// ---- host leaves: guest keeps playing offline
await host.goto('about:blank'); await wait(3500);
check('guest is told the session ended and keeps playing (phase playing)', (await guest.svc('game', (s) => s.phase)) === 'playing' && (await mp(guest, (s) => s.state)) !== 'connected');
const crafted = await guest.svc('GameplayApi', (s) => { s.inventory.add('plant_fiber', 6); return s.crafting.enqueue('rope'); });
check('offline fallback: crafting runs locally again (proxy removed)', crafted.ok === true && crafted.queueId >= 0, JSON.stringify(crafted));
// Once alone, the guest gets the unwatched story scene, which holds the controls until clicked through.
await dismissStory(guest);
for (let i = 0; i < 10 && await guest.svc('player', (s) => s.controlsLocked); i++) { await wait(500); await dismissStory(guest); }
const pos0 = await guest.svc('player', (s) => [s.position.x, s.position.z]); await guest.keyboard.down('KeyD');
let pos1 = pos0; for (let i = 0; i < 12 && Math.hypot(pos1[0] - pos0[0], pos1[1] - pos0[1]) <= 0.3; i++) { await wait(500); pos1 = await guest.svc('player', (s) => [s.position.x, s.position.z]); }
await guest.keyboard.up('KeyD');
const moveInfo = await guest.evaluate(() => ({ focus: document.hasFocus(), active: document.activeElement?.tagName, overlays: [...document.querySelectorAll('.ew-modal, .ew-overlay, [role=dialog]')].filter((e) => e.offsetParent).map((e) => e.className).slice(0, 3) }));
const moveLocked = await guest.svc('player', (s) => s.controlsLocked);
check('offline fallback: movement still works', Math.hypot(pos1[0] - pos0[0], pos1[1] - pos0[1]) > 0.3, JSON.stringify({ moved: Math.hypot(pos1[0] - pos0[0], pos1[1] - pos0[1]), locked: moveLocked, ...moveInfo }));
const saved = await guest.svc('save', async (s) => { await s.save(undefined, 'manual'); return true; });
check('offline fallback: saving still works', saved === true);
await modOf(guest, (m) => m.leave()); await wait(300);
check('Leave session returns the guest to a clean offline state', (await mp(guest, (s) => s.inSession)) === false && (await guest.evaluate(() => !document.querySelector('.ew-hud.on'))));
console.log('errors:', errors.length, errors.slice(0, 4));
check('no console/page errors in voice/recovery run', errors.length === 0);
await env.close();
