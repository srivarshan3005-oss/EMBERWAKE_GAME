# TEAM_ARCHIVE_VERIFICATION (Phase 0-2 trial merge)

Baseline: git commit 88418d2 (common ancestor in every team archive that carries git history). `EMBERWAKE_GITHUB_FULL.zip` itself was NOT uploaded; baseline was recovered from that commit.

| Archive | SHA-256 | ZIP test | Form | Used |
|---|---|---|---|---|
| TEAM1_CHANGES | 724442656f6b...4d547f8c | OK | patch + src/tests (28 files) | yes |
| TEAM2_FINAL | 764b4e8672c9...a71f | OK | git tree, uncommitted | superseded |
| TEAM2_FINAL__1_ | 5d1fc5944071...e5364 | OK | git tree, uncommitted (superset of TEAM2_FINAL: adds appearanceWire, dialogueFace, look-sync, CoopNetwork/Comms edits) | yes (authoritative) |
| TEAM3_ULTIMATE_ENHANCED | 98cc6eb014a2...42825 | OK | git tree, uncommitted | yes |
| TEAM4_FINAL | 8eb5ff516bce...e22e4 | OK | no git; patch + tree | yes (patch) |
| TEAM5_FINAL | 7eb69e7f6dc0...b006b | OK | branch team5/narrative, 3 commits | yes |
| TEAM6_FINAL | f2e6e4d337fa...b6e0 | OK | no git; full tree | yes (3-way per file) |
| TEAM7_FINAL_ENHANCED | 96325300ece0...a3b | OK | git tree; only server/security changes (9 files) | yes |

Full hashes are in the chat transcript's sha256sum output.

## Overlaps
MultiplayerModule.ts, DuoProtocol.ts (4 teams each), FrontierGamePanelsModule.ts (3), GuestProxies.ts, MapHudModule.ts, modules.ts, CommsModule.ts (2 each).

## Conflicts and resolutions
- DuoProtocol.ts: both hunks additive; kept Team2 look wire + Team3 consumed/equipment packets + Team5 dialogue-view.
- MapHudModule.ts: Team5 mission tracker text + Team6 zoom hint, merged.
- All other overlaps merged textually without conflict (NOT proof of semantic compatibility).

## Result
Integration branch: 208 files changed vs baseline. `check:integrity` (parser-only): 448 TS files, 2053 imports, 0 diagnostics.

## NOT verified (BLOCKED: no network, no node_modules)
npm ci, tsc typecheck, ESLint, Vitest, Vite build, browser/animation/4K checks, two-client multiplayer, performance, physical Android. Semantic duplicates of case labels or imports in the shared multiplayer files are unchecked.
Not done: Parts 4-14 improvements, new character/animation work, final release ZIP, deployment (needs your authorization).
