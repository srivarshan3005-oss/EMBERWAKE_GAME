// Manual save keeps research: six technologies survive Save Game + page reload, through the normal path. The locked (match, death) and storage-error paths are not covered. REAL INPUT: the pause menu's Save Game button. SHORTCUTS: research is marked complete, and menus are reached through the pause button or Escape.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Save', { server: false, query: '&quality=low&adaptive=0' });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const svc = (n, fn) => page.svc(n, fn);
const TECHS = ['fire_control', 'foraging_lore', 'communal_hearth', 'record_keeping', 'petrification_studies', 'revival_fluid'];
const count = () => page.evaluate((t) => { const s = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'GameplayApi')[1]; return t.filter((id) => s.science.isResearched(id)).length; }, TECHS);
const phase = () => svc('game', (s) => s.phase);
const until = async (p) => { for (let i = 0; i < 80; i++) { if ((await phase()) === p) return true; await wait(500); } return false; };
const start = async (label) => { await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, label); await until('playing'); await skipIntro(page); await dismissStory(page); await wait(1500); };
const saveByButton = async () => { await dismissStory(page); await page.keyboard.press('Escape'); await until('paused'); await wait(500); await clickContains(page, 'Save Game'); await wait(2000);
  return page.evaluate(() => [...document.querySelectorAll('.ew-toast')].map((e) => e.textContent).filter((t) => /sav/i.test(t))); };
const reloadAndResume = async () => { await page.reload(); await page.waitForFunction(() => window.__emberwake?.services.services.size > 20, null, { timeout: 60000 }); await wait(1500); await start('RESUME OPERATION'); };

await start('DEPLOY');
await page.evaluate((t) => { const s = [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'GameplayApi')[1]; for (const id of t) s.science.completed.add(id); }, TECHS);
let toasts = await saveByButton();
check('Save Game reports success', toasts.some((t) => /Game saved/.test(t)), toasts.join(' | '));
await reloadAndResume();
check('six technologies survive save and reload', (await count()) === 6, `${await count()} of 6`);
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
