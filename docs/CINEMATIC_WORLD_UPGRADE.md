# EMBERWAKE v0.3.0 — Cinematic Character and World Presentation Upgrade

## Baseline and preservation

This upgrade is merged into the supplied `EMBERWAKE-MASTER-EDITION-v0.3.0.zip` source. The project remains TypeScript + Vite + Three.js, module-oriented, offline-first and local-save-first. The existing player controller, movement motor, camera rig, collision handling, world generator, gameplay/civilization modules and save format were not rewritten.

## Implemented

### Player character

`src/player/PlayerAvatar.ts` now creates an original survivor character entirely from Three.js procedural geometry and PBR materials. It includes a shaped torso, face/eyes/nose/hair, layered field jacket, utility belt, shoulder panels, backpack, harness, bedroll, pouch, trousers, knee details, gloves and boots. Arms and legs swing independently during movement; the body has subtle idle breathing and head movement.

This is a more detailed stylized-realistic procedural character. It is not photorealistic, motion-captured or equivalent to a professionally rigged scanned character. No external character assets or paid asset services are required.

### Opening cinematic

`src/expansion/CinematicIntroModule.ts` adds an original 18-second camera sequence on New Game. It uses four evolving landscape/character camera positions plus a final hero frame, title captions, letterbox bars, a temporary cinematic focal length, and a visible Skip control. F also skips; Escape retains its normal pause behavior. It locks player controls while playing and releases the same lock when complete. Continue-game loads do not replay the intro.

### World presentation

`src/expansion/WorldAtmosphereModule.ts` adds:
- Three procedural, overgrown human-era landmarks around the initial play area: a broken observatory arch, collapsed transit gate and signal-tower remnant.
- Seed-derived grass placement with lightweight per-frame wind sway.
- Drifting ambient motes that become more visible at night.
- Rebuild of seeded set dressing when a world starts/loads, using the active player position and current world seed.

`src/world/SkyLighting.ts` adds a procedural vertical sky gradient and an instanced horizon cloud bank that responds to the day/night lighting cycle.

`src/game/FlowModule.ts` and `src/ui/UiModule.ts` update the title/menu presentation to “EMBERWAKE — THE GREAT PETRIFICATION” and a more cinematic layout.

## Engineering decisions vs research-derived context

The broad goals of environmental storytelling, hybrid procedural/authored world design, low-cost instancing, deterministic world dressing and preservation of the modular architecture are aligned with the supplied Deep Research direction. The exact survivor model proportions, prop compositions, opening shot timing and visual implementation are engineering/design decisions made in this upgrade; they are not claims copied from the research report.

## Verification status

- Supplied v0.3.0 ZIP integrity: passed (`ZipFile.testzip()` returned no corrupt entry; 232 archive entries including directories).
- Source changes: merged into a v0.3.1 project tree; original architecture and save schema preserved.
- TypeScript syntax parsing: passed for 157 TypeScript files under `src/` and `tests/` with TypeScript 5.8.3; zero syntax diagnostics.
- Local source imports: passed a static scan; no unresolved `@/` or relative imports.
- Dependency install: `npm ci` timed out while resolving packages in this environment. The incomplete `node_modules` tree was excluded from release packaging.
- Full TypeScript typecheck: not yet verified.
- ESLint: not yet run.
- Vitest: not yet run.
- Vite production build: not yet run.
- Browser/GPU, cinematic skip, controller hand-off, saved-world and Windows 11 run: not yet verified.

A passing archive integrity check is not a gameplay test. The new visuals use additional draw calls and per-frame instance updates; low/medium/high profiles still require real-device profiling. No FPS or photorealism claim is made.

## Next quality gate

On the target Windows 11 environment, run:

```powershell
npm ci
npm run verify
npm run dev
```

Then visually inspect the player from front/side/back, test movement/jump/sprint and camera, start a New Game and skip the opening with each supported key/button, Continue a saved world, and traverse away from the spawn region to check grass repositioning and world performance.
