# EMBERWAKE Architecture (canonical — owned by Claude 1)

## Principles
- One Vite app, one `Game`, one scene, one save system, one player controller, one world.
- Every system is a `GameModule` with an `id` and `dependsOn`. Init order is computed from dependencies.
- Systems talk through **services** (typed tokens in `src/shared/tokens.ts`) and **events** (`src/shared/events.ts`). No module imports another module's internals across team boundaries; use `@/shared/**`.
- Logic is separated from rendering. Anything gameplay-relevant (terrain, physics, interaction targeting, saves) is pure TypeScript and unit-tested in Node; Three.js/DOM code is a thin layer on top.
- Static, offline, ₹0: no network calls anywhere.

## Directory ownership
| Path | Owner |
|---|---|
| `src/core/**`, `src/shared/**`, `src/config/**`, `src/save/**`, `src/input/**`, `src/player/**`, `src/world/**`, `src/interaction/**`, `src/ui/**`, `src/game/**`, `src/main.ts`, `src/modules.ts` | Claude 1 (Foundation) |
| `src/gameplay/**`, `tests/gameplay/**` | Claude 2 |
| `src/civilization/**`, `tests/civilization/**` | Claude 3 |
| root configs (`package.json` deps may be appended, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.github/**`) | Claude 1; others append dependencies only with coordinator approval |

## Module graph (init order)
```
save → game → ui → world → input → player → interaction → hud
        (Claude 2 modules: src/gameplay/index.ts)
        (Claude 3 modules: src/civilization/index.ts)
        → flow (menu / pause / new game / continue)
```
`src/modules.ts` composes everything. Claude 2/3 never edit it; they export arrays from their `index.ts`.

## Frame loop
Fixed 60 Hz `fixedUpdate(dt)` (simulation, only while phase = `playing`) → `update(frame)` once per rendered frame (visuals, UI, input edges; `frame.dt` is 0 unless playing, `frame.alpha` is the interpolation factor) → `lateUpdate` (input edge reset) → render. Gameplay logic goes in `fixedUpdate`; anything driven by key *presses* must be read in `update` (presses last one rendered frame, and high-refresh displays can have frames with no fixed step).

## Game phases
`boot → menu → playing ⇄ paused`. `IGameState.setPhase` emits `game:phaseChanged`. Input gameplay is only enabled while `playing`.

## World
- Square world 2048 × 2048 units, origin at the centre, +Y up, sea level y = 0. Yaw 0 faces −Z.
- `TerrainSampler` is the single source of truth for height/region/biome (deterministic per seed, 7 regions blended with domain warp; rivers; ocean beyond the edge).
- Streamed in 64-unit chunks (32 quads, 2-unit spacing). `WorldService` (logic) loads chunks around a focus and emits `world:chunkLoaded/Unloaded`; `ChunkRenderer` builds meshes under a per-frame time budget.
- Procedural **features** (tree, rock, bush, reed, ore_outcrop, ruin_pillar) have stable ids `<kind><:cx:cz:attempt>`; removals persist in the `world` save section.
- Day/night via `WorldClock` (20 real minutes per day) driving sky, fog, sun/moon, stars.

## Save system
`SaveManager` + `Saveable` sections in one IndexedDB envelope (`emberwake` DB, slot `autosave`). Sections apply in registration order (= dependency order). Late registrants get their stored section on registration. A section that throws is reset and reported, the rest still load. Autosave every 60 s, on pause and on returning to the menu.

## Performance notes
Quality presets (`low` on touch/≤4 GB devices): view distance 3/5/6 chunks, pixel ratio cap 1.25/1.5/2, shadows only on `high`. Instanced meshes for features; shared geometry/materials; per-chunk GPU buffers freed on unload. Measured in Node: terrain mesh ≈ 7 ms/chunk, features ≈ 1.5 ms/chunk, `heightAt` ≈ 2 µs.
