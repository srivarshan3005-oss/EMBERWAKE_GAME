# Security policy

## Supported release

Security fixes target the current `0.8.0` project state. Older source-track snapshots are retained for provenance and are not maintained as separate releases.

## Reporting a vulnerability

Please do not publish an exploitable vulnerability, proof-of-concept payload, private key, server URL with credentials, or player data in a public issue. This source archive does not contain a maintainer security email address. Before making the repository public, its owner should enable GitHub private vulnerability reporting or add a monitored private security contact here.

## Deployment and threat model

- The game is offline-first. Local saves and profile settings are stored in the browser; clearing site data can delete them. Export world saves before changing browsers or devices.
- Survival Co-op is host-authoritative but is not an anti-cheat system. A malicious host controls the shared world, and guest movement is not a trusted identity or competitive integrity signal. Do not use it for ranked play or sensitive data.
- The optional Node co-op server handles signaling, room membership, profile/friend metadata and relay traffic. It does not validate game simulation actions. The server does not provide TLS itself; production deployments should sit behind a correctly configured HTTPS/WSS reverse proxy. Browser origins are fail-closed against the default EMBERWAKE Pages/local-development allow-list; custom deployments must set `EMBERWAKE_ALLOWED_ORIGINS` to exact origins. Avoid `*` on public servers.
- Do not expose the optional server directly to the public internet without reviewing `server/README.md` and `docs/multiplayer/COOP.md`, configuring allowed origins and deployment limits, and monitoring it.
- Voice uses browser WebRTC. Microphone permission is requested only when the player enables the microphone. Serve the game from HTTPS (or localhost) and review browser microphone permissions.
- The Arena battle mode currently runs locally against simulated AI rivals. Arena DUO/SQUAD settings are retained presets and do not create online Arena teams or matchmaking.
- Keep `server/data/`, browser save exports, local environment files, credentials, and private deployment configuration out of version control. The root `.gitignore` excludes the known local data and environment patterns.

## Dependency hygiene

Use the committed `package-lock.json` and install with `npm ci` on a supported Node.js version. Review dependency advisories and the package licence metadata before public redistribution. `THIRD_PARTY_NOTICES.md` and `ASSET_LICENSES.md` record the current notices and licence inventory; they are not a legal opinion.
