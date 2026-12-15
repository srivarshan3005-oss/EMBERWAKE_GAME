# Claude 3 — Character, Movement, Animation, Traversal and Exploration

Scope: player character, movement, camera, animation, petrified-human revival and exploration, integrated into the existing EMBERWAKE modules (no second controller, input manager, camera or animation system exists).

## Windows 11 PowerShell setup

Requirements: Node.js 20.19+ (22 LTS recommended), npm 10+, a WebGL-capable browser.

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
npm ci
npm run verify      # integrity + typecheck + lint + tests + production build
npm run dev         # open the printed Local URL (base path /EMBERWAKE/)
```

`.\scripts\run.ps1` performs the install and starts the dev server as before.

## What changed and where

| Area | Files |
| --- | --- |
| Movement | `src/player/PlayerMotor.ts` (diving), `src/player/PlayerModule.ts` (traversal, breath, impact, solid buildings), `src/character/traversal.ts` (vault, climb, mantle) |
| Camera | `src/player/CameraRig.ts` (collision march, view transition, sensitivity, invert, zoom, scripted shots, sprint FOV, shake) and `src/character/cameraDirector.ts` (cinematic paths) |
| Animation | `src/character/animation.ts` (procedural skeleton blending, action layers, landing squash, carry overlay), `src/player/PlayerAvatar.ts` (articulated skeleton, appearance, held tools) |
| Appearance | `src/character/appearance.ts` (validated model, presets), panel in `src/character/CharacterPanel.ts` |
| Revival and exploration | `src/character/petrified.ts`, `src/character/exploration.ts`, `src/character/placement.ts`, `src/character/CharacterVisuals.ts` |
| Glue | `src/character/CharacterModule.ts` (registered in `src/modules.ts`) |
| Data | `src/gameplay/data/{items,recipes,tech}.ts`: thaw tonic, serum, elixir; techs Revival Science, Thaw Refinement, Deep Revival |
| Other modules (small hooks) | `civilization/wildlife.ts` (`stealth` multiplier), `multiplayer/RemotePlayerAvatar.ts` (uses the new avatar crouch pose), `input/InputState.ts` and `input/TouchControls.ts` (new bindings and buttons), `ui/UiModule.ts` (quick-pad CSS) |

## Controls

PC: WASD move, Shift sprint, Space jump / vault, Ctrl crouch (hold while swimming to dive), E interact, **X gather nearest resource**, C craft, B build, I inventory, M map, V view, **U survivor panel**, scroll zoom. Existing bindings are unchanged.

Touch: joystick, look zone, Jump, Sprint, Crouch, Use plus a quick pad: GATHER, CRAFT, BUILD, BAG, MAP, ME. Pointer ids keep joystick, look and buttons independent (multi-touch). The survivor panel scrolls with `touch-action: pan-y`.

## Movement and traversal rules

- Fixed 60 Hz simulation (existing `GameLoop`); walking distance is tested at 30/60/144/240 fps and with jitter.
- Acceleration is damped, slopes above `MOTOR.maxSlope` block walking, steps up to 0.45 are walked.
- **Vault:** jump toward a rock, ore outcrop or terrain ledge between 0.55 and 1.35 high with a free landing beyond.
- **Climb:** push into a terrain cliff taller than 1.3 and up to 7 units for 0.18 s. W climbs, S or Ctrl descends, Space leaps away. Costs stamina and stops when exhausted. Taller cliffs show "too high".
- Not possible while carrying a crate, swimming or with controls locked.
- **Swimming and diving:** deep water swims; holding crouch dives to about 3.4 below the surface. Breath drains only when the eyes are under water (24 s), refills on the surface (3 s) and drowns at zero (9 HP/s). A breath bar appears when needed.
- **Fall damage:** landing faster than 15 units/s (about 4.7 units of drop) deals 4 HP per extra unit/s. Water landings are safe.
- **Buildings:** completed houses, halls, towers, walls and workshops block walking and the camera (footprint boxes). Campfires, farm plots, bridges and similar open structures stay walkable.
- **Stealth:** crouching scales wildlife notice and aggression ranges to 0.45, sprinting to 1.3.
- **Respawn:** clears traversal, carried crate, breath, pending stamina and impact. Camera settings and appearance are not reset.

## Camera

Collision march against terrain, features (trees, rocks, ore, pillars) and building volumes, a smooth first/third transition (0.3 s), look sensitivity (0.25–2.5), invert Y, zoom (2.2–9, scroll or panel slider), sprint FOV, impact shake, interaction/portrait/cinematic shots with smooth blend-in and release, and an underwater tint when the camera is below the surface. Sensitivity, inversion and zoom persist in `localStorage` (`emberwake.camera.v1`).

## Animation

Procedural clips (no external assets, so no missing references): idle, walk, run, sprint, jump, fall, landing squash, crouch and crouch-walk, climb, vault, swim, dive, carry, gather (chop, mine, forage, fish), craft, build, interact, examine, revive, reaction, death, recover, celebrate. Locomotion is weight-blended; actions are layered with priorities and always fade out unless held (death). Tools appear in hand during gathering, building and research, and a torch appears at night when owned.

## Petrified humans and revival

Original premise: people turned to stone by the "Stillfall". About 18 are placed deterministically per world seed (3 near the start, the rest at ruins, research sites and abandoned cities). Walk near to discover, interact to examine (gives knowledge), then revive when you hold the thaw agent for their stone grade and have researched its technology:

| Grade | Agent | Technology |
| --- | --- | --- |
| 1 shallow | Thaw Tonic (campfire) | Revival Science |
| 2 deep | Thaw Serum (campfire) | Thaw Refinement |
| 3 total | Thaw Elixir (laboratory) | Deep Revival |

Revival consumes the agent, plays a cinematic thaw sequence and creates a real villager through the existing civilization system (role, job, skill boost, trait, relationship). Revived survivors can be talked to once for a gift and a lead toward another survivor.

## Exploration

Ruins, abandoned cities, research sites, hidden caches (search to uncover), environmental clues (point at survivors), rich resource patches, and carryable supply crates (carry slowly, deliver to a settlement structure to fill the stockpile). Discoveries award knowledge through the existing science system. Everything is generated from the world seed and saved with progress.

## Save compatibility

Section `character` (version 1): appearance, exploration progress, petrified state, talked-to survivors. Saves without the section load with defaults; corrupt sections are ignored; progress for a different world seed is ignored. The existing `player` save section is unchanged.

## Verification actually performed

Run in the build environment (Linux, Node, headless):

- `npm ci` from `package-lock.json`, then `npm run verify`: project integrity check, `tsc --noEmit`, ESLint (`eslint .`, 0 problems), Vitest **43 files, 473 tests passed**, production `vite build` succeeded.
- New automated tests (`tests/character/*`, 38 tests): animation states, priorities, death and recovery; appearance validation; vault, climb, mantle and refusal cases through the real `PlayerController` on a cliff world; diving, breath drain, drowning and recovery; fall damage; stealth; building collision; respawn reset; camera collision, shots, view transition, sensitivity; frame-rate independence using the real `GameLoop`; discovery, examination, revival, exploration, crates; save round trips with corrupt data; camera settings persistence; a full booted-module scenario (discover, examine, revive, talk, loot, carry, deliver, die, recover).
- ZIP integrity: `unzip -t`, then the extracted archive was installed with `npm ci` and `npm run verify` again.

## NOT verified

- No real browser or WebGL session was run: visual quality, animation appearance, camera feel, underwater tint, statue and site rendering, and the cinematic have **not** been seen on screen.
- No Android or touch-device test was performed; touch layout and the quick pad are untested on hardware.
- Multiplayer (Claude 7) was not run end to end; remote players use the new avatar through the unchanged snapshot protocol, and appearance is not synchronised.
- Real-world balance (distances, thaw costs, fall damage) needs playtesting.

## Known limitations

Vaulting and climbing apply to terrain and low rocks or ore, not to buildings. Structure collision uses footprint boxes, not meshes. Underwater is a tint, not fog or caustics. Stealth only changes wildlife notice ranges.
