# Team 3 — Final test report

Environment: Linux sandbox, Node v22.23.5, npm 10.9.9, no GPU, no browser binary.

## Commands executed and results
| Command | Result |
|---|---|
| `npm ci` | OK |
| `npm run check:integrity` | OK, 0 failures |
| `npm run typecheck` | OK, no errors |
| `npm run lint` | OK, no warnings |
| `npm test` (vitest) | **83 files, 814 tests, all passed** (baseline 80 / 781; after round 1: 82 / 791) |
| `npm run build` (`tsc --noEmit && vite build`) | OK (existing 1.2 MB chunk-size warning is pre-existing) |
| `npm run test:server` | 21/21 passed |

New automated tests: `tests/gameplay/team3-round2.test.ts` (23 tests), plus round 1's `repair-upgrade.test.ts` (8) and `repair-upgrade-protocol.test.ts` (2).
Covered: stack move/merge/swap/split, discard bounds, atomic storage transfer (range, capacity, wear preserved, conservation), equipment equip/swap/unequip/full-pack, warmth only when cold, rain hood, equipment persistence + old-save compatibility + invalid ids + co-op isolation, clothing crafting, status effects, resting recovery, structure cap, tampered-save clamping, repair cost scaling and no-waste, failed repair/upgrade consume nothing, upgrade chain order and locks, terrain refusal, incomplete-site refusal, malformed co-op payloads, repair/upgrade save round-trips, and a regional temperature-envelope survivability guard.

## NOT run / not verified
- **Playwright suites (`npm run test:gameplay`, `test:coop-e2e`, smoke scripts): could not run.** Playwright installed from npm, but the Chromium download failed (network blocked) and no system Chromium is installable via apt. No real browser interaction, screenshot, or console-error check was performed, so the new inventory-panel buttons (Wear / Take off / Split half) are **type-checked and built but not clicked in a browser**.
- Co-op with two real clients: not run. Repair/upgrade co-op is covered only by protocol-validation unit tests.
- Regional balance: the climate probe used a fixed biome with per-region seeds, giving roughly 6–37 C everywhere; real per-biome offsets in the running world were not measured. The envelope test guards that this range is survivable, not that every region feels balanced.
- No performance measurements, no GPU, no Android/physical-device testing.
- Production deployment not performed (Team 7's scope).

## Known limitations
- Storage transfer exists as an API and tests only; no UI buttons and no co-op `SharedAction` yet.
- Discard exists as an API only (no UI, to avoid accidental destruction without a confirm dialog).
- Clothing has no durability and no heat-resistance (cold only).
- The structure cap is 400 and is checked on placement only; a save with more structures loads in full.
