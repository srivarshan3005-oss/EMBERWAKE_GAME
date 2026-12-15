# EMBERWAKE — Ultimate World Game: Phase 1 Implementation

## Baseline and scope

This phase continues from `EMBERWAKE-GREAT-PETRIFICATION-CINEMATIC-UPGRADE-v0.3.1.zip`.
It preserves the existing Vite + TypeScript + Three.js architecture, player controller,
world generation, gameplay/civilization modules, cinematic intro, and IndexedDB save system.

## Implemented in this phase

### 1. Local guest profile

- Added a local guest display-name field (18 characters maximum, whitespace-normalized).
- The name is persisted in browser `localStorage` under `emberwake.profile.name`.
- The UI explicitly identifies this as a local profile on this device, not a secure account.
- If browser storage is unavailable, the game continues with a session-only default name.

### 2. Survivor outfit selection

- Added three original field-jacket palettes: Moss, Rust, and Slate.
- The selection updates the existing 3D player avatar's shared PBR cloth materials through a typed game event.
- The selected palette is persisted locally under `emberwake.profile.outfit`.
- This is a color palette selection, not a full character creator or skeletal asset pipeline.

### 3. Three independent local save slots

- Added active-slot selection and slot listing to the save service contract.
- Added three named journey slots plus an `Existing Quick Save` option that preserves access to the prior `autosave` slot.
- New/continue/manual save/export/import and autosave now use the selected active slot when no explicit slot is supplied.
- SaveManager validates slot IDs (1–128 characters) and reports storage listing failures without crashing the game.
- Added a SaveManager regression test for independent slot round-trips and slot listing.

### 4. Existing Phase 1 gameplay integration retained

- Resource gameplay targets map into the normal E-key interaction system.
- The resource-node visual module uses the same gameplay resource manager as the gathering action.
- Resource depletion and respawn remain owned by the gameplay resource manager.

## Acceptance criteria

- [x] Local guest profile is clearly distinguished from an online account.
- [x] Outfit palette change updates the in-world survivor materials.
- [x] Three save slots use separate storage keys.
- [x] Autosave follows the selected slot.
- [x] Existing player movement and world modules are preserved.
- [x] Regression test source added for multi-slot save behavior.
- [ ] Runtime browser verification of profile and outfit selection.
- [ ] Execute Vitest, ESLint, TypeScript typecheck and Vite production build.
- [ ] Windows 11 and low-end GPU playtest.

## Not implemented by this phase

This phase does not claim completion of human revival, full NPC pathfinding/autonomous settlement work,
large-scale ocean/boat gameplay, all requested world regions, full audio production, authored rigged
character animation, multiplayer, or action-combat systems. Those require separate playable milestones.
