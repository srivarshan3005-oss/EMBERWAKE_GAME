# EMBERWAKE — Ultimate World Game: v0.3.1 Audit and Implementation Log

## Baseline

- Input archive: `EMBERWAKE-GREAT-PETRIFICATION-CINEMATIC-UPGRADE-v0.3.1.zip`
- Package version: `0.3.1` (confirmed from `package.json`)
- Extracted archive files: 191
- TypeScript files under `src/` and `tests/`: 158
- Compared with `EMBERWAKE-MASTER-EDITION-v0.3.0.zip`: 3 files added, 10 files changed, 0 files removed.
- Existing architecture and the previous cinematic upgrade were retained.

## Source layout found

- `src/core/`, `src/shared/`, `src/config/`: game composition, events, typed contracts and configuration.
- `src/player/`, `src/input/`, `src/interaction/`: movement, camera, keyboard/touch input and interaction targeting.
- `src/world/`: procedural terrain, streamed chunks, features, climate and sky lighting.
- `src/gameplay/`: inventory, resource nodes, crafting, construction, farming, science, research, survival and settlement.
- `src/civilization/`: villagers, needs, skills, jobs, relationships, tribes, economy, trade, diplomacy, wildlife, world events, quests and story.
- `src/expansion/`: Frontier content, movement/survival adapters, creature visuals, game panels, cinematic intro and world atmosphere.
- `src/save/`: IndexedDB-backed save manager and storage adapters.
- `src/ui/`, `src/game/`: HUD, panels and game flow.
- `tests/`: unit and integration-oriented suites for the foundation, gameplay, civilization, interaction, input, player, world and saves.

## Existing systems retained

The project is a single Vite + TypeScript + Three.js browser game with one `Game`, one scene, a module manager, typed service registry, event bus, one player controller, one procedural world and one save manager. The architecture is offline-first and uses browser-local persistence.

The source includes:

- Third-person movement, mouse-look camera, jumping, sprinting, crouching and touch controls.
- A procedural 2048-unit world with streamed chunks, terrain/biomes/regions, world features, day/night, climate and weather.
- Inventory, item definitions, resource node definitions, tool checks, resource depletion/respawn and save serialization.
- Crafting, construction, farming, experiments, research and technology unlocks.
- Survival vitals, settlement structures, work orders and stockpile support.
- Villager simulation, jobs, needs, skills, relationships, tribes, trade, diplomacy, wildlife, events, quests and story state.
- Cinematic intro, procedural survivor character, atmospheric world dressing and title/menu presentation from v0.3.1.

Presence in source is not proof that every feature is fully exposed or playable in the browser. The combined game still needs runtime verification.

## Confirmed integration gap and implementation

### E-key resource gathering

Before this change, `GameplayModule.getInteractables()` returned nearby resource targets, and `GameplayModule.perform()` already implemented the `gather` action. However, `InteractionModule` filtered its gameplay provider to structures only. This prevented those resource targets from entering the normal E-key interaction list.

Implemented in this working tree:

1. Added `toGameplayInteractable()` to map gameplay resource targets into the foundation interaction contract.
2. Resource targets now produce a `Gather <resource>` prompt and invoke `gameplay.perform(id, { type: 'gather' })`.
3. Success/failure feedback is emitted through the existing toast event.
4. Existing structure actions continue to use the same adapter path.
5. Added tests for the resource mapping and unsupported target filtering.

### Resource visibility

Added `ResourceNodeVisualModule` and registered it in `src/modules.ts` after the gameplay module.

- It reads the same `ResourceNodeManager` used by gathering; it does not invent a separate decorative resource state.
- Nearby active resource nodes are displayed with shared geometries/materials and instanced meshes.
- Depleted nodes are removed from the visible set after the authoritative `resource:depleted` event.
- Nodes return to the visible set when the existing resource manager respawns them and the periodic nearby refresh runs.
- Resource visuals are rebuilt around the player to limit the active set and draw calls.

This is a source implementation, not yet a browser-verified feature. Ground alignment, density, overlap with procedural world features and frame cost still require visual playtesting.

## Research use and design separation

### External research consulted

- Official Garena Free Fire site: broad lobby presentation, character choice, movement polish and mobile accessibility.
- Official One Piece site: broad travel, discovery, new locations and companion/adventure framing.
- Official Attack on Titan portal: broad environmental scale and cinematic presentation.
- Official Dr. STONE site: broad petrification, revival and science-led civilization rebuilding premise.
- MDN Three.js guide: browser 3D scene fundamentals (camera, lighting, materials and animation).

These sources inform high-level design goals only. EMBERWAKE must not copy protected characters, costumes, maps, dialogue, music, story scenes, logos or distinctive visual equipment. Weapon-making and weapon-use systems are not part of this implementation direction; action tension can instead use traversal, environmental hazards, creature avoidance and non-graphic puzzle encounters.

### Engineering decisions (not claims from research)

- Use the existing `GameModule` and typed service/event architecture rather than replacing the engine.
- Make the gameplay resource manager the source of truth for both gathering and visible resource nodes.
- Use instancing and a bounded nearby radius for resource visuals.
- Keep local guest profiles and saves distinct from server accounts or cloud synchronization.
- Keep multiplayer separate until a genuinely working, sustainable free networking design is implemented.

## Static checks performed in this environment

| Check | Result |
|---|---|
| ZIP extraction | Passed |
| ZIP file inventory | 191 files |
| TypeScript syntax parse (158 source/test files) | 0 syntax diagnostics using global TypeScript 5.8.3 transpile parser |
| Relative and `@/` local import existence scan | 0 unresolved local imports |
| `npm ci` | Timed out while fetching dependencies |
| `npm ci --offline` | Failed: required package tarball not cached (`ENOTCACHED`) |
| `tsc --noEmit` | Blocked: missing `node` and `vite/client` type definitions |
| ESLint | Not run (dependencies unavailable) |
| Vitest | Not run (dependencies unavailable) |
| Vite production build | Not run (dependencies unavailable) |
| Browser/GPU/Windows 11 playtest | Not run |

A syntax parse is not a typecheck. A static import scan is not a production build. No FPS, browser stability or end-to-end gameplay claim is made.

## Not yet implemented or verified against the full brief

- Local profile creation, character customization and a true interactive 3D lobby flow.
- Rigged/skeletal animation, professional authored character/environment assets and original audio pipeline.
- Complete opening sequence including the global petrification event and a fully animated awakening transition.
- End-to-end petrified-human investigation and revival gameplay.
- Full NPC navigation/pathfinding, rich schedules, dialogue and autonomous work visible in the world.
- Complete island/ocean/boat/sailing gameplay and all requested world regions.
- Full environmental challenge and non-graphic action encounter progression.
- Comprehensive settings/accessibility UI and tested input remapping.
- Multi-slot save UX and browser recovery playtests beyond the existing save infrastructure.
- Actual Windows 11 run, complete dependency installation, typecheck, lint, tests, production build and browser/GPU validation.
- Public GitHub repository creation/update and GitHub Pages deployment.

## Next acceptance gates

1. Install locked dependencies on a network-enabled Windows 11 machine or CI runner.
2. Run `npm run verify` and fix every reproducible type/lint/test failure.
3. Run the browser and verify: New Game → cinematic skip → move/jump/sprint → approach visible resource → E gather → inventory change → craft → construct → save → refresh → continue.
4. Verify depleted resource visibility and respawn persistence across save/load.
5. Profile low/medium/high settings on ordinary laptop hardware; record measured results, not target claims.
6. Implement and test local profile/lobby, revival, NPC work and settlement world-state progression in subsequent playable phases.
7. Publish only after the complete release gates pass; verify the actual Pages URL before calling it live.
