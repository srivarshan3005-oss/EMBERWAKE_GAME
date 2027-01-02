// Panel hotkeys and layering. REAL INPUT: M, I and clicks. No teleports.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Panel', { server: false, query: '&quality=low&adaptive=0' });
await page.setViewportSize({ width: 960, height: 540 });
await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, 'DEPLOY');
await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
await skipIntro(page); await dismissStory(page); await wait(1500);
const state = () => page.evaluate(() => { const o = document.querySelector('.ew-frontier-overlay'); const t = document.querySelector('.ew-trk button'); let covered = false;
  if (o.style.display !== 'none' && t && t.checkVisibility()) { const r = t.getBoundingClientRect(); covered = t.contains(document.elementFromPoint(r.right - 4, r.y + r.height / 2)); }
  return { open: o.style.display !== 'none', tab: [...o.querySelectorAll('[data-tab]')].find((b) => b.style.borderColor.includes('180, 119'))?.dataset.tab ?? null, trackerOnTop: covered }; });
const press = async (k) => { await page.keyboard.press(k, { delay: 250 }); await wait(1500); return state(); };
let s = await press('KeyM'); check('M opens the map tab', s.open && s.tab === 'map', JSON.stringify(s));
check('tracker does not cover the panel', !s.trackerOnTop, JSON.stringify(s));
s = await press('KeyI'); check('I switches to inventory', s.open && s.tab === 'inventory', JSON.stringify(s));
s = await press('KeyI'); check('I again closes the panel', !s.open, JSON.stringify(s));
s = await press('KeyM'); check('M reopens', s.open && s.tab === 'map', JSON.stringify(s));
s = await press('KeyM'); check('M closes and stays closed', !s.open, JSON.stringify(s));
await env.close();
