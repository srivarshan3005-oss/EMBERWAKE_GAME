# EMBERWAKE Interface Contract (canonical — owned by Claude 1)

Rules: additive changes only; never rename/remove members; never register a second implementation of a Foundation service; import shared types only from `@/shared/**`. Missing something? Document the proposal in your PHASE_HANDOFF.md instead of editing Foundation files.

## 1. Writing a module
```ts
// src/gameplay/inventory/InventoryModule.ts
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export class InventoryModule implements GameModule {
  readonly id = 'inventory';
  readonly dependsOn = ['save', 'player', 'ui', 'input'] as const;
  init(ctx: GameContext) {
    const inv = new Inventory();                       // implements IInventoryService + Saveable
    ctx.services.register(Tokens.Inventory, inv);
    ctx.services.get(Tokens.Save).register(inv);
  }
  fixedUpdate(dt: number) {}                           // simulation
  update(frame) {}                                     // UI / visuals / key presses
}
// src/gameplay/index.ts → export const gameplayModules = [new InventoryModule(), ...]
```

## 2. Services (`Tokens`)
| Token | Interface | Provider |
|---|---|---|
| `Game` | `IGameState` (phase, era, playtime, `setEra`) | Claude 1 |
| `Ui` | `IUiService` (`root`, `toast`) | Claude 1 |
| `Input` | `IInputService` | Claude 1 |
| `Save` | `ISaveService` | Claude 1 |
| `World` | `IWorldService` (+`clock`) | Claude 1 |
| `Player` | `IPlayerService` | Claude 1 |
| `Interaction` | `IInteractionService` | Claude 1 |
| `Inventory` | `IInventoryService` | **Claude 2** (reserved) |
| `Research` | `IResearchService` | **Claude 2** (reserved) |
| `Npcs` | `INpcDirectory` | **Claude 3** (reserved) |
| `Quests` | `IQuestService` | **Claude 3** (reserved) |

Reserved interfaces live in `src/shared/contracts/extension.ts`. The owner may extend them additively.

## 3. Events (`GameEvents`)
Naming: `domain:event` camelCase. Foundation events: `game:phaseChanged`, `game:started`, `game:eraChanged`, `save:completed|failed|loaded`, `player:spawned`, `player:regionChanged`, `player:biomeChanged`, `world:ready`, `world:chunkLoaded|chunkUnloaded`, `world:featureRemoved`, `world:featureInteracted`, `world:hourChanged`, `world:dayChanged`, `interaction:focusChanged|performed`, `ui:toast`.
Add your own by declaration merging inside your module:
```ts
declare module '@/shared/events' { interface GameEvents { 'inventory:changed': { itemId: string; delta: number } } }
```

## 4. Save contract
Implement `Saveable` (`saveId`, `saveVersion`, `serialize`, `deserialize(data, storedVersion)`, optional `reset`) and `Save.register()` it in `init`. JSON-plain data only. Tolerate missing/old fields. `reset()` is called on New Game.
Reserved ids — Claude 1: `game`, `world`, `player`. Claude 2: `inventory`, `survival`, `crafting`, `construction`, `farming`, `settlement`, `research`. Claude 3: `npc`, `tribes`, `trade`, `economy`, `quests`, `wildlife`, `events`, `story`.
Registration order = apply order, so list `player`/`world` in `dependsOn` if you need them restored first.

## 5. Input
Standard actions: `moveForward|moveBack|moveLeft|moveRight|jump|sprint|interact|toggleView|pause|debug` plus reserved panel keys `inventory (I)`, `crafting (C)`, `journal (J)`, `map (M)`, `research (T)`. Read presses with `wasPressed()` in `update()`. Add keys with `input.bind(action, ['KeyX'])`. When you open a panel: `player.lockControls('yourId')` and `input.setGameplayEnabled(false)`; undo both when closing (pause/debug keys keep working).

## 6. Player hooks (never move the player yourself)
`teleportTo(x, z)`, `lockControls/unlockControls(owner)`, `setSpeedModifier(source, mult)` (1 clears; modifiers multiply), `setSprintBlocked(source, bool)`. Read `position`, `yaw`, `lookYaw`, `grounded`, `swimming`, `sprinting`, `isMoving`.

## 7. World queries
`getHeightAt`, `getSlopeAt`, `getRegionAt`, `getBiomeAt`, `isWater`, `queryFeatures(x,z,r)`, `getFeature(id)`, `removeFeature(id)` (persisted), `discoverRegion`, `clock.{hour,day,daylight,isNight}`, `spawnPoint`, `seed`. Region anchors/names: `@/shared/regions`; eras, communities, characters: `@/shared/lore`.

## 8. Recipes
**Gathering (Claude 2):** listen to `world:featureInteracted`; map `feature.kind` → item (tree→wood, rock→stone, ore_outcrop→ore, reed→fibre, bush→berries); `inventory.add(...)`; if the feature is consumable call `world.removeFeature(feature.id)`. The Foundation shows a fallback "You study the X" toast only while no one listens to that event.
**Custom interactables (Claude 2/3):** `Interaction.register({ id, position, radius, prompt, onInteract })` for fixed objects; `registerProvider(...)` for moving ones (NPCs). Position NPCs/buildings with `world.getHeightAt`.
**Eras (Claude 2):** call `game.setEra(era)`; eras only advance; `game:eraChanged` fires.
**Rendering your objects:** add to `ctx.render.scene`; remove and `dispose()` geometry/materials in `dispose()`.

## 9. Files nobody else may overwrite
`src/core/**`, `src/shared/**` (except additive edits agreed with the coordinator), `src/modules.ts`, `src/main.ts`, `src/config/**`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.github/workflows/**`, `index.html`.

## 10. Team 1 additions (additive) — see `docs/TEAM1_FOUNDATION_INTERFACES.md`
`Tokens.Navigation` (walkability, A* paths, line of sight, terrain raycasts), `Tokens.Caves` (deterministic caves and
darkness), `WorldStreamingToken.getStats()`, events `world:chunkFailed`, `world:caveEntered`, `world:caveExited`,
`world:cavesChanged`. Existing members are unchanged.
