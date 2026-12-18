# EMBERWAKE — GitHub Pages release

## Live public game

**Published URL:** https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/

**Repository:** https://github.com/srivarshan3005-oss/EMBERWAKE_GAME

The repository is public and the default branch is `main`. On 18 December 2026, commit `5f2eedb43db77a4d542deb86877dfdf70718bc22` completed the GitHub Actions CI workflow and the GitHub Pages build/deploy workflow successfully.

The deployed entry page was fetched and returned the EMBERWAKE Battle Lobby UI. The deployed PWA manifest, service worker, generated precache manifest and referenced production JavaScript bundles were also fetched successfully.

## Deployment workflow

Every push to `main` triggers `.github/workflows/deploy.yml`. The workflow:

1. Installs locked dependencies with `npm ci`.
2. Runs project integrity, TypeScript typecheck and ESLint.
3. Runs Vitest and cooperative server tests.
4. Builds the production Vite bundle.
5. Configures GitHub Pages, uploads `dist/` and deploys it.

A failed quality check prevents deployment. A successful workflow confirms the build and publication pipeline; it does not prove real-device graphics performance, complete gameplay balance, offline reload after a network shutdown, or multiplayer across separate networks.

## Local Windows 11 build

Use Node.js 22.22.2+ (22.x) or 24.15.0+, with npm 10+:

```powershell
npm ci
npm run check:integrity
npm run typecheck
npm run lint
npx vitest run --maxWorkers=4 --isolate=false --testTimeout=120000 --hookTimeout=120000
npm run test:server
npm run build
```

The explicit Vitest worker settings above avoid the test-runner contention observed with the default parallel configuration in the local Windows environment. Do not describe `npm run verify` as passing unless that exact script has been run successfully with the current configuration.

## Cost and limitations

The single-player game is designed to run locally/offline after its assets are loaded. GitHub Pages serves the static game; it is not a hosted multiplayer signaling service. Survival co-op can use direct WebRTC links or an optional self-hosted signaling server. No paid game API or paid hosting service is required by the static Pages deployment.

GitHub Pages remains subject to GitHub service availability, account/repository eligibility, plan limits and terms.

## Troubleshooting

- If the page appears stale, hard-refresh the browser and check the latest run under the repository's **Actions** tab.
- If a deployment fails, inspect the first failing step in **Deploy to GitHub Pages**. Quality checks intentionally block publication.
- If the page loads but the 3D scene does not render, check browser WebGL support and the browser console; lower the in-game graphics quality if available.
- For co-op across restrictive networks, a TURN relay may be required. The repository does not provide a globally hosted matchmaking service.
