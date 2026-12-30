// Story scenes: held back while the player is busy, announced by an indicator, saved while queued, and watched exactly once.
// The E key, the indicator tap and the scene clicks are real input. SHORTCUTS: the save is written through the save service
// and the page is reloaded.
import { setup, check, wait, newPage, clickContains, skipIntro, dismissStory } from '../coop-e2e/lib.mjs';
const env = await setup({ withServer: false });
const page = await newPage(env, 'Story', { server: false, query: '&quality=low&adaptive=0' });
const problems = []; page.on('pageerror', (e) => problems.push(e.message));
const queue = () => page.svc('RevivalSystem', (s) => s.serialize().pendingScenes.map((c) => c.id));
const scene = () => page.evaluate(() => [...document.querySelectorAll('div')].find((d) => d.style.display === 'flex' && d.style.zIndex === '40' && /click to continue/i.test(d.textContent ?? ''))?.textContent ?? null);
const chip = () => page.evaluate(() => getComputedStyle(document.querySelector('.ew-story-waiting')).display !== 'none');
const until = async (fn, seconds) => { for (let i = 0; i < seconds * 2; i++) { if (await fn()) return true; await wait(500); } return false; };
const boot = async (resume) => {
  await clickContains(page, 'SURVIVAL MODE'); await wait(500); await clickContains(page, resume ? 'RESUME OPERATION' : 'DEPLOY');
  await page.waitForFunction(() => [...window.__emberwake.services.services.entries()].find(([k]) => k.name === 'game')?.[1]?.phase === 'playing', null, { timeout: 40000 });
  await skipIntro(page);
};
const save = () => page.svc('save', (s) => s.save());
const reload = async () => { await page.reload(); await page.waitForFunction(() => window.__emberwake?.services.services.size > 20, null, { timeout: 60000 }); await wait(1500); await boot(true); };
await boot(false);
await page.keyboard.down('KeyE'); // real input: the player is busy
await until(async () => (await queue()).length > 0, 20);
const queued = await queue();
check('a story scene is queued at the start of a journey', queued.length > 0, queued.join());
check('it does not open while E is held; the indicator appears instead', (await until(chip, 90)) && (await scene()) === null);
await save(); await wait(1000);
await page.keyboard.up('KeyE');
await reload();
check('the queued scene survives save and reload', JSON.stringify(await queue()) === JSON.stringify(queued), (await queue()).join());
await page.keyboard.down('KeyE');
await until(chip, 90);
if (await chip()) await page.click('.ew-story-waiting');
await page.keyboard.up('KeyE');
check('tapping the indicator opens the scene', await until(async () => (await scene()) !== null, 10));
await dismissStory(page); await wait(800);
check('once watched it leaves the queue', (await queue()).length === 0, (await queue()).join());
await save(); await wait(1000); await reload();
await wait(20000);
check('it does not play again after another reload', (await queue()).length === 0 && (await scene()) === null && !(await chip()));
check('no page errors', problems.length === 0, problems.join(';'));
await env.close();
