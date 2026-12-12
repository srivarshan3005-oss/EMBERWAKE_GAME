# Implementation Report — Claude 3 (Phases 7, 8, 9)

## Scope delivered
Phase 7 villagers/jobs/relationships, Phase 8 tribes/diplomacy/trade/economy/growth, Phase 9 wildlife, world events, quests, story, facade and migrations. See `PHASE_HANDOFF.md` for the feature list and limits.

## Phase 9 design in brief
- **Layering:** `WorldSystem` → `CivilizationSystem` → `VillagerManager`. Events flow through a tee: downstream bus gets every event once; quests/milestones receive them breadth-first (no re-entrancy). Inbound signals use the same path.
- **Wildlife:** fixed-step individual agents, grid-based neighbour queries, vegetation as the limiting resource, density-dependent births, immigration recovery for common species, sacred-species diplomacy penalties, tribal hunting as background simulation, hooks (`WildlifeHooks`) for Phase 7 jobs.
- **Events:** active-event list is the source of truth; `rebuild()` recomputes all continuous effects (wildlife modifiers, economy modifiers, route hazards, villager environment) so loading a save restores them exactly. One-shot effects (stock losses, deaths) happen once at start.
- **Quests:** data-driven (`Cond`/`Effect`/`Stage` JSON), generated quests embed their definitions in the save; validation drops unknown instances and reports counts.
- **Persistence:** world save v1 nests civilization save v1 (villagers v3). `deserialize` accepts world, Phase 8 and Phase 7 saves; migrated saves keep all prior state and start Phase 9 state fresh. Corrupt animals/quests are dropped and reported in `lastLoadReport`; wrong versions throw.

## Defects found and fixed during Phase 9 (by tests/probes)
1. Predator juveniles could not hunt and starved (51 wolf starvations vs 48 births) → juveniles hunt at half power.
2. Founder sexes random → rare species could not breed → alternating founder sexes; younger founders.
3. Constant fleeing killed animals by thirst → desperate animals ignore distant threats.
4. Highland predators had too few prey → goat/hare habitats widened; vegetation load and winter regrowth retuned; silver-stag founders 6.
5. Predator pursuit stamina symmetric with prey → cheaper pursuit for predators.
6. World-event scheduler computed the disaster cap once per day → several could start together; now re-evaluated per kind.
7. **Tribal hunting emitted `wildlife:killed`, silently completing the player's "First Hunt" quest** → tribal kills no longer emit player-facing events (regression test added).
8. Lint: self-assignment in quest completion.
Several tests were also corrected for wrong expectations (documented in the session; implementation unchanged in those cases).

## Verification summary
See `TEST_AND_BUILD_REPORT.md`. 174/174 tests, typecheck/lint/build clean, mutation spot-checks caught, ZIP re-verified in a clean directory.

## What was NOT verified
Integration with Claude 1/2 code, browser behaviour, mobile performance, long-horizon balance beyond 300 simulated days, real player play-testing.
