# Civilization + World module — Interface Contract & Integration (Claude 3, Phases 7–9)

Status: **PROPOSED, UNVERIFIED AGAINST CLAUDE 1/2 SOURCE.** Claude 1's `INTERFACE_CONTRACT.md` and Claude 2's code were never available.
Everything below is what this module needs and provides, tested only against in-repo fakes (`tests/civilization/fakes.ts`).
Mismatches must be solved with adapters (`adapters.ts`), never by editing `src/civilization/**`.

## 1. Entry point
```ts
import { WorldSystem } from './civilization';
const world = new WorldSystem(deps, { seed, dayLengthSeconds: 600, yearLengthDays: 40, settlementRegion: 'sunken_plains', regions, tribeSites });
// main loop:      world.update(dtGameSeconds)
// save system:    register `world` ONCE (key 'emberwake.world', version 1)
// load:           world.deserialize(data)   // accepts Phase 9 world saves AND Phase 8 / Phase 7 saves (migrated)
```
`WorldSystem` owns `CivilizationSystem` (Phase 7+8) which owns `VillagerManager`. Register only `WorldSystem`; do not also register
`CivilizationSystem` or `VillagerManager` (double-saving). Both remain usable standalone.

## 2. Ports (`deps`)
| Port | Owner | Required | Methods |
|---|---|---|---|
| `WorldPort` | Claude 1 | yes | `isWalkable(p)`, `groundHeightAt(x,z)`, `findNearestResource(kind,from,max)`, `harvestNode(id,amount)` |
| `ClockPort` | Claude 1 | yes | `hourOfDay()` (day length is passed in config; `createClockPort` adapts a timer) |
| `EventPort` | Claude 1 | yes | `emit(type,payload)`; `createEventPort(fn)` wraps any bus |
| `StockpilePort` | Claude 2 | yes | `count`, `add`, `remove(item,qty): boolean` — settlement storage; all quest rewards, drops, discoveries land here unless you pass a sink |
| `SettlementPort` | Claude 2 | yes | `storageLocation`, `bedLocation`, `gatheringPlace`, `farmPlots`, `tendPlot`, `constructionSites`, `contributeLabor` (animal pen sits 14 m from `gatheringPlace`) |
| `PlayerPort` | Claude 1 | optional | `position()` → auto first-contact with tribes, region visits, site discovery, "near" quest conditions, animal flight/aggression |
| `HousingPort` | Claude 2 | optional | `capacity()`; default 6 |
| `TechPort` | Claude 2 | optional | `currentEra()` 1–8; default 1 (see §6 for what stalls without it) |
| `RegionPort` | Claude 1 | optional (`config.regions`) | `regionAt(x,z)`, `waterPoints(region)`, `center(region)`; default is a Voronoi `RegionLayout` with arbitrary coordinates |
Item ids are plain strings (see `goods.ts`). Used by Phase 9: `food, meat, hide, bone, feathers, fish, eggs, milk, wool, herbs, medicine, tools, ore, stone, wood, clay, salt, cloth, relic, lattice_shard`. Register Claude 2's ids with `GoodsCatalog.register`.

## 3. Inbound signals (Claude 2 → world)
`world.signal('science:discovered', { id })` and `world.signal('construction:completed', { kind })`. Science quests (`science_spark`, `science_study`) only progress from these signals.
Anything else that happens in the game can be fed the same way; quests match on event type + payload keys.

## 4. Environment read model (Claude 1 visuals, Claude 2 yields)
`world.environment()` → `{ season, year, weather: 'clear'|'storm'|'smoke'|'flood'|'drought', farmYield, gatherYield, travelDanger, activeEvents[] }`.
- **Claude 2:** multiply farm yields by `farmYield` (already includes the seasonal harvest factor and settlement-region disasters) and gather yields by `gatherYield`.
- **Claude 1:** drive sky/weather/particles from `weather`, `season` and `activeEvents`; show `world:eventStarted` banners.
Already enforced inside this module (no action needed): tribal production, caravan speed/danger, villager work speed and need decay, vegetation growth, thirst, animal deaths.

## 5. Events emitted
Phase 7/8 events unchanged. Phase 9 adds: `wildlife:born|died|killed|predation|domesticated|migrationStarted|statusChanged|playerAttack|sacredKilled|productReady`,
`world:seasonStarted|eventStarted|eventEnded|disaster|discovery|milestone|regionEntered`, `story:siteDiscovered|loreUnlocked|flag|ending`,
`quest:available|started|stageAdvanced|completed|failed|reward`, `villager:gifted`. `wildlife:playerAttack {id,species,damage}` is for **Claude 1/2 to apply damage to the player** — this module has no player-health API.
`quest:reward {item,qty}` is also written to the settlement stockpile; mirror it into the player inventory if you want it there.

## 6. Known cross-team dependencies
- Without `TechPort`, era is 1: main-quest stage "Sealed Vault" still completes through excavation (`world.excavate`), but the *Rekindling* option needs era ≥ 4 **or** settlement tier ≥ town, and science quests need `signal()`.
- Without `PlayerPort`, nothing is discovered automatically: call `world.story.discoverSite(id)`, `world.story.visitRegion(id)` from your own exploration code.
- Player combat is external: call `world.attackAnimal(id, damage)`, then `world.lootCarcass(id, sink)`.

## 7. Files that must not be overwritten / merged
`src/civilization/**`, `tests/civilization/**`, `docs/*`. Harness-only, do NOT merge: `harness/package.json`, `harness/tsconfig*.json`, `harness/eslint.config.js`.
Project needs: TS strict + `noUncheckedIndexedAccess`, ES2022, `Bundler` resolution, Vitest.

## 8. Integration steps
1. Copy `src/civilization/`, `tests/civilization/`, `docs/` into the merged repo.
2. Write adapters from Claude 1/2 modules to the ports in §2.
3. Create one `WorldSystem`, set `tribeSites`/`regions` to real coordinates, call `update(dt)` each frame.
4. Render `world.wildlife.views()` / `viewsNear(center, r)`, `world.civ.villagers.list()`, `world.civ.trade.caravans()`, `world.siteViews()`.
5. Register with the save system; on load call `deserialize`.
6. Run `npx vitest run tests/civilization`, then fix adapter mismatches only.

See also: `WILDLIFE_INTEGRATION.md`, `QUESTS_AND_STORY.md`.
