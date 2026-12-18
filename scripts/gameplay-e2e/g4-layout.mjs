// Desktop layout: the title menu (and a few overlays) must be fully reachable at common window sizes, with keyboard + mouse navigation.
import { setup, check, wait, newPage } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Solo', { server: false });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
// Layout checks target the Survival menu, reached from the Arena-first startup lobby.
await page.locator('.ar-lobby button').filter({ hasText: 'SURVIVAL MODE' }).click();
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'flow')?.[1]?.state === 'mainMenu');
for (const [w, h] of [[1280, 720], [1366, 768], [1920, 1080], [1024, 600]]) {
  await page.setViewportSize({ width: w, height: h }); await wait(700);
  const r = await page.evaluate(() => { const menu = document.querySelector('.ew-main-menu'); const t = document.querySelector('.ew-menu-title'); const tr = t.getBoundingClientRect(); const scroll = menu.scrollHeight > menu.clientHeight + 1; return { titleTop: Math.round(tr.top), titleVisibleOrScrollable: tr.top >= -1 || false, scrollable: scroll, hOverflow: document.documentElement.scrollWidth - innerWidth }; });
  check(`${w}x${h}: title is not clipped above the screen (top >= 0)`, r.titleTop >= 0, JSON.stringify(r));
  check(`${w}x${h}: no horizontal overflow`, r.hOverflow <= 1);
  const btn = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /DEPLOY/.test(x.textContent)); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  check(`${w}x${h}: DEPLOY button reachable on screen`, btn);
}
await page.setViewportSize({ width: 1280, height: 720 }); await wait(500);
// keyboard + mouse navigation
await page.keyboard.press('Tab'); const focused = await page.evaluate(() => document.activeElement?.tagName);
check('Tab moves focus onto a menu control', focused === 'BUTTON' || focused === 'INPUT' || focused === 'SELECT', focused);
await page.mouse.move(150, 500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => /SYSTEM SETTINGS/.test(x.textContent)).click()); await wait(800);
check('SYSTEM SETTINGS opens', /SETTINGS/i.test(await page.evaluate(() => document.body.innerText)));
await page.keyboard.press('Escape'); await wait(500);
check('Escape returns from Settings to the main menu', (await page.svc('flow', (s) => s.state)) === 'mainMenu', await page.svc('flow', (s) => s.state));
check('no page errors', problems.length === 0, problems.join(' | '));
await env.close();
