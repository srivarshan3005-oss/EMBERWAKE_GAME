// Shared helpers for the cooperative end-to-end scenarios. They drive REAL game pages in Chromium through the
// real UI (buttons, keys) and read state through the debug handle exposed by `?debug=1`.
//   E2E_URL   base URL of a served game build (required), e.g. http://localhost:4173 from `vite preview`
//   Chromium + `playwright` must be installed:  npm i -D playwright && npx playwright install chromium
import { createEmberwakeServer } from '../../server/lib/server.mjs';
let pw;
try { pw = await import('playwright'); } catch { console.error('The `playwright` package is required for the co-op end-to-end tests: npm i -D playwright && npx playwright install chromium'); process.exit(2); }
export const chromium = pw.chromium;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const results = [];
// Any failed check makes the process exit non-zero, so CI and `node tNN.mjs` can catch regressions.
process.on('exit', (code) => { if (code === 0 && results.some((r) => !r.ok)) process.exitCode = 1; });
export function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); }
export async function setup({ withServer = true } = {}) {
  const base = (process.env.E2E_URL ?? '').replace(/\/$/, '');
  if (!base) { console.error('Set E2E_URL to a served build of the game, e.g. E2E_URL=http://localhost:4173 (see docs/multiplayer/COOP.md).'); process.exit(2); }
  const app = withServer ? createEmberwakeServer({ port: 0, host: '127.0.0.1', dataDir: null, resumeGraceMs: 8000, hostGraceMs: 8000 }) : null;
  const sport = app ? await app.listen() : 0;
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined, args: [...(process.env.E2E_EXTRA_ARGS ? process.env.E2E_EXTRA_ARGS.split(' ') : []), '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  return { base, app, sport, browser, async close() { await browser.close(); await app?.close(); } };
}
export const errors = [];
export async function newPage(env, name, { server = true, query = '' } = {}) {
  const ctx = await env.browser.newContext({ permissions: ['microphone'], viewport: { width: Number(process.env.E2E_VW || 1280), height: Number(process.env.E2E_VH || 800) } });
  const page = await ctx.newPage(); page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => { errors.push(`[${name}] pageerror ${e.message}`); console.log(`[${name}] pageerror`, e.message.slice(0, 300)); });
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(`[${name}] ${m.text()}`); console.log(`[${name}] console.error`, m.text().slice(0, 300)); } });
  await page.addInitScript(({ name }) => { try { localStorage.setItem('emberwake.profile.name', name); } catch {} }, { name });
  const srvQ = server && env.sport ? `&server=ws://127.0.0.1:${env.sport}/ws` : '';
  await page.goto(`${env.base}/?debug=1${srvQ}${query}`);
  await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60000 });
  page.svc = (n, fn, arg) => page.evaluate(({ n, src, arg }) => { const g = window.__emberwake; const t = [...g.services.services.entries()].find(([k]) => k.name === n)?.[1]; return new Function('s', 'g', 'a', `return (${src})(s, g, a)`)(t, g, arg); }, { n, src: fn.toString(), arg });
  return page;
}
export const clickText = (page, text) => page.evaluate((text) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(text) && x.offsetParent !== null); if (!b) return false; b.click(); return true; }, text);
export const phase = (page) => page.svc('game', (s) => s.phase);
export async function openCoop(page) {
  const alreadyOpen = await page.evaluate(() => document.querySelector('.ew-coop.open') !== null);
  if (!alreadyOpen) {
    const clicked = await page.evaluate(() => {
      const visible = (b) => b.offsetParent !== null && !b.disabled;
      const buttons = [...document.querySelectorAll('button')].filter(visible);
      // Arena lobby is the first screen in v0.8.0; the Survival menu remains available as a secondary entry.
      const target = buttons.find((b) => /CO-OP SESSION/i.test(b.textContent ?? ''))
        ?? buttons.find((b) => /CO-OP/i.test(b.textContent ?? ''));
      if (!target) return false;
      target.click();
      return true;
    });
    if (!clicked) throw new Error('No visible Co-op entry point was found in the current screen.');
  }
  await page.waitForFunction(() => document.querySelector('.ew-coop.open') !== null);
}
export async function waitSignaling(page) { await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].some(([k]) => k.name === 'MultiplayerService') && document.body.innerText.includes('· connected') || document.body.innerText.includes('connected · you are') || document.body.innerText.includes('online'), null, { timeout: 10000 }).catch(() => {}); }
export const mp = (page, fn, arg) => page.svc('MultiplayerService', fn, arg);
export async function hostViaUi(env, host) {
  await openCoop(host);
  await host.waitForFunction(() => /· online/.test(document.querySelector('.ew-coop .dim')?.textContent ?? ''), null, { timeout: 10000 });
  await clickText(host, 'Host a room');
  await host.waitForFunction(() => /ROOM [A-Z0-9]{6}/.test(document.querySelector('.ew-coop')?.innerText ?? ''), null, { timeout: 8000 });
  const code = await host.evaluate(() => /ROOM ([A-Z0-9]{6})/.exec(document.querySelector('.ew-coop').innerText)[1]);
  return code;
}
export async function joinViaUi(guest, code) {
  await openCoop(guest);
  await guest.waitForFunction(() => /· online/.test(document.querySelector('.ew-coop .dim')?.textContent ?? ''), null, { timeout: 120000 });
  await guest.fill('.ew-coop input[placeholder="ROOM CODE"]', code);
  await clickText(guest, 'Join room');
}
export async function startPair(env, names = ['Hosty', 'Guesty']) {
  const host = await newPage(env, names[0]);
  const code = await hostViaUi(env, host);
  await clickText(host, 'Start shared journey');
  await host.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 20000 });
  const guests = [];
  for (const n of names.slice(1)) {
    const g = await newPage(env, n);
    await joinViaUi(g, code);
    await g.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 120000 });
    guests.push(g);
  }
  for (const pg of [host, ...guests]) await skipIntro(pg);
  await wait(1200);
  return { host, guests, code };
}
export const modOf = (page, fn, arg) => page.evaluate(({ src, arg }) => { const g = window.__emberwake; const m = g.modules.registered.find((x) => x.id === 'multiplayer'); return new Function('m', 'g', 'a', `return (${src})(m, g, a)`)(m, g, arg); }, { src: fn.toString(), arg });
export const avatars = (page) => page.evaluate(() => window.__emberwake.scene.children.filter((c) => c.name === 'emberwake-remote-duo-player').map((c) => ({ x: c.position.x, z: c.position.z, vis: c.visible })));

export async function skipIntro(page) {
  for (let i = 0; i < 20; i++) {
    const locked = await page.svc('player', (s) => s.controlsLocked);
    if (!locked) return true;
    await clickText(page, 'SKIP INTRO'); await page.keyboard.press('KeyF'); await wait(400);
  }
  return false;
}

/** Story cutscenes (e.g. after a revival) are full-screen "tap/click to continue" overlays that lock controls, like for a real player. */
export async function dismissStory(page) {
  for (let i = 0; i < 12; i++) {
    const pt = await page.evaluate(() => {
      const el = [...document.querySelectorAll('div')].find((d) => d.children.length && /(tap|click) to continue/.test(d.textContent || '') && getComputedStyle(d).display === 'flex' && getComputedStyle(d).position === 'absolute' && d.getBoundingClientRect().width > innerWidth * 0.9);
      if (!el) return null; const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2];
    });
    if (!pt) return i > 0;
    await page.mouse.click(pt[0], pt[1]); await wait(250);
  }
  return false;
}

/** Click the first visible button whose text contains `text` (buttons often start with an icon glyph). Fails loudly when none exists. */
export async function clickContains(page, text) {
  const ok = await page.evaluate((text) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(text) && x.offsetParent !== null && !x.disabled); if (!b) return false; b.click(); return true; }, text);
  if (!ok) throw new Error(`no enabled visible button containing "${text}"`);
}
