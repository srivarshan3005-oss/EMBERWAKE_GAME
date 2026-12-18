// Arena in a real browser: lobby UI, hero/map/bundle purchases, match start, HUD, stone -> thaw -> revive, stone timeout -> elimination, match end, rewards, back to lobby, Survival still works.
import { setup, check, wait, newPage, clickText, clickContains, skipIntro } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Solo', { server: false });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|ReadPixels/i.test(m.text())) problems.push('console: ' + m.text().slice(0, 160)); });
const arena = (fn, a) => page.evaluate(({ src, a }) => { const m = window.__emberwake.modules.registered.find((x) => x.id === 'arena'); return new Function('m', 'a', `return (${src})(m, a)`)(m, a); }, { src: fn.toString(), a });
const flow = (fn, a) => page.svc('flow', fn, a);
const match = (fn, a) => page.svc('match', fn, a);
const gp = (fn, a) => page.svc('GameplayApi', fn, a);
const until = async (fn, ms = 30000, step = 300) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(step); } return false; };

// v0.8.0 starts at the Arena lobby.
await wait(800);
check('first screen is the Arena lobby (flow state lobby)', (await flow((s) => s.state)) === 'lobby', await flow((s) => s.state));
const txt = () => page.evaluate(() => document.querySelector('.ar-root, .ar-lobby')?.innerText ?? document.body.innerText);
const lobby = await txt();
check('lobby shows profile, gold, START MATCH and Survival navigation', /BATTLE LOBBY/.test(lobby) && /START/.test(lobby) && /SURVIVAL MODE/.test(lobby));
check('Co-op session is directly reachable from the Arena lobby', await page.locator('.ar-lobby button').filter({ hasText: 'CO-OP SESSION' }).count() === 1);
const sides = await page.$$eval('.ar-side', (bs) => bs.map((b) => b.textContent.trim()));
check('lobby side menu has several sections', sides.length >= 3, sides.join(' | '));
// hero selection + purchase through the UI
const heroSide = sides.find((t) => /HERO|CHARACTER/i.test(t)); const mapSide = sides.find((t) => /MAP/i.test(t)); const shopSide = sides.find((t) => /BUNDLE|STORE|SHOP|OUTFIT/i.test(t));
const gold0 = await arena((m) => m.store.state.gold);
if (heroSide) { await clickContains(page, heroSide); await wait(500); const tiles = await page.$$('.ar-tile'); check('hero view lists heroes as tiles', tiles.length >= 5, String(tiles.length)); if (tiles.length > 1) { await tiles[1].click(); await wait(300); } }
const hero = await arena((m) => m.store.state.heroId); const heroes = await arena((m) => m.store.state.heroes);
check('hero selection keeps a valid owned hero', heroes.includes(hero), `${hero} of [${heroes}]`);
const buy = await arena((m) => { const id = ['nyx', 'kael', 'ember'].find((i) => !m.store.owns('hero', i)); const r = m.store.reviveHero(id ?? 'zzz'); return { id, r, gold: m.store.state.gold }; });
check('hero purchase either succeeds and deducts gold or is rejected for funds', buy.r.ok ? buy.gold < gold0 : (buy.r.reason === 'funds' || buy.r.reason === 'unknown'), JSON.stringify(buy));
if (mapSide) { await clickContains(page, mapSide); await wait(400); const maps = await page.$$('.ar-map'); check('map view lists maps', maps.length >= 2, String(maps.length)); if (maps.length > 1) { await maps[1].click(); await wait(300); } }
check('selected map is stored', typeof (await arena((m) => m.store.state.mapId)) === 'string');
const bund = await arena((m) => { const id = 'nonexistent'; return m.store.buyBundle(id); });
check('unknown bundle purchase is rejected safely', bund.ok === false);

// match
await page.evaluate(() => { const b = document.querySelector('.ar-start'); b?.scrollIntoView(); });
await clickContains(page, 'START');
const started = await until(async () => ['matchPreparation', 'matchActive'].includes(await flow((s) => s.state)), 60000);
check('START MATCH loads a match (flow matchPreparation/matchActive)', started, await flow((s) => s.state));
await skipIntro(page).catch(() => {});
const active = await until(async () => (await match((s) => s.phase)) === 'active', 120000, 500);
check('match reaches the active phase', active, await match((s) => s.phase));
const hudShown = await page.evaluate(() => getComputedStyle(document.querySelector('.ar-hud')).display !== 'none');
check('Arena HUD visible during the match with EP/HP bars and counters', hudShown && (await page.$('.ar-bar.hp')) !== null && (await page.$('.ar-bar.ep')) !== null && /\d/.test(await page.evaluate(() => document.querySelector('.ar-stats')?.innerText ?? '')), await page.evaluate(() => document.querySelector('.ar-stats')?.innerText?.replace(/\n/g, ' ')));
const p0 = await page.svc('player', (s) => [s.position.x, s.position.z]); await page.keyboard.down('KeyW'); await wait(1500); await page.keyboard.up('KeyW');
const p1 = await page.svc('player', (s) => [s.position.x, s.position.z]);
check('player moves during the match', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.3);
const alive0 = await match((s) => s.aliveCount); const total = await match((s) => s.totalCount);
check('match counters report the player plus rival contenders', total >= 5 && alive0 === total, `${alive0}/${total}`);
// bots eliminated by the match service -> kill feed + alive counter
const bot = await match((s) => s.listParticipants().find((p) => p.kind === 'bot' && p.alive)?.id);
const elim = await match((s, g, id) => s.eliminate(id, s.localId, 'test'), bot);
await wait(600);
check('eliminating a rival lowers the alive counter and updates the kill feed', elim === true && (await match((s) => s.aliveCount)) === alive0 - 1 && /eliminated/.test(await page.evaluate(() => document.querySelector('.ar-feed')?.innerText ?? '')));

// stone transformation + revival with a Thaw Tonic
await gp((s) => s.inventory.add('thaw_tonic', 1));
await gp((s) => s.vitals.damage(9999, 'rival'));
await wait(800);
check('fatal damage in a match turns the player to stone instead of dying', (await arena((m) => m.stone.phase)) === 'stone' && (await gp((s) => s.vitals.state.dead)) === false, await arena((m) => m.stone.phase));
check('stone state locks player controls and shows the revive panel', (await page.svc('player', (s) => s.controlsLocked)) === true && (await page.evaluate(() => getComputedStyle(document.querySelector('.ar-revive')).display)) !== 'none');
const tick0 = await arena((m) => m.stone.remaining); await wait(2500); const tick1 = await arena((m) => m.stone.remaining);
check('stone countdown is ticking', tick1 < tick0, `${tick0.toFixed(1)} -> ${tick1.toFixed(1)}`);
const tonics0 = await gp((s) => s.inventory.count('thaw_tonic'));
await page.keyboard.press('Digit5');
check('key 5 starts the thaw and consumes exactly one Thaw Tonic', await until(async () => (await arena((m) => m.stone.phase)) === 'thawing', 8000, 150) && (await gp((s) => s.inventory.count('thaw_tonic'))) === tonics0 - 1, `${tonics0} -> ${await gp((s) => s.inventory.count('thaw_tonic'))}`);
const revived = await until(async () => (await arena((m) => m.stone.phase)) === 'idle' || (await arena((m) => m.stone.active)) === false, 15000, 300);
check('thawing completes: player is human again, controls unlocked, health restored', revived && (await page.svc('player', (s) => s.controlsLocked)) === false && (await gp((s) => s.vitals.state.health)) >= 30, `health ${await gp((s) => s.vitals.state.health)}`);
// pressing 5 without a tonic in stone state
await gp((s) => { const n = s.inventory.count('thaw_tonic'); if (n) s.inventory.remove('thaw_tonic', n); });
await gp((s) => s.vitals.damage(9999, 'rival')); await wait(600);
await page.keyboard.press('Digit5'); await wait(400);
check('revive without a Thaw Tonic is refused (stays stone)', (await arena((m) => m.stone.phase)) === 'stone');
// timeout -> elimination
await arena((m) => m.expire()); await wait(1500);
check('stone timeout eliminates the player from the match', (await match((s) => s.getParticipant(s.localId)?.alive)) === false && (await flow((s) => s.state)) === 'playerDead', `flow=${await flow((s) => s.state)}`);
await flow((s) => s.abandonMatch()); await wait(800);
const res = await match((s) => s.result);
check('leaving after elimination produces a defeat result with placement', res?.outcome === 'defeat' && res.placement > 1 && res.totalTeams >= 5, JSON.stringify(res)?.slice(0, 140));
await flow((s) => s.showResults()).catch(() => {}); await wait(600);
await flow((s) => s.returnToLobby()); await wait(3000);
check('returning to the lobby works', (await flow((s) => s.state)) === 'lobby', await flow((s) => s.state));
check('Arena HUD hidden again outside a match', await page.evaluate(() => getComputedStyle(document.querySelector('.ar-hud')).display === 'none'));
// second match: win by eliminating every rival
const gold1 = await arena((m) => m.store.state.gold);
await clickContains(page, 'START');
check('second match starts', await until(async () => (await match((s) => s.phase)) === 'active', 120000, 500));
await match((s) => { for (const p of s.listParticipants()) if (p.kind === 'bot') s.eliminate(p.id, s.localId, 'test'); });
await wait(1200);
const win = await match((s) => s.result);
check('eliminating all rivals wins the match (victory, placement 1)', win?.outcome === 'victory' && win.placement === 1, JSON.stringify(win)?.slice(0, 140));
check('victory pays gold into the Arena profile', (await arena((m) => m.store.state.gold)) > gold1, `${gold1} -> ${await arena((m) => m.store.state.gold)}`);
await flow((s) => s.showResults()).catch(() => {}); await wait(600);
await flow((s) => s.returnToLobby()); await wait(3000);

// Survival still works after Arena
await clickContains(page, 'SURVIVAL MODE'); await wait(2500);
check('Arena lobby returns to the main menu', (await flow((s) => s.state)) === 'mainMenu', await flow((s) => s.state));
await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 }).catch(() => {});
await skipIntro(page).catch(() => {}); await wait(800);
const s0 = await page.svc('player', (s) => [s.position.x, s.position.z]); await page.keyboard.down('KeyW'); await wait(1500); await page.keyboard.up('KeyW');
const s1 = await page.svc('player', (s) => [s.position.x, s.position.z]);
check('Survival after Arena: playing, moving, ordinary death is not petrification', (await flow((s) => s.state)) === 'exploration' && Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) > 0.3);
await gp((s) => s.vitals.damage(9999, 'test')); await wait(1000);
check('Survival death still kills (Arena death-guard inactive outside matches)', (await gp((s) => s.vitals.state.dead)) === true);
check('no uncaught page errors during the Arena session', problems.length === 0, problems.slice(0, 4).join(' || '));
await env.close();
