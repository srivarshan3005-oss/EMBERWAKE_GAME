# Publish EMBERWAKE free on GitHub Pages

This build is configured for the public repository name **`EMBERWAKE`** under **`srivarshan3005-oss`**. GitHub Pages is free for public repositories on GitHub Free. The Vite build path is `/EMBERWAKE/`, matching that repository name.

## One-time repository setup

1. Sign in to GitHub as `srivarshan3005-oss`.
2. Create a **new public repository** named exactly `EMBERWAKE`.
3. Do not add a README, license or `.gitignore` at repository creation; this project already contains those files.
4. Extract this ZIP to a folder on the Windows laptop.
5. Open PowerShell in that extracted folder and run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\push-to-github.ps1
```

The script uses Git Credential Manager / your existing Git for Windows authentication; it does not store a GitHub token in the project. To use a different repository, pass its `.git` URL:

```powershell
.\scripts\push-to-github.ps1 -Repository 'https://github.com/OWNER/REPOSITORY.git'
```

## Enable Pages once

Open the repository's **Settings → Pages**. Under **Build and deployment**, set **Source** to **GitHub Actions**. The included deploy workflow runs typecheck, lint, tests and the Vite production build before publishing `dist/`.

The initial URL, once the workflow succeeds, is:

`https://srivarshan3005-oss.github.io/EMBERWAKE/`

Check the Actions tab. Do not share the link as published until **Deploy to GitHub Pages** finishes successfully. Every later push to `main` redeploys the site.

## Cost and permanence

The project code, npm dependencies, GitHub Actions workflow and public GitHub Pages path do not require a paid game server or paid API. GitHub Pages is available for public repositories on GitHub Free, subject to GitHub plan limits and policies. No third-party game backend is included. A public URL is not a guarantee of permanent hosting forever: GitHub controls service availability, account/repository status, plan limits and terms.

## If first deployment fails

Open **Actions**, select the failed workflow run and read the first failing step. A failed CI check prevents deployment on purpose. Fix the reported issue, commit and push again. The `scripts/verify.ps1` script runs the same local quality gates after dependencies have installed.
