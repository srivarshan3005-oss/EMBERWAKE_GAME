# EMBERWAKE development snapshot - STATUS

**This archive is an UNVERIFIED DEVELOPMENT SNAPSHOT. It is not a verified or release-ready build.**

Source: git branch `integration/team7-final`, built on commit `5262126` (full history included in `.git`).
It is the merge of the seven team archives (Teams 1-7) onto the v0.8.0 baseline, plus:
- `531a3d1` four added facial expressions (fearful, curious, determined, relief)
- `ab1d2b6` MIT LICENSE (copyright holder written as `srivarshan3005-oss`; change the line if you want your legal name)
- `5262126` backward-compatible expression wire format (`ex` stays 0-8, exact code in optional `ex2`)

## What was and was not verified (as of this snapshot)

| Check | Status |
|---|---|
| Archive/ZIP integrity, SHA-256, fresh extraction | PASS |
| Project integrity script (parse + local imports, 0 diagnostics) | PASS |
| Duplicate switch-case / object-key / declaration scan | PASS |
| 93 of 127 test files (999 tests) under a home-made stand-in runner | PASS, but NOT official Vitest |
| `npm ci` from the lockfile | FAIL in the build sandbox (no network); never installed there |
| TypeScript typecheck | NOT RUN |
| ESLint | NOT RUN |
| Official Vitest (all 127 files) | NOT RUN |
| 34 test files that import `three` or `fake-indexeddb` | NOT RUN |
| Server tests | NOT RUN |
| Production build | NOT RUN |
| Gameplay E2E, co-op E2E, mixed old/new peer test | NOT RUN |
| Browser, visual, character-appearance, mobile, performance, 4K | NOT RUN / NOT VERIFIED |
| Real internet / NAT multiplayer, voice, physical Android | NOT VERIFIED |
| Results quoted in older reports (777 unit tests, 96 gameplay checks, etc.) | NOT VERIFIED for this merged source |

## Known incomplete work
- Characters are still assembled from primitive shapes (spheres/capsules/boxes). The realistic skinned human models,
  hair/skin/clothing upgrade and new animation set requested in the brief have NOT been implemented.
- Other brief items were not implemented in this snapshot beyond what the seven team archives already contain.
- The `ex`/`ex2` change and the four new expressions were edited without a compiler; a typecheck failure there is possible.

## How to verify it on Windows 11 (PowerShell 5.1)
Requires Node ^22.22.2 or >=24.15.0 and npm >=10. From this folder:

    powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\windows\verify-local.ps1

It runs `npm ci`, integrity, typecheck, ESLint, Vitest, server tests, build and the gameplay and co-op E2E suites,
records PASS / FAIL / SKIPPED per step with exit codes, writes logs outside the project, and produces one logs ZIP.
`tools\windows\make-offline-npm-cache.ps1` is an optional helper for sandboxes without internet access.
Run locally: `npm ci`, then `npm run dev`. Production build: `npm run build`. See README.md for details.

## Deployment
GitHub Pages workflow: `.github/workflows/deploy.yml` (base path `/EMBERWAKE_GAME/`). Nothing was pushed or deployed.
