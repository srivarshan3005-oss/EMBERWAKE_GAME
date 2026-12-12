# Gameplay module — integration guide (Claude 2: Phases 4–6)

The module is **headless game logic**. It owns no rendering, no input and no persistence layer. It
talks to the foundation through five small ports and exposes one factory, `createGameplay`.

> Claude 1's `ARCHITECTURE.md` / `INTERFACE_CONTRACT.md` were **not available** while this was written.
> The ports below are therefore **proposals**. If Claude 1 publishes different shapes, write thin
> adapters in the foundation; do not edit this module's internals.

## 1. Ports the foundation must provide (`src/gameplay/contracts/ports.ts`)

| Port | Methods | Notes |
|---|---|---|
| `WorldQueryPort` | `getBiomeAt(x,z)`, `getHeightAt(x,z)`, `isBuildable(x,z)`, `getWaterKindAt(x,z)` | Must be cheap; called per node-population cell and per placement sample. `BiomeId` uses the seven region ids from the master brief. |
| `EnvironmentPort` | `getAmbientTemperatureC(pos)`, `isRainingAt(pos)`, `getHourOfDay()`, `getDayIndex()` | Hour/day are declared for future use; current systems use only temperature and rain. |
| `PlayerPort` | `getPosition()` | The player controller stays Claude 1's. |
| `EventBusPort` | `emit(type, payload)`, `on(type, handler) → unsubscribe` | Typed by `GameplayEventMap`. A bus carrying a superset of events is fine. |
| `SaveRegistryPort` | `register(contributor)` | Gameplay registers one contributor: id `"gameplay"`, version `1`, JSON-safe data. |

```ts
import { createGameplay } from './gameplay';
const gameplay = createGameplay({ events, world, environment, player, saves }, { seed: worldSeed });
// every frame:
gameplay.update(dtSeconds);
```

## 2. What the foundation must call

1. **Chunk load/unload** → `gameplay.resources.populateArea(bounds)` / `unloadArea(bounds)`.
   Population is deterministic per `(seed, 8 m cell)` and idempotent. Depleted/partial nodes are remembered across unloads.
2. **Per frame** → `gameplay.update(dt)` (dt is clamped to 5 s).
3. **Player interaction (Phase 2)** → `gameplay.getInteractables(pos, radius)` returns ids, labels, positions and the
   action types that make sense right now; `gameplay.perform(id, action)` executes one. Range and stamina are enforced inside.
4. **Item use** → `gameplay.consume(itemId)`, `gameplay.drink()` (water kind at the player's position), `gameplay.refillWaterSkin()`.
5. **Crafting / building / research UI** → use `gameplay.crafting`, `gameplay.construction`, `gameplay.science` directly
   (`enqueue`, `place`, `startResearch`, `runExperiment`, …). All return discriminated results with a `reason`.
6. **Death** → listen for `player:died`; call `gameplay.vitals.respawn()` when your respawn flow completes.

## 3. Events emitted (see `contracts/events.ts`)

`inventory:changed`, `item:consumed`, `resource:gathered`, `resource:depleted`, `craft:completed`,
`structure:placed|completed|demolished|damaged`, `crop:planted|harvested|withered`, `vitals:critical`,
`player:died`, `research:started|completed`, `discovery:made`, `experiment:completed`, `era:advanced`,
`settlement:leveled`, `station:lit`.

## 4. Hooks for Claude 3 (villagers, trade, quests)

| Need | API |
|---|---|
| Population cap | `settlement.getHousingCapacity()`, `settlement.getStats()` (housing, comfort, defense, stations, counts) |
| Jobs | `getWorkOrders()` → `{kind: build\|water\|harvest\|refuel\|clear, targetId, position, priority}` |
| Executing jobs | `construction.addWork(id, amount)`, `farming.water(id)`, `farming.harvest(id, targetInventory)`, `farming.clearWithered(id)`, `construction.addFuel(id, inventory)` |
| Logistics | `construction.getStorage(id)`, `settlement.getStockpile()`, `settlement.findStorageWith(itemId)` |
| Quests / rewards | subscribe to events above; grant items with `inventory.add`, knowledge with `science.grantKnowledge` |
| Wildlife drops | `raw_meat` and `hide` exist as items but **nothing in this module produces them**; Claude 3's wildlife should `inventory.add` them |
| Tech/economy links | `science.isResearched(id)`, `science.getCurrentEra()`, `science.listTechs()` |

## 5. Save contract

`gameplay.serialize()` shape (version 1) is `{inventory, vitals, resources, crafting, construction, farming, science, settlement, stats}`.
`deserialize` validates everything first-class and **rolls back all subsystems** if any section is invalid
(covered by an integration test). Unknown item/tech/blueprint ids (content removed in a later version) are dropped with warnings, not fatal.
Saving resource nodes stores only *deviations* (depleted/partially struck nodes), not the whole world.

## 6. Adapter checklist for Claude 1

- [ ] `getBiomeAt` returns one of the seven `BiomeId` strings.
- [ ] `isBuildable` is false on water, steep cliffs and any reserved terrain.
- [ ] `getWaterKindAt` returns `'fresh'` for rivers/lakes/wetlands and `'salt'` for the sea.
- [ ] Event bus delivers synchronously (gameplay reacts to its own events inside `emit`).
- [ ] Save system passes the saved `version` back to `deserialize`.
- [ ] Call `populateArea` for chunks near the player before the first `update`.
