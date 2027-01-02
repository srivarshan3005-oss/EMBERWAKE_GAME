import { setup, check, wait, startPair, modOf, avatars, mp, errors } from './lib.mjs';
const env = await setup();
const { host, guests: [guest] } = await startPair(env);
const pos = (p) => p.svc('player', (s) => ({ x: s.position.x, z: s.position.z }));

/** Wait for something that travels over the network; logs how long it took, so "late" and "lost" differ. */
const arrives = async (label, fn) => { const from = Date.now(); while (Date.now() - from < 10000) { if (await fn()) { console.log(`arrived: ${label} after ${Date.now() - from} ms`); return true; } await wait(250); } console.log(`never arrived: ${label}`); return false; };
const near = async (viewer, subject) => { const p = await pos(subject), a = await avatars(viewer); return a.length === 1 && a[0].vis && Math.hypot(a[0].x - p.x, a[0].z - p.z) < 3; };
// S1 positions
await host.svc('player', (s, g, a) => s.teleportTo(s.position.x + 30, s.position.z + 5));
await wait(900);
await arrives('host position', () => near(guest, host));
const hp = await pos(host), gAv = await avatars(guest);
check('guest sees host avatar at host position', gAv.length === 1 && Math.hypot(gAv[0].x - hp.x, gAv[0].z - hp.z) < 3, JSON.stringify([hp, gAv]));
await guest.svc('player', (s) => s.teleportTo(s.position.x - 20, s.position.z + 12));
await wait(900);
await arrives('guest position', () => near(host, guest));
const gp = await pos(guest), hAv = await avatars(host);
check('host sees guest avatar at guest position', hAv.length === 1 && Math.hypot(hAv[0].x - gp.x, hAv[0].z - gp.z) < 3, JSON.stringify([gp, hAv]));

// S2 chat through the real keyboard UI
await guest.keyboard.press('Enter'); await wait(250);
check('Enter opens chat box on guest', await guest.evaluate(() => document.querySelector('.ew-chat-box.on') !== null));
const before = await pos(guest);
await guest.keyboard.type('hello host wasd'); await wait(100);
check('typing in chat does not move the player or trigger keybinds', Math.hypot((await pos(guest)).x - before.x, (await pos(guest)).z - before.z) < 0.3);
await guest.keyboard.press('Enter'); await wait(600);
const hostChat = await mp(host, (s) => s.sendChat ? 1 : 0) && await modOf(host, (m) => m.chat.map((c) => `${c.name}: ${c.text}`));
const guestChat = await modOf(guest, (m) => m.chat.map((c) => `${c.name}: ${c.text}`));
check('host received guest chat', hostChat.includes('Guesty: hello host wasd'), JSON.stringify(hostChat));
check('guest sees own chat echoed by host', guestChat.includes('Guesty: hello host wasd'));
check('chat shown in host HUD', (await host.evaluate(() => document.querySelector('.ew-chat')?.innerText ?? '')).includes('hello host wasd'));
check('chat input closes after send', await guest.evaluate(() => document.querySelector('.ew-chat-box.on') === null));
await host.evaluate(() => 0); await host.keyboard.press('Enter'); await host.waitForFunction(() => document.querySelector('.ew-chat-box.on') !== null, null, { timeout: 5000 }); await host.keyboard.type('welcome'); await host.keyboard.press('Enter'); await wait(500);
await arrives('host chat', async () => (await modOf(guest, (m) => m.chat.map((c) => c.text))).includes('welcome'));
check('guest received host chat', (await modOf(guest, (m) => m.chat.map((c) => c.text))).includes('welcome'));
// rate limit / sanitising
await modOf(guest, (m) => { for (let i = 0; i < 12; i++) m.sendChat(`spam ${i} <script>`); });
await wait(600);
const hostLog = await modOf(host, (m) => m.chat.map((c) => c.text));
check('chat flood is rate-limited by the host (<=6 per 5s) and sanitised', hostLog.filter((t) => t.startsWith('spam')).length <= 6 && !hostLog.some((t) => t.includes('<')), String(hostLog.filter((t) => t.startsWith('spam')).length));

// S3 pings
await guest.keyboard.press('Slash'); await wait(700);
const hm = await modOf(host, (m) => m.markers()), gm = await modOf(guest, (m) => m.markers());
check('guest ping (Z) becomes a shared marker on host and guest', hm.length === 1 && gm.length === 1 && hm[0].ownerName === 'Guesty', JSON.stringify(hm.map((m) => [m.kind, m.label])));
const sceneMarkers = async (p) => p.evaluate(() => window.__emberwake.scene.children.find((c) => c.name === 'emberwake-coop-markers')?.children.length ?? -1);
check('marker is rendered in both scenes', (await sceneMarkers(host)) === 1 && (await sceneMarkers(guest)) === 1);
await host.keyboard.press('Slash'); await guest.waitForFunction(() => window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer').markers().length === 2, null, { timeout: 5000 }).catch(() => {});
await arrives('host ping', async () => (await modOf(guest, (m) => m.markers())).length === 2);
check('host ping appears for guest too', (await modOf(guest, (m) => m.markers())).length === 2);
await guest.evaluate(() => 0);
await modOf(guest, (m) => { const other = m.markers().find((x) => x.ownerName !== 'Guesty'); m.removeMarker(other.id); }); await wait(500);
check('guest cannot remove another player\'s marker', (await modOf(host, (m) => m.markers())).length === 2);
console.log('errors:', errors.length, errors.slice(0, 3));
await env.close();
