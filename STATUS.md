# EMBERWAKE status (single source of truth; older report files are pending consolidation)

Baseline (software-rendered sandbox): tsc + eslint clean; Vitest 130 files / 1298 tests; build OK; server tests 24/24 (earlier run); gameplay E2E g1 19/19, g5 8/8, g6 3/3 (g2-g4 96 total earlier).

- [x] R1 voice: remote mic state persisted + heartbeat + analyser retry; unit-tested (fails on old code, passes now); t7 27/27 twice in a row (needs 5 in a row to call stable)
- [x] R1 tool-gated prompt: "Chop Broadleaf Tree (needs axe)" (unit-tested)
- [~] R1 co-op t6 (four players): cannot finish in sandbox; owner to run on a PC
- [~] R2 characters: GLB pipeline + `GlbCharacterBody` + CC0 KayKit mannequin/clips work (opt-in `?body=glb`, fallback tested). The free body is a stylised chibi toy with no face, NOT realistic; procedural body remains default. Owner decision needed (see docs/screenshots).
- [ ] R2 scale-up (faces, hair, clothing, LODs, crowds, stone swap check on GLB)
- [ ] R3 AO, KTX2/Meshopt, style toggle in Settings, 4K check
- [ ] R4 revival/transport/regions/story/saves/NPC-life tests
- [ ] R5 multiplayer two-session, mobile
- [ ] R6 GitHub-main branch + PowerShell push, report consolidation, bundle grouping
