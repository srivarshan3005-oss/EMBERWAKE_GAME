# EMBERWAKE v0.8.0 — Windows 11 Setup

## Requirements

- Windows 11 64-bit.
- Node.js 22.22.2+ or Node.js 24.15.0+ (required by the locked Vite/test toolchain).
- npm 10 or newer.
- A modern desktop browser with WebGL enabled.
- Internet access for the first `npm ci`; the runtime does not require a paid service or API.

## Install and launch

1. Extract the release ZIP to a normal writable folder.
2. Open PowerShell in the extracted `EMBERWAKE-ULTIMATE-ONE-MAIN-COMPLETE-FINAL` directory.
3. Check versions:

```powershell
node --version
npm --version
```

4. Install exactly the versions pinned in the lockfile:

```powershell
npm ci
```

5. Launch using the repository's checked-in helper:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\run.ps1
```

6. Open the exact `Local` URL Vite prints (default base path `/EMBERWAKE_GAME/`). Use the URL it outputs rather than guessing a port.
7. Stop the local server with `Ctrl+C`.

## Manual development commands

```powershell
npm run dev -- --host 127.0.0.1
npm run typecheck
npm run lint
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

Only run commands that are present in `package.json`. The production build is emitted to `dist/`.

## Controls recorded in the current project

| Key | Action |
|---|---|
| WASD | Move |
| Mouse | Look |
| Shift | Sprint |
| Space | Jump |
| Ctrl | Crouch |
| E | Interact |
| I | Inventory |
| C | Crafting |
| T | Research |
| B | Settlement |
| G | Building controls |
| J | Quest journal |
| M | Exploration sites/map panel |
| Esc | Pause |
| U | Humanity Registry (sleepers, people, settlement, missions, lore) |
| 1–5 / ← → (registry open) | Switch registry tab |

The in-game help panels may show additional panel shortcuts.

## Saves and profile

Profiles and saves are local to the browser origin. They are not online accounts and are not synchronized between browsers or devices. Browser storage can be cleared or evicted; export important world saves from the in-game pause menu and keep an independent backup.

## Troubleshooting

- **Node version error:** install Node.js 22.22.2+ or Node.js 24.15.0+, reopen PowerShell and retry.
- **`npm ci` fails:** keep `package-lock.json`; check network/proxy access and retry. Do not delete the lockfile to work around an install error.
- **Vite opens but game shows a WebGL error:** update the graphics driver, enable hardware acceleration and use a current Chrome/Edge/Firefox browser.
- **Blank page or missing assets:** open browser developer tools, inspect the Console/Network panels and verify the project is being served from the Vite URL.
- **GitHub Pages direct-refresh problem:** confirm the Vite `base` remains `/EMBERWAKE_GAME/` and deploy through the included Actions workflow.

This setup file documents how to run the code; it does not claim the current release has been tested on your personal Windows 11 machine.


## Zero-cost public GitHub Pages deployment

The checked-in Pages workflow and default Vite base are configured for the repository `EMBERWAKE_GAME` owned by `srivarshan3005-oss`. GitHub Pages is static hosting; it does not host the optional co-op signaling server. When deployment is explicitly authorized, set **Settings → Pages → Source → GitHub Actions** and confirm the `Deploy to GitHub Pages` workflow succeeds. The configured URL is `https://srivarshan3005-oss.github.io/EMBERWAKE_GAME/`; it is not live merely because the project is configured for it. The helper `scripts/push-to-github.ps1` changes a remote repository and must only be run after you explicitly authorize publication. See `GITHUB_PAGES_RELEASE.md`.
