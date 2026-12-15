# Test and Build Report — Claude 3, Phases 7–9

Environment: Node v22.23.5, TypeScript 5.9.3, Vitest 2.1.9, ESLint 9 (typescript-eslint). Harness config in `harness/` (not part of the game's real config).
All numbers below were produced by actually running the commands in a **clean directory** (`cp -r` of the staged project, `npm ci`, then the checks).

| Check | Command | Result |
|---|---|---|
| Type check (strict, noUncheckedIndexedAccess) | `npx tsc --noEmit` | PASS |
| Lint | `npx eslint src tests` | PASS, 0 warnings |
| Unit/integration/regression/sim tests | `npx vitest run` | **174 / 174 passed**, 10 files, ≈18 s |
| Production + declaration build | `npm run build` (`tsc -p tsconfig.build.json`) | PASS, 60 output files |

## Tests per file
| File | Tests | Covers |
|---|---|---|
| basics | 7 | skills, needs, relationships (Phase 7) |
| villagers | 16 | AI loop, jobs, assignment, persistence (Phase 7) |
| economy | 9 | prices, daily economy, eras, 60-day viability (Phase 8) |
| diplomacy | 18 | contact, gifts, pacts, alliances, hostility, aid (Phase 8) |
| trade | 16 | quotes, orders, caravans, merchants, offers, tribe trade (Phase 8) |
| civilization | 15 | growth, facade, persistence, adapters (Phase 8) |
| wildlife | 29 | species data, behaviour, predation, breeding, migration, recovery, status, hunting/drops/sacred, domestication/husbandry, 240-day ecosystem on 3 seeds, wildfire recovery, save/load/validation, hunter & herder jobs |
| events | 16 | each disaster/opportunity/emergency/phenomenon/festival, effects on economy, wildlife, trade, villagers, environment read model, 12-year scheduler (determinism, cap), save/load re-applies effects |
| quests | 36 | content cross-reference integrity, 29 condition kinds, lifecycle, main storyline to all endings, tribe mission consequences, generated quests (aid, hungry, feud, predator, road, conservation, outbreak, feast), companions, science signals, exploration via player movement, save/load/validation |
| world | 12 | Phase 7→8→9 save migration, deterministic save/load replay, event tee, Phase 7/8 regression inside the world, 300-day random-action simulation with invariants, determinism |

## Regression
All 81 Phase 7/8 tests (basics, villagers, economy, diplomacy, trade, civilization) pass unchanged after the Phase 9 changes.

## Long-running simulations (actually executed)
- 300 days, random world events, random player actions (gifts, pacts, orders, hunts, quests, choices, aid, discoveries): all saved numbers finite, needs within 0–100, stock ≥ 0, animals ≤ 400, biodiversity > 0.5, tribes ≥ 5 people, the save reloads with 0 dropped records. Took ≈2.5 s in Node (160 animals at the end).
- 240 days of wildlife on seeds 1, 3, 5: ≥100 animals alive, biodiversity ≥ 0.85, bounded population.
- Save at day ≈25 → load into a fresh world → both run 12 more days: serialised state identical. Same seed twice for 60 days: identical.

## Mutation spot-checks (fault injection; each run then restored)
| Injected fault | Result |
|---|---|
| Quest choice requirements ignored | 3 tests failed |
| World-event effects not rebuilt on load | 1 test failed |
| Animals never drink | 8 tests failed |
| Hostility ending rule removed | 1 test failed |
(Phase 8 mutations from the earlier report also still apply.)

## Bugs the tests found (all fixed)
See `IMPLEMENTATION_REPORT.md` (predator juveniles starving, founder sex imbalance, flee/thirst deaths, highland prey shortage, disaster cap, tribal hunting triggering player quests, lint).

## Not covered
Integration with Claude 1/2 code; browsers/mobile; GPU rendering; UI; real play-testing; ecosystem balance beyond the simulated horizons above.
