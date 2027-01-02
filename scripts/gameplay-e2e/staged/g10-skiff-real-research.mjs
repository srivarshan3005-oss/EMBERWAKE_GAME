// Woodworking researched through the REAL research flow (the g9-revival chain: Research panel clicks, research table, timers),
// then the skiff is boarded with E. Needs the persistent profile that g9-revival.mjs built (run g9 first).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { openSession } from '../flow.mjs';
import { wait, check, results } from '../../coop-e2e/lib.mjs';

if (!existsSync('/tmp/ew-g9-profile')) { console.log('SKIPPED: run g9-revival.mjs first (it researches Woodworking through the panel)'); process.exit(0); }
const logs = readdirSync('/tmp').filter((f) => /^g9s\d+\.log$/.test(f)).map((f) => readFileSync(`/tmp/${f}`, 'utf8')).join('\n');
const { ctx, page, errors } = await openSession({ dir: '/tmp/ew-g9-profile', fresh: false, base: process.env.E2E_URL ?? 'http://localhost:4173' });
const mod = (fn, a) => page.mod('phase6-world', fn, a);
const st = existsSync('/tmp/ew-g9-state.json') ? JSON.parse(readFileSync('/tmp/ew-g9-state.json', 'utf8')) : {};
check('Woodworking was started from the Research panel (recorded by g9), not the API', (st.panelStarted ?? []).includes('Woodworking') || /research started via panel: Woodworking/.test(logs));
check('Woodworking is researched in this save', await page.svc('GameplayApi', (s) => s.science.isResearched('woodworking')));
check('the research table exists (the station the tech needs)', await page.svc('GameplayApi', (s) => s.construction.getAll().some((x) => x.blueprintId === 'research_table' && x.complete)));
const b0 = await mod((m) => ({ x: m.boatX, z: m.boatZ, aboard: m.aboard }));
const shore = await page.svc('world', (s, g, a) => { for (const r of [3, 4, 5, 6, 7]) for (let i = 0; i < 36; i++) { const x = a.x + Math.cos(i / 36 * 6.283) * r; const z = a.z + Math.sin(i / 36 * 6.283) * r; if (!s.isWater(x, z) && s.getHeightAt(x, z) > s.waterLevel + 0.2) return { x, z, h: s.getHeightAt(x, z) }; } return null; }, b0);
// The skiff can float more than 7 m from land; a player then swims to it, so fall back to a spot in the water beside it.
const spot = shore ?? { x: b0.x + 2.5, z: b0.z, h: 0 };
check('setup: a spot within boarding range of the skiff (dry land, else swimming)', Math.hypot(spot.x - b0.x, spot.z - b0.z) <= 7, JSON.stringify({ boat: b0, shore }));
await page.svc('player', (s, g, a) => s.teleportTo(a.x, a.z, a.h + 1), spot); await wait(1500);
await page.keyboard.press('KeyE'); await wait(1200);
check('E boards the skiff (no API grant: the unlock came from the real research)', (await mod((m) => m.aboard)) === true);
await page.keyboard.down('KeyW'); await page.keyboard.down('KeyA'); await wait(2500); await page.keyboard.up('KeyA'); await wait(2500); await page.keyboard.up('KeyW');
const b1 = await mod((m) => ({ x: m.boatX, z: m.boatZ }));
check('WASD moves it', Math.hypot(b1.x - b0.x, b1.z - b0.z) > 1, `${Math.hypot(b1.x - b0.x, b1.z - b0.z).toFixed(1)} m`);
check('it stays on water', await page.svc('world', (s, g, a) => s.isWater(a.x, a.z), b1));
check('no uncaught page errors', errors.length === 0, errors.join(' | '));
await ctx.close();
process.exit(results.some((r) => !r.ok) ? 1 : 0);
