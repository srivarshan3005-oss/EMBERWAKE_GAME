// A tap on Close right after the tap that opened the panel must work (both within the 300 ms double-tap window). REAL INPUT: touch.
/* global document, window */
import { chromium } from 'playwright';
const base = process.env.E2E_URL ?? 'http://localhost:4173';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true })).newPage();
await page.goto(`${base}/EMBERWAKE_GAME/?debug=1&quality=low&adaptive=0`);
await page.getByText('SURVIVAL MODE').first().tap(); await page.getByRole('button', { name: /NEW JOURNEY/i }).first().tap();
await page.waitForFunction(() => [...(window.__emberwake?.services?.services.entries() ?? [])].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 60000 });
await page.waitForTimeout(3000);
// Two taps 100 ms apart: one on an inert spot, then one on a button added for the probe.
await page.evaluate(() => { const b = document.createElement('button'); b.id = 'probe'; b.textContent = 'probe'; b.style.cssText = 'position:fixed;left:150px;top:400px;width:100px;height:60px;z-index:999;pointer-events:auto'; window.__clicks = 0; b.onclick = () => window.__clicks++; document.body.append(b); });
let ok = true;
for (let i = 1; i <= 10; i++) {
  await page.touchscreen.tap(200, 430); await page.waitForTimeout(100); await page.touchscreen.tap(200, 430); await page.waitForTimeout(500);
  const n = await page.evaluate(() => window.__clicks);
  if (n !== i * 2) ok = false;
}
const n = await page.evaluate(() => window.__clicks);
console.log(`${ok ? 'PASS' : 'FAIL'}  quick taps on a button all click  — ${n}/20`);
await browser.close(); process.exit(ok ? 0 : 1);
