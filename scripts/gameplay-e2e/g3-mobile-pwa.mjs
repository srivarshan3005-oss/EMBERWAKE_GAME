// Mobile (touch emulation) + PWA/offline in real Chromium: layouts, CDP touch joystick/look, action buttons, orientation change, service worker, offline reload.
import { chromium, devices } from 'playwright';
import { check, wait, skipIntro } from '../coop-e2e/lib.mjs';
const base = (process.env.E2E_URL || 'http://localhost:4173').replace(/\/$/, '');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'allow' });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|WebGL|GPU stall|ReadPixels/i.test(m.text())) problems.push('console: ' + m.text().slice(0, 160)); });
const cdp = await ctx.newCDPSession(page);
const touch = (type, x, y, id = 1) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id }] });
const svc = (n, fn, a) => page.svc ? page.svc(n, fn, a) : page.evaluate(({ n, src, a }) => { const g = window.__emberwake; const t = [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; return new Function('s', 'g', 'a', `return (${src})(s, g, a)`)(t, g, a); }, { n, src: fn.toString(), a });
await page.goto(base + '/EMBERWAKE_GAME/?debug=1', { waitUntil: 'load' });
await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60000 });
await wait(1500);
const overflowX = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const inView = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }), sel);

// Arena lobby is the first mobile screen; Survival is one tap away.
check('mobile emulation is a touch device (touch controls will be created)', await page.evaluate(() => navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches));
check('portrait Arena lobby has no horizontal overflow', (await overflowX()) <= 1, `overflow ${await overflowX()}px at ${page.viewportSize().width}x${page.viewportSize().height}`);
const survival = page.getByRole('button', { name: /SURVIVAL MODE/ });
await survival.scrollIntoViewIfNeeded(); const lobbyBox = await survival.boundingBox();
check('SURVIVAL MODE button is visible and a usable tap target (>=40px)', lobbyBox && lobbyBox.x >= 0 && lobbyBox.x + lobbyBox.width <= page.viewportSize().width && lobbyBox.height >= 40, JSON.stringify(lobbyBox));
await survival.tap();
const deploy = page.getByRole('button', { name: /DEPLOY/ });
await deploy.scrollIntoViewIfNeeded();
check('Survival menu is reachable from the mobile lobby', await deploy.isVisible());
await deploy.tap();
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 60000 });
// phones skip the opening cinematic with the on-screen SKIP INTRO button
for (let i = 0; i < 20; i++) { const pt = await page.evaluate(() => { const el = [...document.querySelectorAll('.ew-cinema.active *')].reverse().find((e) => /SKIP INTRO/.test(e.textContent || '') && e.children.length === 0); if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; }); if (!pt) { if (i > 3) break; await wait(500); continue; } await page.touchscreen.tap(pt[0], pt[1]); await wait(500); }
check('the cinematic intro can be skipped by touch', (await svc('player', (s) => [...(s.locks ?? [])].includes('cinematic-intro'))) === false);
await wait(800);
// the Survival story cutscene is a tap-to-continue overlay on phones
for (let i = 0; i < 12; i++) { const pt = await page.evaluate(() => { const el = [...document.querySelectorAll('div')].find((d) => /tap to continue/.test(d.textContent || '') && getComputedStyle(d).position === 'absolute' && d.getBoundingClientRect().width > innerWidth * 0.9 && d.children.length); if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); if (!pt) break; await page.touchscreen.tap(pt[0], pt[1]); await wait(300); }
check('controls are unlocked after intro/story on the phone', (await svc('player', (s) => s.controlsLocked)) === false);
check('touch controls (.ew-touch, stick zone, action pad) exist in play', await page.evaluate(() => !!document.querySelector('.ew-touch') && !!document.querySelector('.ew-touch-zone--left') && !!document.querySelector('.ew-action-pad')));
const btnLabels = await page.$$eval('.ew-tbtn', (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => (b.getAttribute('aria-label') || b.textContent).trim()));
check('touch HUD buttons are visible', btnLabels.length >= 6, btnLabels.join(' | '));
check('all visible touch buttons are within the portrait viewport', (await inView('.ew-tbtn')).every(Boolean));
const small = await page.$$eval('.ew-tbtn', (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)).filter((n) => n < 30).length);
check('no touch button is smaller than 30px', small === 0, `${small} small`);

// joystick: floating stick in the left zone, driven by real CDP touch events
const vp = { width: 412, height: 839 };
const p0 = await svc('player', (s) => [s.position.x, s.position.z]);
await touch('touchStart', vp.width * 0.2, vp.height * 0.7); await touch('touchMove', vp.width * 0.2, vp.height * 0.7 - 50); await wait(1500); const mv = await svc('input', (s) => ({ x: s.move.x, y: s.move.y }));
await touch('touchEnd');
const p1 = await svc('player', (s) => [s.position.x, s.position.z]);
check('touch joystick drag produces movement input', Math.hypot(mv.x, mv.y) > 0.3, JSON.stringify(mv));
check('joystick moves the player in the world', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.5, `moved ${Math.hypot(p1[0] - p0[0], p1[1] - p0[1]).toFixed(2)}`);
await wait(400);
check('releasing the stick stops input', Math.hypot(...Object.values(await svc('input', (s) => ({ x: s.move.x, y: s.move.y })))) < 0.05);
// camera: drag in the right zone
const yaw0 = await svc('player', (s) => s.lookYaw);
await touch('touchStart', vp.width * 0.8, vp.height * 0.4, 2); for (let i = 1; i <= 6; i++) await touch('touchMove', vp.width * 0.8 + i * 25, vp.height * 0.4, 2); await touch('touchEnd'); await wait(400);
check('touch drag on the right side rotates the camera', Math.abs((await svc('player', (s) => s.lookYaw)) - yaw0) > 0.05, `${yaw0.toFixed(3)} -> ${(await svc('player', (s) => s.lookYaw)).toFixed(3)}`);
// action buttons call real gameplay actions
const tapBtn = async (re) => { const pt = await page.evaluate((src) => { const b = [...document.querySelectorAll('.ew-tbtn')].find((x) => new RegExp(src, 'i').test(x.getAttribute('aria-label') || x.textContent) && x.offsetParent !== null); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, re); if (!pt) return false; await touch('touchStart', pt[0], pt[1], 4); await touch('touchEnd'); return true; };
const y0 = await svc('player', (s) => s.position.y);
const jp = await page.evaluate(() => { const b = [...document.querySelectorAll('.ew-tbtn')].find((x) => /jump/i.test(x.getAttribute('aria-label') || x.textContent) && x.offsetParent !== null); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
const jumped = !!jp; let y1 = y0; if (jp) { await touch('touchStart', jp[0], jp[1], 3); for (let i = 0; i < 6; i++) { await wait(150); y1 = Math.max(y1, await svc('player', (s) => s.position.y)); } await touch('touchEnd'); }
check('JUMP button makes the player jump', jumped && y1 > y0 + 0.05, `${y0.toFixed(2)} -> ${y1.toFixed(2)}`);
await wait(1200);
const bagTapped = await tapBtn('inventory|bag');
await page.waitForFunction(() => /Inventory|INVENTORY/.test(document.body.innerText), null, { timeout: 5000 }).catch(() => {});
check('BAG button opens the inventory panel', bagTapped && await page.evaluate(() => /Inventory|INVENTORY/.test(document.body.innerText)));
const closePt = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^\s*Close\s*×/.test(x.textContent) && x.offsetParent !== null); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]; });
check('the open panel shows a Close control that is a usable touch target', !!closePt && closePt[2] >= 40 && closePt[3] >= 40, JSON.stringify(closePt));
if (closePt) await page.touchscreen.tap(closePt[0], closePt[1]);
await page.waitForFunction(() => ![...document.querySelectorAll('button')].some((x) => /^\s*Close\s*×/.test(x.textContent) && x.offsetParent !== null), null, { timeout: 8000 }).catch(() => {});
check('tapping Close dismisses the panel', !(await page.evaluate(() => [...document.querySelectorAll('button')].some((x) => /^\s*Close\s*×/.test(x.textContent) && x.offsetParent !== null))));
check('gameplay input is re-enabled after closing a panel by touch', (await svc('input', (s) => s.gameplayEnabled)) === true, `gameplayEnabled=${await svc('input', (s) => s.gameplayEnabled)} flow=${await svc('flow', (s) => s.state)} touchPadVisible=${await page.evaluate(() => getComputedStyle(document.querySelector('.ew-touch')).display)}`);
await tapBtn('^pause game$'); await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'flow')?.[1]?.state === 'paused', null, { timeout: 8000 }).catch(() => {});
const st = await svc('flow', (s) => s.state);
check('PAUSE button pauses the game flow', ['paused'].includes(st) || (await page.evaluate(() => /PAUSED|Resume/i.test(document.body.innerText))), st);

// landscape
const setVp = async (width, height) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2.625, mobile: true }); await wait(1200); };
await setVp(915, 412);
check('landscape: no horizontal overflow', (await overflowX()) <= 1, `${await overflowX()}px`);
check('landscape: all visible touch buttons stay inside the viewport', (await inView('.ew-tbtn')).every(Boolean));
const overlap = await page.evaluate(() => { const rs = [...document.querySelectorAll('.ew-tbtn')].filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect()); let n = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], b = rs[j]; if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) n++; } return n; });
check('landscape: touch buttons do not overlap each other', overlap === 0, `${overlap} overlapping pairs`);
await setVp(412, 915);
check('rotating back to portrait keeps the layout valid', (await overflowX()) <= 1 && (await inView('.ew-tbtn')).every(Boolean));

// PWA
const pwa = await page.evaluate(async () => { const link = document.querySelector('link[rel=manifest]')?.href; const m = link ? await (await fetch(link)).json() : null; const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null; return { link: !!link, name: m?.name, display: m?.display, icons: m?.icons?.length, start: m?.start_url, sw: !!reg, active: reg?.active?.state }; });
check('web manifest is linked and valid (name, standalone display, icons)', pwa.link && !!pwa.name && /standalone|fullscreen/.test(pwa.display) && pwa.icons >= 2, JSON.stringify(pwa));
const ready = await page.evaluate(async () => { try { await Promise.race([navigator.serviceWorker.ready, new Promise((_, r) => setTimeout(r, 20000))]); return true; } catch { return false; } });
check('service worker registers and activates', ready === true);
await wait(4000);
await ctx.setOffline(true);
let offlineOk = false; let offlineDetail = '';
try {
  await page.goto(base + '/EMBERWAKE_GAME/?debug=1', { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 30000 });
  await page.locator('.ar-lobby').waitFor({ state: 'visible', timeout: 30000 });
  await page.getByRole('button', { name: /SURVIVAL MODE/ }).tap();
  await page.getByRole('button', { name: /DEPLOY/ }).waitFor({ state: 'visible', timeout: 15000 });
  offlineOk = true;
} catch (e) { offlineDetail = String(e.message).slice(0, 200); }
check('OFFLINE reload boots the game from the service-worker cache and responds to a tap', offlineOk, offlineDetail);
await ctx.setOffline(false);
check('no uncaught page errors on mobile', problems.length === 0, problems.slice(0, 4).join(' || '));
await browser.close();
