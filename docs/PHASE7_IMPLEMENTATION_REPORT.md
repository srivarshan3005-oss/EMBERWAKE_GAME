# EMBERWAKE v0.6.8 — Phase 7 implementation report

## Scope

Phase 7 completes the next playable layer on top of the v0.6.7 Phase 6 checkpoint. It keeps the existing Three.js/Vite/TypeScript composition root, offline-first runtime, Phase 4/5/6 save contributors, existing construction inventory, and the Phase 6 island height/collision sampler.

## Implemented

### Physical grapple traversal

- Replaced the previous eased traversal arc with a bounded, sub-stepped rope constraint solver.
- The rope has an anchor, a world-space player position, a rope length and a world-space velocity.
- Gravity and directional input create pendulum motion; the solver projects the player back to the rope sphere and removes outward radial velocity when the rope becomes taut.
- Terrain contact is tested against the same world height query used by Phase 6. Landing releases the rope at the ground surface.
- Manual release carries bounded horizontal and vertical swing velocity into the player controller through its new `applyImpulse` hook.
- F/HOOK attaches or releases; Space releases. The Phase 5 Q creature tether remains separate.

### Harbors, ports and ship cargo transfer

- Each generated island receives a deterministic harbor location and a visible timber pier with a beacon.
- A skiff approaching a harbor at low speed docks automatically. The player can also board from the nearby shore/pier using E.
- E disembarks at the harbor shore when docked; the player is kept on the boat deck while steering.
- The Expeditions panel displays the current harbor and provides a cargo transfer action.
- Only items known to the normal player inventory catalogue are transferred. Inventory capacity is respected; leftovers and specialty materials remain in ship cargo.
- Ship cargo removal is bounded and cannot create negative quantities.
- The Phase 6 save section remains version 1. Its new `dockedPortId` field is optional, so earlier Phase 6 saves continue to load. The ship's existing position and heading remain persisted.

### Live settlement siege and defense

- Added a deterministic three-wave siege state machine with scouts, raiders and breakers, increasing wave pressure, melee defense, structure targeting and a settlement core integrity value.
- Enemies move toward completed structures inside the settlement radius; when no eligible structures remain, they advance on the core.
- Raiders apply real damage through the existing construction system. Destroyed structures are removed using the existing structure damage pathway, so the remaining world/save system sees the result.
- Completed watchtowers automatically target and damage approaching attackers.
- Added the Retractable Spike Trap blueprint, fortification research unlock and its own low-poly construction visual. Completed traps damage nearby attackers with a cooldown.
- Press R / the existing HIT action to strike a nearby attacker. The encounter is non-graphic.
- The siege UI shows wave, attackers, defeated count and core integrity, with the live status and attacker health refreshed while the panel remains open. It reports wave transitions, victory and breach.
- Siege state is stored in a separate `phase7-siege` version 1 save section, including the exact remaining intermission timer. Construction damage uses the existing construction save contributor.

## Controls and play loop

| Action | Control |
|---|---|
| Board/leave the skiff near shore or harbor | E |
| Steer the skiff | WASD / movement joystick |
| Skiff speed boost | Shift / existing sprint action |
| Attach/release island grapple | F / HOOK |
| Release grapple | Space |
| Strike nearby siege attacker | R / HIT |
| Load ship cargo / transfer at harbor | Expeditions panel |
| Start a three-wave defense | Expeditions panel → Live settlement siege |

A normal siege requires an in-game day to have started. Difficulty scales gently with world day. Completed watchtowers and spike traps defend automatically while the player can also fight nearby attackers.

## Compatibility and integrity

- `exploration` save section: unchanged, version 1.
- Phase 5 adventure save section: unchanged.
- `phase6-world`: remains version 1; `dockedPortId` is optional and backward-compatible.
- `phase7-siege`: new version 1 save section.
- Existing construction structures and HP remain owned by the original construction save contributor.
- No network service, paid API, cloud account or third-party runtime service was added.
- Existing GitHub Pages/Vite base-path configuration is unchanged.

## Verification evidence

| Check | Result |
|---|---|
| Strict TypeScript compile of dependency-free Phase 7 traversal and siege systems | PASS |
| Dependency-independent runtime assertions for rope constraints, release velocity, ground contact, deterministic siege waves, defense damage, save round-trip, intermission resume, defended outcome and breach outcome | 27 assertions PASS |
| Cargo transfer runtime checks | 5 assertions PASS (bounded removal, exact remainder, empty-stack cleanup and unknown-item safety) |
| Project parser/import integrity | PASS — 188 source/test files, 798 local imports, 44 Markdown files, 3 links, zero parser diagnostics and zero integrity failures |
| ZIP integrity | PASS — verified with `unzip -t` on the final release archive |
| Full project `npm ci` | BLOCKED: dependency install timed out in this workspace |
| Full project typecheck, ESLint, Vitest, Vite production build | NOT VERIFIED: required packages/types were unavailable after the install timeout |
| Browser/WebGL/mobile playthrough | NOT VERIFIED in this environment |

The focused checks establish the isolated traversal/siege simulation logic only. They do not replace the full npm test suite or browser acceptance testing.

## Known limitations

- Siege navigation uses a deterministic direct approach to the nearest completed structure rather than a full navmesh or tactical pathfinder.
- Watchtowers and traps are functional gameplay systems but do not yet render projectile/trigger animations.
- Harbor placement uses a deterministic water search and generated timber pier; it is not a player-built harbor editor or a trading economy.
- Cargo transfer is between ship cargo and player backpack only; it does not yet support settlement stockpile routing or automatic crew logistics.
- Grapple anchors are the existing four generated island anchors per island; freeform anchor attachment and rope wrapping around geometry are not implemented.
- The ocean still uses the existing water renderer; no new animated ocean shader, wake system or wind-driven sail simulation is claimed.
- Full production build, browser interaction, touchscreen and hardware performance verification remain outstanding until dependencies can be installed and the game can be launched.
