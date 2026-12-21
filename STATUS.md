# EMBERWAKE status (single source of truth; older report files are pending consolidation)

Baseline (software-rendered sandbox): tsc + eslint clean; Vitest 131 files / 1300 tests; build OK; server tests 24/24 (earlier run); gameplay E2E g1 19/19, g5 8/8, g6 3/3 (g2-g4 96 total earlier).

- [x] R1 voice: remote mic state persisted + heartbeat + analyser retry (unit-tested). t7 27/27 five runs in a row (136-173 s each) after fixing two test races (host mic wait; movement check waits for movement).
- [x] R1 tool-gated prompt: "Chop Broadleaf Tree (needs axe)" (unit-tested)
- [~] R1 co-op t6 (four players): cannot finish in sandbox; owner to run on a PC
- [~] R2 characters: GLB pipeline + `GlbCharacterBody` + CC0 KayKit mannequin/clips work (opt-in `?body=glb`, fallback tested). The free body is a stylised chibi toy with no face, NOT realistic; procedural body remains default. Owner decision needed (see docs/screenshots).
- [x] R2 (direction a): procedural body improved: fingers+thumb, smoother limbs, deltoids, calves, braid + mohawk hair; GLB stays opt-in (?body=glb). Remaining flaws: bulky pack/shoulder pads, chunky boots, braid hidden by pack from behind.
- [ ] R3 AO, KTX2/Meshopt, style toggle in Settings, 4K check
- [ ] R4 revival/transport/regions/story/saves/NPC-life tests
- [ ] R5 multiplayer two-session, mobile
- [ ] R6 GitHub-main branch + PowerShell push, report consolidation, bundle grouping
