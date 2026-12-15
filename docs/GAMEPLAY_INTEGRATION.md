# EMBERWAKE gameplay integration — current foundation adapter

This is the current integration guide for the merged project. The older `docs/integration/GAMEPLAY_INTEGRATION-CLAUDE2.md` and `docs/PHASE_HANDOFF-CLAUDE2.md` document the original isolated gameplay subsystem and are retained as historical design/handoff records; their statements that the module is not integrated are not current.

## Composition and ownership

- `src/modules.ts` is the application composition root and registers `ClimateModule` before modules that depend on climate.
- `src/gameplay/FoundationGameplayModule.ts` is the foundation adapter and creates exactly one gameplay API via `createGameplay`.
- `GameplayApiToken` exposes that same API instance to UI, frontier construction and multiplayer adapters. Do not instantiate a second gameplay system.
- The foundation adapter maps the world, player, environment, event bus and save registry into the gameplay ports.

## Runtime lifecycle

1. The world and player modules initialize before gameplay.
2. `ClimateModule` provides `ClimateServiceToken`; gameplay and the HUD declare it as a dependency.
3. `FoundationGameplayModule.init` calls `createGameplay(ports, { seed: world.seed })` and registers its API.
4. World `chunkLoaded` and `chunkUnloaded` events populate/unload resource nodes for the matching 64 m chunk bounds.
5. World `seedChanged` reseeds the gameplay simulation streams.
6. `fixedUpdate(dt)` advances gameplay using the shared fixed-step game loop.
7. The Save module registers the gameplay contributor and calls its `serialize`/`deserialize` lifecycle.

## Rules for new integrations

- Import shared data contracts from `src/gameplay/index.ts` or the directly documented contract modules; avoid duplicating item, recipe, tech or blueprint registries.
- Use `GameplayApiToken` to obtain the existing API.
- Route interaction through the existing interaction/gameplay services so range, costs, inventory and validation remain centralized.
- Keep rendering in presentation modules; keep game rules in `src/gameplay/`.
- Persist new mutable state through the existing Saveable contributor contract and validate data during deserialize.
- For multiplayer, host-side actions must use the existing allowlisted authoritative path; peer snapshots are not a trusted save backend.

## Verification

Run `npm ci`, then `npm run check:integrity`, `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. A source-level integration does not establish visual/browser correctness; also use the manual Windows/browser acceptance checklist in `docs/TEST_REPORT.md`.
