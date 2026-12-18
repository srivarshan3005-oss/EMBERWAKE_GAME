# Publish EMBERWAKE free on GitHub Pages

This project is configured for a GitHub repository named **`EMBERWAKE_GAME`** under **`srivarshan3005-oss`**. The merge process did not inspect, create, or modify the remote repository, so its existence, visibility and Pages status are not verified here. GitHub Pages may be available without an additional hosting charge for eligible public repositories, subject to GitHub's current plan limits and policies. The Vite default build path is `/EMBERWAKE_GAME/`, matching the configured repository name.

## One-time repository setup

1. Sign in to GitHub as `srivarshan3005-oss`.
2. Verify that the target repository exists and is public, or create it: https://github.com/srivarshan3005-oss/EMBERWAKE_GAME
3. In **Settings → Pages**, under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Open **Actions** and confirm **Deploy to GitHub Pages** completes successfully.

The included deploy workflow runs project-integrity checks, type checking, lint, tests and the Vite production build before publishing `dist/`.

The intended game URL, if that repository and Pages deployment are available and the workflow succeeds, is:

`https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/`

Do not share the game URL as live until the deployment workflow finishes successfully. Every later push to `main` triggers another deployment.

## Cost and limitations

The project, workflow and public Pages site do not require a paid game server or paid API. No third-party game backend is included. GitHub Pages hosting is subject to GitHub's service availability, account/repository status, plan limits and terms; a public URL is not a guarantee of permanent hosting forever.

## If deployment fails

Open **Actions**, select the failed workflow run and inspect the first failing step. A failed quality check prevents deployment intentionally. If the failure is at **Configure GitHub Pages**, verify that **Settings → Pages → Source** is set to **GitHub Actions**. Fix the reported issue, commit and push again.
