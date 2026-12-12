# EMBERWAKE v0.6.1 — Repair and handoff report

Date: 2026-12-12 (Asia/Kolkata)
Base: the available `EMBERWAKE-ULTIMATE-PROFESSIONAL-GAME-v0.6.0.zip` source tree.

## Scope

This is a repair/integrity patch to the existing source project. It is not a claim that every ambition in the original master brief (full rigged character creator, fully synchronized online RPG, complete NPC/revival gameplay, sailing, multiple fully playable regions) has been completed. The separately named `EMBERWAKE-v0_6_0-FIXED-COMPLETE.zip` mentioned in the pasted handoff was not attached to this workspace, so its claimed results could not be inspected or reproduced.

## Repairs in this source patch

- Changed the profile name input's autocomplete value to a standards-compatible `setAttribute('autocomplete', 'nickname')` call.
- Removed service-registration `thisModule` aliases by using lexical closures that retain the module instance.
- Documented and locally suppressed the intentional empty-interface lint rule for the `GameEvents` declaration merge.
- Corrected the data-integrity test's expected source-era milestones: there are seven milestone entries; the Industrial Age research unlock advances to the Industrial era but is not itself another milestone record.
- Added `climate` to the foundation module graph test fixture, matching the current `FoundationGameplayModule` dependency.
- Removed noisy console/timing output from the long-running civilization test; raised default Vitest test/hook timeouts to 15 seconds while respecting explicit per-test overrides.
- Reworked `scripts/smoke.py` selectors around the current title-menu labels, debug hook, intro skip and save/continue flow. It remains an optional browser smoke test and was not executed in this environment.
- Added `docs/GAMEPLAY_INTEGRATION.md` as the current adapter guide and marked the old Phase 2 handoff as historical.
- Added `scripts/check-project-integrity.mjs` and `npm run check:integrity` to check required files, package/lock version agreement, local source imports, Markdown links and unignored local `.env` files. The check is part of `npm run verify` and CI.
- Expanded `.gitignore` for `.env` files, local saves, database files, browser reports and smoke-test screenshots.
- Added a public GitHub repository preflight to `scripts/push-to-github.ps1`, before staging or pushing files.

## Verification facts

- Source changes were made in the project tree and packaged as a complete source project (without `node_modules`, build output, temporary harnesses, credentials or user save data).
- The v0.6.0 baseline had focused dependency-free harness results recorded in `docs/TEST_REPORT.md` (243 gameplay/progression assertions and 15 Duo protocol assertions). These are **not** the same as executing the committed Vitest test suite.
- In this environment, `npm ci` did not complete and left an incomplete `node_modules` tree. As a result, full TypeScript typecheck, ESLint, Vitest, Vite production build and the Playwright smoke test were not run for this patch.
- No live WebRTC two-tab or two-device connection test was run. Duo remains experimental and `IMPLEMENTED, NOT TESTED` end-to-end.
- No Windows 11/RTX 3050 test was run.
- The target repository `srivarshan3005-oss/EMBERWAKE` was not found as an accessible existing public repository by the connected GitHub lookup. No repository creation/push permission is available through the tools used for this run. GitHub Pages deployment is therefore **NOT DEPLOYED**; the intended URL is not represented as live.

## Run on Windows 11

Use Node.js 22 LTS (22.12+) or Node.js 20.19+, npm 10+, then run from the extracted project root:

```powershell
npm ci
npm run check:integrity
npm run typecheck
npm run lint
npm test
npm run build
```

To run the optional Playwright smoke test after the build, start `npm run preview -- --host 127.0.0.1 --port 4173` in another terminal, install Playwright and Chromium, then run `python scripts/smoke.py`.

For free public hosting, create the public `EMBERWAKE` repository first, run `scripts/push-to-github.ps1`, set Pages source to GitHub Actions, and wait for the deployment workflow to pass. Only then share `https://srivarshan3005-oss.github.io/EMBERWAKE/`.
