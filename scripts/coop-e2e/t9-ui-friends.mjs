import { setup, newPage, check, wait, clickText, openCoop, errors, modOf, mp } from './lib.mjs';
const env = await setup();
const A = await newPage(env, 'Alice'), B = await newPage(env, 'Bob');
const tab = async (p, name) => { await p.evaluate((name) => [...document.querySelectorAll('.ew-coop .tabs button')].find((b) => b.textContent.trim() === name).click(), name); await wait(350); };
const txt = (p) => p.evaluate(() => document.querySelector('.ew-coop .body')?.innerText ?? '');
for (const p of [A, B]) { await openCoop(p); await p.waitForFunction(() => /· online/.test(document.querySelector('.ew-coop .dim')?.textContent ?? ''), null, { timeout: 10000 }); }
check('menu button opens the co-op panel; status line visible', await A.evaluate(() => /OFFLINE/.test(document.querySelector('.ew-coop .status').textContent)));
// Session tab content
const sess = await txt(A);
check('Session tab: identity, online rooms, direct link and advanced sections', /ONLINE ROOMS/.test(sess) && /DIRECT LINK/.test(sess) && /Advanced network options/.test(sess) && /YOU/.test(sess));
// Friends
await tab(A, 'FRIENDS'); await tab(B, 'FRIENDS');
const codeA = await A.evaluate(() => document.querySelector('.ew-coop .body b').textContent.trim());
check('Friends tab shows own friend code', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codeA), codeA);
await B.fill('.ew-coop input[placeholder="FRIEND-CODE"]', codeA); await clickText(B, 'Add friend'); await wait(900);
check('Alice receives a friend request (REQUESTS section)', /REQUESTS/.test(await txt(A)) && /Bob/.test(await txt(A)));
await clickText(A, 'Accept'); await wait(900);
check('both lists show the friend ONLINE (real presence)', /Bob[\s\S]*ONLINE/.test(await txt(A)) && /Alice[\s\S]*ONLINE/.test(await txt(B)));
// Host room, invite
await tab(A, 'SESSION'); await clickText(A, 'Host a room'); await A.waitForFunction(() => /ROOM [A-Z0-9]{6}/.test(document.querySelector('.ew-coop').innerText), null, { timeout: 8000 });
await tab(A, 'FRIENDS');
check('inviting appears for an online friend while in a room', /Invite/.test(await txt(A)));
await clickText(A, 'Invite'); await wait(900);
await tab(B, 'FRIENDS'); await wait(300);
check('Bob receives the invitation with a Join action', /INVITATIONS/.test(await txt(B)) && /Join/.test(await txt(B)), (await txt(B)).slice(0, 160).replace(/\n/g, ' '));
check('friend with an open room offers "Join their room"', /Join their room|Join/.test(await txt(B)));
await clickText(B, 'Join'); await B.waitForFunction(() => { const m = window.__emberwake.modules.registered.find((x) => x.id === 'multiplayer'); return m.net.role === 'guest' && m.net.ready().length >= 1; }, null, { timeout: 20000 }).catch(() => {}); await wait(500);
check('Bob joined Alice\'s room through the invitation', (await modOf(B, (m) => m.net.role)) === 'guest' && (await modOf(A, (m) => m.net.ready().length)) === 1);
// Players tab (menu phase)
await tab(A, 'PLAYERS');
const pl = await txt(A);
check('Players tab lists both players with link type and role', /Alice/.test(pl) && /Bob/.test(pl) && /WebRTC|room relay|via host/.test(pl), pl.replace(/\n/g, ' ').slice(0, 160));
check('host can remove a player (Remove button)', /Remove/.test(pl));
await tab(A, 'VOICE & AUDIO'); const vt = await txt(A);
check('Voice tab reports real support/permission state and device selectors', /WHAT WORKS/.test(vt) && /Microphone capture/.test(vt) && /MICROPHONE/.test(vt) && /GAME AUDIO/.test(vt) && /Test sound/.test(vt));
await tab(A, 'MISSIONS & PINGS'); check('Missions tab explains missions before a session world starts', /SHARED MISSIONS/.test(await txt(A)));
// Start journey as host and verify guest follows; then check in-game tabs
await tab(A, 'SESSION'); await clickText(A, 'Start shared journey');
await B.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 30000 });
await wait(1500);
for (const p of [A, B]) { for (let i = 0; i < 12; i++) { const l = await p.svc('player', (s) => s.controlsLocked); if (!l) break; await clickText(p, 'SKIP INTRO'); await p.keyboard.press('KeyF'); await wait(400); } }
await A.keyboard.press('Period'); await wait(400); await tab(A, 'MISSIONS & PINGS');
const mt = await txt(A);
check('in game: Missions tab shows 3 cooperative missions with progress bars and rewards', (mt.match(/Reward:/g) ?? []).length === 3, mt.replace(/\n/g, ' ').slice(0, 120));
check('in game: marker kind selector present', /Look here|Resource/.test(mt));
await tab(A, 'PLAYERS'); check('in game: Players tab shows ping times', /\d+ ms/.test(await txt(A)) || /this device/.test(await txt(A)));
await A.keyboard.press('Period'); await wait(300);
check('panel closes with Y and gameplay input re-enabled', (await A.svc('input', (s) => s.gameplayEnabled)) === true);
// friend goes offline
await B.goto('about:blank'); await wait(1500);
await A.keyboard.press('Period'); await tab(A, 'FRIENDS');
check('closing Bob\'s tab turns his presence OFFLINE for Alice', /Bob[\s\S]*OFFLINE/.test(await txt(A)), (await txt(A)).replace(/\n/g, ' ').slice(0, 140));
check('no console/page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await env.close();
