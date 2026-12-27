// Animals over a real two-player session: the guest ends up with the host's animals, in the walkable world's regions.
// SHORTCUTS: an animal is moved and an item granted on the host to provoke a fresh shared snapshot.
import { setup, check, wait, startPair, errors } from './lib.mjs';
const env = await setup();
const { host, guests: [guest] } = await startPair(env);
const animals = (p) => p.svc('CivilizationWorld', (w) => w.wildlife.list().map((a) => [a.id, a.species, a.region, a.position.x, a.position.z]));
/** Largest distance between the same animal on both sides, and how many ids differ. */
const compare = async () => {
  const h = await animals(host), g = new Map((await animals(guest)).map((a) => [a[0], a]));
  const missing = h.filter((a) => !g.has(a[0])).length + Math.abs(g.size - h.length);
  const gaps = h.filter((a) => g.has(a[0])).map((a) => Math.hypot(a[3] - g.get(a[0])[3], a[4] - g.get(a[0])[4]));
  return { host: h.length, guest: g.size, missing, maxGap: +Math.max(...gaps).toFixed(1), medianGap: +gaps.sort((x, y) => x - y)[gaps.length >> 1].toFixed(2) };
};
await wait(4000);
const first = await compare();
check('the guest has the same animals as the host', first.host > 100 && first.missing === 0 && first.medianGap < 5, JSON.stringify(first));
const moved = await host.svc('CivilizationWorld', (w) => { const a = w.wildlife.list()[0]; const live = a; live.position.x += 60; live.home.x += 60; live.target = null; return { id: live.id, x: live.position.x, z: live.position.z }; });
await host.svc('GameplayApi', (s) => s.inventory.add('wood', 1));
let seen = null;
for (let i = 0; i < 40; i++) { await wait(500); seen = (await animals(guest)).find((a) => a[0] === moved.id); if (seen && Math.hypot(seen[3] - moved.x, seen[4] - moved.z) < 20) break; }
check('a change on the host reaches the guest', !!seen && Math.hypot(seen[3] - moved.x, seen[4] - moved.z) < 20, JSON.stringify({ moved, seen }));
check('no page errors', errors.filter((e) => e.includes('pageerror')).length === 0, errors.join(';').slice(0, 300));
await env.close();
