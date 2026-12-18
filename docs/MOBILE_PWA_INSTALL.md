# EMBERWAKE on a phone: install as an app (PWA)

EMBERWAKE is a Progressive Web App. It is **not** a native APK; it installs from the browser, runs fullscreen and plays offline after the first load.

A PWA must be served over **HTTPS** (or `localhost`). Opening the ZIP or `index.html` straight from the phone's file manager will not install.

## 1. Host it (free)

- **GitHub Pages (recommended):** push the project to GitHub, enable Pages with source "GitHub Actions". The included workflow builds and deploys `dist/`. The game URL is `https://<user>.github.io/<repo>/`. The Vite base path defaults to `/EMBERWAKE_GAME/`; if your repository has another name, define the repository Actions variable `EMBERWAKE_BASE` (for example `/MyRepo/`), which the checked-in deploy workflow passes to Vite.
- **Any static HTTPS host:** run `npm ci` then `npm run build` and upload `dist/`. If you serve it from a site root, build with `EMBERWAKE_BASE=/`.

## 2. Install

- **Android (Chrome):** open the game URL, tap **Install** on the in-game banner (or Chrome menu, then *Install app*). It opens fullscreen and can be launched from the home screen.
- **iPhone/iPad (Safari):** tap **Share**, then **Add to Home Screen**. iOS has no install prompt and no orientation lock; rotate the phone to landscape yourself.

## 3. Behaviour

- **Offline:** the service worker caches every built file on first load. Afterwards the app starts with no network. Saves use browser storage on the device.
- **Updates:** when you deploy a new build, the next online launch fetches it; the new version is active on the following restart of the app.
- **Gameplay:** landscape lock, fullscreen and screen wake lock are requested when a match or journey starts, where the browser supports them.
- **Controls:** left stick moves, right side drags the camera, action buttons for jump, run, crouch, hit, use, hook, tether and view; the menu button opens the Frontier panels. See `MOBILE_TOUCH_CONTROLS.md`.

## 4. Test it locally

```powershell
npm run build
npm run preview -- --host
```

Use the printed network URL on a phone on the same Wi-Fi to try touch play. Installation and offline mode need HTTPS, so test those on the deployed URL.

## 5. Android APK

No APK is bundled. An APK can be produced from this PWA with a free wrapper such as Bubblewrap or Capacitor on a machine that has the Android SDK; that was not possible in the build environment used for this release.
