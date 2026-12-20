#!/usr/bin/env node
/* global window, document, requestAnimationFrame, innerWidth, innerHeight, devicePixelRatio */
// Capture the built game on desktop and touch-emulated mobile.
// Headless Chromium uses software rendering on GitHub; FPS is diagnostic, not device certification.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup, wait } from '../coop-e2e/lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'artifacts', 'visual');
fs.mkdirSync(out, { recursive: true });
if (!process.env.E2E_URL) throw new Error('E2E_URL must point to the production preview.');
const env = await setup({ withServer: false });
const errors = [];
const captures = [];
async function createPage(name, mobile, viewportOverride = null) {
  const context = await env.browser.newContext({
    viewport: viewportOverride ?? (mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 }),
    deviceScaleFactor: mobile ? 2.75 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|WebGL|GPU stall|ReadPixels/i.test(m.text())) errors.push(name + ': ' + m.text().slice(0, 180));
  });
  await page.addInitScript(({ profileName }) => { try { localStorage.setItem('emberwake.profile.name', profileName); } catch { /* local storage may be unavailable in restricted browser contexts */ } }, { profileName: 'Visual-' + name });
  await page.goto(process.env.E2E_URL + '/?debug=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__emberwake && window.__emberwake.services.services.size > 20, null, { timeout: 60_000 });
  await page.addStyleTag({ content: '.ew-debug{display:none!important}' });
  page.svc = (serviceName, fn) => page.evaluate(({ serviceName, source }) => {
    const g = window.__emberwake;
    const token = [...g.services.services.entries()].find(([key]) => key.name === serviceName)?.[1];
    if (!token) throw new Error('Service not found: ' + serviceName);
    return new Function('s', 'g', 'return (' + source + ')(s,g)')(token, g);
  }, { serviceName, source: fn.toString() });
  return { context, page };
}
async function enterSurvival(page, prefix) {
  await page.locator('.ar-lobby button').filter({ hasText: 'SURVIVAL MODE' }).click();
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'flow')?.[1]?.state === 'mainMenu');
  await page.screenshot({ path: path.join(out, prefix + '-survival-menu.png') });
  await page.locator('.ew-main-menu button').filter({ hasText: /DEPLOY/ }).first().click();
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 60_000 });
  for (let i = 0; i < 20; i++) {
    if (!(await page.svc('player', (s) => s.controlsLocked))) break;
    await page.getByRole('button', { name: /SKIP INTRO/i }).first().click().catch(() => {});
    await page.keyboard.press('KeyF').catch(() => {});
    await wait(350);
  }
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'player')?.[1]?.controlsLocked === false, null, { timeout: 25_000 }).catch(() => {});
  await wait(2500);
  await page.screenshot({ path: path.join(out, prefix + '-gameplay.png') });
}
async function measure(page, label) {
  return page.evaluate(async (label) => {
    const canvas = document.querySelector('canvas');
    const rect = canvas?.getBoundingClientRect();
    const frames = [];
    let previous = 0;
    const start = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        if (previous) frames.push(now - previous);
        previous = now;
        if (now - start < 2000) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    const sorted = [...frames].sort((a, b) => a - b);
    const p = (v) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * v))] : 0;
    const mean = frames.length ? frames.reduce((a, b) => a + b, 0) / frames.length : 0;
    const buttons = [...document.querySelectorAll('.ew-tbtn')].filter((b) => b.offsetParent !== null).map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    });
    const overlaps = buttons.reduce((n, a, i) => n + buttons.slice(i + 1).filter((b) =>
      Math.min(a.right, b.right) - Math.max(a.x, b.x) > 4 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 4).length, 0);
    const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      label, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      horizontalOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      canvas: canvas ? { width: canvas.width, height: canvas.height, cssWidth: rect?.width ?? 0, cssHeight: rect?.height ?? 0 } : null,
      visibleTouchButtons: buttons.length,
      touchButtonsOutsideViewport: buttons.filter((b) => b.x < -1 || b.y < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1).length,
      overlappingTouchButtonPairs: overlaps,
      averageAnimationFrameFps: mean ? Number((1000 / mean).toFixed(1)) : null,
      p95FrameIntervalMs: Number(p(0.95).toFixed(2)),
      p99FrameIntervalMs: Number(p(0.99).toFixed(2)),
      jsHeapUsedBytes: performance.memory?.usedJSHeapSize ?? null,
      webglRenderer: gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl ? 'renderer details unavailable' : 'WebGL context unavailable',
    };
  }, label);
}
try {
  const desktop = await createPage('desktop', false);
  await desktop.page.waitForSelector('.ar-lobby');
  await desktop.page.screenshot({ path: path.join(out, 'desktop-arena-lobby.png') });
  await enterSurvival(desktop.page, 'desktop');
  captures.push(await measure(desktop.page, 'desktop-1280x720'));
  await desktop.context.close();

  const mobile = await createPage('mobile-portrait', true);
  await mobile.page.waitForSelector('.ar-lobby');
  await enterSurvival(mobile.page, 'mobile-portrait');
  captures.push(await measure(mobile.page, 'mobile-portrait-390x844'));
  await mobile.page.screenshot({ path: path.join(out, 'mobile-portrait-gameplay.png') });
  await mobile.context.close();

  // Launch a fresh landscape-emulated context rather than resizing a page that
  // may have entered the Fullscreen API during gameplay.
  const landscape = await createPage('mobile-landscape', true, { width: 844, height: 390 });
  await landscape.page.waitForSelector('.ar-lobby');
  await enterSurvival(landscape.page, 'mobile-landscape');
  await landscape.page.screenshot({ path: path.join(out, 'mobile-landscape-gameplay.png') });
  captures.push(await measure(landscape.page, 'mobile-landscape-844x390'));
  await landscape.context.close();

  const badLayouts = captures.filter((x) => x.horizontalOverflow > 1 || x.touchButtonsOutsideViewport > 0 || x.overlappingTouchButtonPairs > 0);
  fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify({ captures, pageErrors: errors, badLayouts }, null, 2) + '\n');
  console.log(JSON.stringify({ captures, pageErrors: errors, badLayouts: badLayouts.map((x) => x.label) }, null, 2));
  if (errors.length || badLayouts.length) process.exitCode = 1;
} finally {
  await env.close();
}
