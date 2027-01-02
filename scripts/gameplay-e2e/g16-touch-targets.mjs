// Every visible button on a touch screen is at least 44 x 44 px, in play and with panels open, portrait and landscape.
// Device emulation only; physical phones are not covered.
import { setup, check, wait, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
for (const [w, h] of [[844, 390], [390, 844]]) {
  const ctx = await env.browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(90000);
  page.svc = (n, fn) => page.evaluate(({ n, src }) => new Function('s', `return (${src})(s)`)([...window.__emberwake.services.services.entries()].find(([k]) => k.name === n)?.[1]), { n, src: fn.toString() });
  const small = () => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
    .map((b) => { const r = b.getBoundingClientRect(); return [(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 18), Math.round(r.width), Math.round(r.height)]; }).filter((x) => x[1] < 44 || x[2] < 44));
  await page.goto(`${env.base}/?quality=low&debug=1`); await page.waitForFunction(() => window.__emberwake?.services.services.size > 20);
  let s = await small(); check(`${w}x${h}: main menu buttons are 44 px or more`, s.length === 0, JSON.stringify(s));
  await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY'); await wait(3000);
  await skipIntro(page); await dismissStory(page); await wait(1500);
  s = await small(); check(`${w}x${h}: in-play buttons are 44 px or more`, s.length === 0, JSON.stringify(s));
  await page.screenshot({ path: `/tmp/touch_${w}.png` });
  for (const label of ['Open inventory', 'Open crafting', 'Open map']) {
    await dismissStory(page); const b = page.locator(`button[aria-label="${label}"]:visible`).first();
    if (!(await b.count())) { check(`${w}x${h}: ${label} button exists`, false); continue; }
    await b.tap(); await wait(900); s = await small(); check(`${w}x${h}: buttons after "${label}" are 44 px or more`, s.length === 0, JSON.stringify(s.slice(0, 6)));
    await page.evaluate(() => [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && /close|✕|×/i.test(x.textContent)).forEach((x) => x.click())); await wait(500);
  }
  await ctx.close();
}
await env.close();
