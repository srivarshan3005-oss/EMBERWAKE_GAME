import { setup, newPage, check, wait, clickText, openCoop, errors, modOf, mp, startPair, skipIntro } from './lib.mjs';
const env = await setup({ withServer: false });
// ---- Direct link through the real UI (no server at all)
const H = await newPage(env, 'DirectHost', { server: false }), G = await newPage(env, 'DirectGuest', { server: false });
await openCoop(H); await openCoop(G);
await wait(6000);
check('with no server running the panel reports it, stops retrying, and direct link remains available', /Could not reach|not connected/.test(await H.evaluate(() => document.querySelector('.ew-coop .dim').textContent)), await H.evaluate(() => document.querySelector('.ew-coop .dim').textContent));
errors.length = 0;
await clickText(H, 'Create host invitation');
await H.waitForFunction(() => document.querySelector('.ew-coop textarea[placeholder="Host invitation appears here"]').value.length > 100, null, { timeout: 25000 });
const offer = await H.evaluate(() => document.querySelector('.ew-coop textarea[placeholder="Host invitation appears here"]').value);
check('host invitation text generated (real SDP, no server)', offer.length > 100, `${offer.length} chars`);
await G.fill('.ew-coop textarea[placeholder="Paste the host invitation here"]', offer);
await clickText(G, 'Join with host invitation');
await G.waitForFunction(() => document.querySelector('.ew-coop textarea[placeholder="Guest answer appears here"]').value.length > 100, null, { timeout: 25000 });
const answer = await G.evaluate(() => document.querySelector('.ew-coop textarea[placeholder="Guest answer appears here"]').value);
await H.fill('.ew-coop textarea[placeholder="Paste the guest answer here"]', answer);
await clickText(H, 'Apply guest answer');
await H.waitForFunction(() => document.querySelector('.ew-coop .status').textContent.startsWith('CONNECTED'), null, { timeout: 25000 });
check('direct link connects host and guest', true, await H.evaluate(() => document.querySelector('.ew-coop .status').textContent));
await clickText(H, 'Start shared journey');
await G.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
await skipIntro(H); await skipIntro(G); await wait(1500);
check('direct-link guest follows the host into the shared world', (await mp(G, (s) => s.players().length)) === 2 && (await mp(H, (s) => s.players().length)) === 2);
await H.svc('GameplayApi', (s) => s.inventory.add('wood', 5)); await wait(1500);
check('direct-link shared state replicates', (await G.svc('GameplayApi', (s) => s.inventory.count('wood'))) === 5);
await modOf(G, (m) => m.sendChat('direct hello')); await wait(500);
check('direct-link chat works', (await modOf(H, (m) => m.chat.map((c) => c.text))).includes('direct hello'));
// host removes guest through the UI
await H.keyboard.press('Period'); await wait(300);
await H.evaluate(() => [...document.querySelectorAll('.ew-coop .tabs button')].find((b) => b.textContent.trim() === 'PLAYERS').click()); await wait(300);
await clickText(H, 'Remove'); await wait(1500);
check('host "Remove" kicks the guest (guest session ended, keeps playing offline)', (await mp(G, (s) => s.inSession)) === false && (await G.svc('game', (s) => s.phase)) === 'playing');
check('host roster back to 1', (await mp(H, (s) => s.players().length)) === 1);
const refused = errors.filter((e) => !/ERR_CONNECTION_REFUSED/.test(e));
check('direct-link run has no errors other than the refused default-server probe', refused.length === 0, refused.join(' | ').slice(0, 200));
errors.length = 0;
await env.close();

// ---- Kicked player cannot rejoin (online room mode)
const env2 = await setup();
const { host, guests: [guest], code } = await startPair(env2);
await host.keyboard.press('Period'); await wait(300);
await host.evaluate(() => [...document.querySelectorAll('.ew-coop .tabs button')].find((b) => b.textContent.trim() === 'PLAYERS').click()); await wait(300);
await clickText(host, 'Remove'); await wait(1500);
check('online: kicked guest is out of the session', (await mp(guest, (s) => s.inSession)) === false);
check('online: server room back to 1 member and the guest is banned from it', env2.app.rooms.get(code).members.size === 1 && env2.app.rooms.get(code).banned.size === 1);
check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await env2.close();
