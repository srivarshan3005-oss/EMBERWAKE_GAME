// Join by link: the guest only opens the URL the host copied; no code is typed and nothing is clicked to join.
import { setup, check, newPage, hostViaUi, clickText, errors, wait } from './lib.mjs';
const env = await setup();
const host = await newPage(env, 'Hosty');
const code = await hostViaUi(env, host);
check('the room screen offers an invite link', await host.evaluate(() => [...document.querySelectorAll('.ew-coop button')].some((b) => b.textContent === 'Copy invite link')));
await clickText(host, 'Start shared journey');
const guest = await newPage(env, 'Guesty', { query: `&room=${code}` });
const phase = (p) => p.svc('game', (s) => s.phase);
let joined = false;
for (let i = 0; i < 120 && !joined; i++) { await wait(1000); joined = (await phase(guest)) === 'playing' && (await phase(host)) === 'playing'; }
check('opening the link puts the guest in the host\'s world', joined, `room ${code}, guest ${await phase(guest)}, host ${await phase(host)}`);
const seed = (p) => p.svc('world', (w) => w.seed);
check('both are in the same world', (await seed(guest)) === (await seed(host)));
check('no page errors', errors.filter((e) => e.includes('pageerror')).length === 0, errors.join(';').slice(0, 300));
await env.close();
