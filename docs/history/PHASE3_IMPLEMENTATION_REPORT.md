# EMBERWAKE v0.6.4 — Phase 3 Implementation Report

Base archive: `EMBERWAKE-v0.6.3-PHASE2-SCIENCE-UPGRADE.zip`.

## Implemented

- Added the `crafting` villager skill and `craftsman` job. Existing v3 villager saves migrate the new skill to zero through the existing `SKILL_IDS` defaulting path.
- Added `WorkshopAutomation`, a deterministic, data-driven production queue built from the existing `RECIPE_DEFS`.
- Queue creation validates recipe existence, technology unlock, quantity, completed station availability and stockpile materials. Inputs are reserved before an order is accepted; failed reservation rolls back already removed inputs.
- Craftsman job planning sends workers to the matching station. Production time is scaled by the worker's crafting skill and the current civilization work-speed modifier.
- Pending production contributes to job demand. Automatic assignment fills craftsman roles while work exists and releases them when the queue empties. Player-locked roles remain protected.
- Fuelled structures are only considered operational when fuel remains. If the station is missing at completion, the inputs are refunded and the order is returned to the queue.
- Reassignment/removal releases a worker's claim. Workshop state is stored in a separate version-1 save contributor; restored in-progress work is safely returned to the unassigned queue.
- Added `WorkshopAutomationToken` for future workshop UI integration.

## Added tests

`tests/civilization/workshops.test.ts` covers input reservation/output delivery, missing materials and stations, worker release, station-loss refund/requeue, save/restore, and automatic villager assignment to craftsman production.

## Verification record

- Repository integrity script: PASS — 167 source/test files, 39 Markdown files, 716 local imports checked, 1 Markdown link checked, 0 parser diagnostics, 0 integrity failures.
- Focused strict TypeScript check of the new workshop/craftsman domain and its test file: PASS.
- Compiled the core workshop/civilization modules with the globally available TypeScript compiler and ran a Node runtime harness: PASS — input reservation, automatic craftsman assignment, movement, timed production, output delivery, station-loss refund and station-restoration retry.
- `npm ci --ignore-scripts --no-audit --no-fund`: blocked by DNS/network failures (`EAI_AGAIN` fetching npm registry packages).
- Full `npm run typecheck`: attempted; blocked because `@types/node` and `vite/client` are unavailable in the environment.
- `npm run lint`: attempted; blocked because ESLint was not installed.
- `npm test`: attempted; blocked because Vitest was not installed.
- `npm run build`: attempted; blocked at TypeScript setup because `@types/node` and `vite/client` are unavailable; Vite build stage was therefore not reached.
- Playwright browser smoke: not run because there is no verified production build to serve.
- Public GitHub Pages deployment: not performed; user deploys manually.

No full-release pass is claimed.

## Known limitations

- Workshop queue management is exposed as a service API and save contributor; a dedicated in-game workshop management panel is not yet implemented.
- Work is completed as a single timed activity. If interrupted, the worker can reclaim the same order, but partial elapsed craft progress is not persisted.
- Workshop automation currently supports the existing recipe/station catalogue; it does not yet implement multi-stage batch pipelines, logistics carts or stockpile capacity simulation.
- Job assignment uses the existing automatic jobboard and a manually locked `craftsman` role; advanced worker schedules and production priorities remain future work.
