# EMBERWAKE — Release Documentation Map

Use these files for the current v0.6.1 status:

- `EMBERWAKE-v0.6.1-REPAIR-REPORT.md` — current patch scope, integrity audit and limitations.
- `EMBERWAKE-v0.6.0-RELEASE-REPORT.md` — original experimental multiplayer scope and limitations.
- `TEST_REPORT.md` — exact checks performed and checks still blocked.
- `FEATURE_REGISTRY.md` — current system-by-system completeness status.
- `multiplayer/DUO_COOP.md` — manual WebRTC setup, supported shared actions, safety and test checklist.
- `BASELINE_AUDIT.md` — source inventory and original audit findings.
- `IMPLEMENTATION_ROADMAP.md` — remaining ordered development gates.
- `WINDOWS_11_SETUP.md` — setup and verification instructions.
- `../ASSET_LICENSES.md` and `../ASSET_CREDITS.md` — asset/dependency licence notes.

## Release history

- v0.6.1: repaired reported TypeScript/lint/test expectations, added source/document-link integrity preflight, protected local files from accidental Git commits, and clarified Pages preflight. End-to-end browser and two-device tests remain unverified.
- v0.6.0: experimental two-peer WebRTC Duo path, bounded protocol validation, remote avatar snapshots, host-validated supported shared actions, shared-state snapshot transfer and guest save-slot isolation. End-to-end multiplayer remains unverified.
- v0.5.0: selected-world seed propagation and corrected technology/settlement regression expectations.
- v0.4.0: fresh-journey save reset integration repair.
- v0.3.2: supplied Phase 1 checkpoint.

Earlier handoffs and reports are historical. In case of conflict, use the current v0.6.1 repair report, test report and feature registry.


## v0.6.2 — Phase 1 shell foundation

Added a versioned local settings store, live graphics presets, interface scale, reduced-motion setting, loading/help/credits panels, save-and-return pause action, settings regression tests and updated Playwright smoke selectors. Full verification remains pending after an incomplete `npm ci`; see `docs/PHASE1_IMPLEMENTATION_REPORT.md`.


## v0.6.3 — Phase 2 science and crafting

Adds staged pottery production (wet shaping, drying, kiln firing), copper ore preparation before smelting, plant-ash flux preparation for the simplified glass batch, recipe process notes, nine experiment protocols and an interactive experiment section in the Research panel. Adds content-integrity and crafting regression test source. Syntax parsing and a separate authored-data integrity harness passed; clean npm verification and browser smoke remain unverified because dependency installation timed out. See `PHASE2_IMPLEMENTATION_REPORT.md`.


## v0.6.4 — Phase 3 civilization automation

Adds a craftsman specialization, automatic job demand for queued production, persistent workshop orders, material reservation/refunds, completed and fuelled station checks, and worker reassignment recovery. See `PHASE3_IMPLEMENTATION_REPORT.md`.

## v0.6.7 Phase 6 — world-space exploration

Adds seeded island height overlays shared by collision and rendering, distance-managed island terrain and grapple anchors, a steerable boardable skiff with shore landing checks, and an eased vertical grapple traversal with a visible tether. Phase 6 uses its own save section and leaves Phase 4/5 save versions intact. Full browser/GPU/mobile verification and a physical rope solver remain outstanding. See `docs/PHASE6_WORLD_INTEGRATION.md`.


## v0.6.9 — mobile touch upgrade

Adds the full on-screen action pad (JUMP, USE, HIT, HOOK, TETHER, CROUCH, RUN and VIEW), responsive safe-area-aware layouts, hold/release input safety, a scrollable game menu and a flex-based touch-friendly frontier panel. Adds `scripts/mobile-smoke.py` for full application touch-only crafting and voxel building checks. The actual TouchControls/InputState component was exercised in Chromium at 412×915, 844×390 and 667×375: crouch hold/release, action routing, joystick axes and layout bounds passed. The full app smoke, complete npm checks and real phone hardware tests remain unverified because dependency installation timed out in this environment. See `docs/MOBILE_TOUCH_CONTROLS.md`.

## Claude 5 — human revival, characters and civilization restoration
Adds `src/revival/` (petrified humans, 24 original characters, science-gated revival, 13 skills, NPC routines and social systems, eight buildings, settlement tiers, story/missions/lore, Humanity Registry on **U**), new items/recipes/techs/blueprints, appearance-aware villager rendering and distinct models for the new buildings. Final pass: balanced the first-revival tech path (no pottery/charter detour), added next-step guidance and a mission tracker, one-time knowledge for finds/samples/wakings, orphan recovery for damaged saves, registry keyboard/touch/layout work, and browser verification. See `docs/HUMAN_REVIVAL_AND_RESTORATION.md`.
