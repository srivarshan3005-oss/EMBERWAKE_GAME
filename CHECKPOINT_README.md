# EMBERWAKE — Claude 6 WORKING CHECKPOINT (NOT COMPLETE, NOT ACCEPTANCE-READY)

Built from EMBERWAKE-CLAUDE-6-TRULY-COMPLETE.zip plus the changes below. node_modules excluded; run `npm ci`.

## Implemented in this checkpoint
- Fixed the 13 TypeScript errors left by the previous pass (AudioModule, CharacterPreview, FlowModule).
- AudioModule rewritten: master/music/ambient/effects/UI buses, per-channel and global mute, persisted settings (src/audio/audioSettings.ts), single AudioContext, disposal; new mining, villager, settlement, mission and notification sounds; water and settlement ambience; lobby/exploration/mission music modes.
- Single GraphicsController (src/game/GraphicsController.ts) replacing the inline applySettings: presets, render distance, rendering scale, frame cap (enforced in GameLoop), adaptive resolution, live shadow toggle (sun, terrain, trees), particle/environment levels, mobile mode. Sky/fog range keeps its startup size until restart.
- SettingsManager + tabbed SettingsScreen (Graphics, Controls, Accessibility, Audio): sensitivity sliders, invert Y, key remapping with conflict refusal, restore defaults, UI scale, larger text/controls, reduced motion, high contrast, clear feedback. v2 settings store with v1 migration. U and Y shortcuts preserved.
- DomInput no longer swallows keys typed into text fields.

## NOT done
- Character customization expansion (faces, equipment, outfits, profiles).
- Audit/completion of science, civilization, Humanity Registry, inventory/crafting and mission screens.
- Touch: Build/Character/Menu buttons, layout/safe-area and pointer-cancel audit.
- Camera-movement-strength setting is stored but nothing consumes it yet.
- No new feature-specific tests. Docs/release notes not updated.
- No browser or Android testing performed.

## Checks actually run
- npm ci from existing lockfile: succeeded.
- Baseline (before edits): integrity pass, eslint clean, vitest 438/438, tsc 13 errors.
- After edits: `tsc --noEmit` clean and `eslint .` clean (last run).
- NOT re-run after edits: vitest, integrity check, production build.
