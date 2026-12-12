# Publish EMBERWAKE free on GitHub Pages

This project is hosted in the public repository **`EMBERWAKE_GAME`** under **`srivarshan3005-oss`**. GitHub Pages is available at no hosting charge for public repositories on GitHub Free, subject to GitHub plan limits and policies. The Vite build path is `/EMBERWAKE_GAME/`, matching this repository name.

## One-time repository setup

1. Sign in to GitHub as `srivarshan3005-oss`.
2. Open the existing public repository: https://github.com/srivarshan3005-oss/EMBERWAKE_GAME
3. In **Settings → Pages**, under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Open **Actions** and confirm **Deploy to GitHub Pages** completes successfully.

The included deploy workflow runs project-integrity checks, type checking, lint, tests and the Vite production build before publishing `dist/`.

The public game URL, once deployment succeeds, is:

`https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/`

Do not share the game URL as live until the deployment workflow finishes successfully. Every later push to `main` triggers another deployment.

## Cost and limitations

The project, workflow and public Pages site do not require a paid game server or paid API. No third-party game backend is included. GitHub Pages hosting is subject to GitHub's service availability, account/repository status, plan limits and terms; a public URL is not a guarantee of permanent hosting forever.

## If deployment fails

Open **Actions**, select the failed workflow run and inspect the first failing step. A failed quality check prevents deployment intentionally. If the failure is at **Configure GitHub Pages**, verify that **Settings → Pages → Source** is set to **GitHub Actions**. Fix the reported issue, commit and push again.
