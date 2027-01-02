/* global document, innerWidth, innerHeight */
// Mobile audit: visible buttons under 44 px, overlapping buttons, manifest, offline reload. Not a substitute for a physical phone.
import { chromium } from 'playwright';
const url = process.env.E2E_URL ?? 'http://localhost:4173';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader'] });
for (const [w, h] of [[844, 390], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(url + '/EMBERWAKE_GAME/?quality=low&adaptive=0');
  await page.getByText('SURVIVAL MODE').first().tap();
  await page.getByRole('button', { name: /NEW JOURNEY/i }).first().tap();
  await page.waitForTimeout(14000); // without ?debug=1 the game exposes no hook, and debug stays off
  await page.waitForTimeout(6000);
  for (let i = 0; i < 12; i++) { const b = page.locator('button:visible', { hasText: /^(skip|continue|close|next)/i }).first(); if (!(await b.count())) break; await b.tap().catch(() => {}); await page.waitForTimeout(500); }
  for (let i = 0; i < 20 && await page.getByText("click to continue").first().isVisible().catch(() => false); i++) { await page.getByText("click to continue").first().tap().catch(() => {}); await page.waitForTimeout(700); }
  const r = await page.evaluate(() => {
    const list = [...document.querySelectorAll('button,[role="button"]')].map((e) => ({ e, r: e.getBoundingClientRect(), n: (e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 18) }))
      .filter(({ e, r }) => r.width && r.height && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('button,[role="button"]') === e);
    const small = list.filter(({ r }) => r.width < 43.5 || r.height < 43.5).map(({ n, r }) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`);
    const over = []; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i].r, b = list[j].r; if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) over.push(`${list[i].n}+${list[j].n}`); }
    const off = list.filter(({ r }) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(({ n }) => n);
    return { buttons: list.length, small, over, off };
  });
  console.log(`${w}x${h}`, JSON.stringify(r)); if (!r.buttons) { console.log(`FAIL ${w}x${h} measured no buttons`); process.exitCode = 1; }
  await page.screenshot({ path: `/tmp/m${w}.png` });
  if (w === 844) {
    const sw = await page.evaluate(async () => { const m = await (await fetch(document.querySelector('link[rel=manifest]').href)).json(); const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 8000))]); return { display: m.display, icons: m.icons.map((i) => i.sizes).join(), sw: !!reg?.active }; });
    console.log('PWA', JSON.stringify(sw));
    await page.reload(); await page.waitForTimeout(5000); await ctx.setOffline(true);
    let offline = false; try { await page.reload(); await page.getByText('SURVIVAL MODE').first().waitFor({ timeout: 20000 }); offline = true; } catch (e) { console.log(String(e).slice(0, 150)); }
    console.log('OFFLINE menu loads', offline);
  }
  await ctx.close();
}
await browser.close();
