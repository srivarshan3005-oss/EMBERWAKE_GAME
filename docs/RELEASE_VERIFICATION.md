# EMBERWAKE v0.8.0 — release candidate status

**Current release branch:** `release/v0.8.0` (baseline commit `ae0dd80` before the R3 release-gate fixes).
**Target:** GitHub Pages on `main`; this branch does not change `main` or the live site.

## Verification evidence before the release-gate patch

- Windows owner-reported verification: integrity, TypeScript, ESLint, unit tests (1,395/1,395), production build and cooperative server tests (24/24) passed; `npm audit` reported zero vulnerabilities.
- Full gameplay browser run: 252 checks passed and 4 assertions failed across g1, g2 and g15.
- Isolated reruns: g1 19/19 passed; its Resume diagnostic printed `false` because it asserts the Resume button is enabled. g2 33/33 passed and already polls for the active match state.
- g15 reproduced the predator escape failure; the stripe cat's previous pursuit multiplier (1.1) produced 7.92 m/s against the player's 7.8 m/s sprint.

## Changes on the release-fix branch

- Lower predator pursuit to 0.85× species speed while retaining aggression, attack damage, cooldown, the three-day grace and the 110 m camp sanctuary.
- Add a deterministic WildlifeSystem test proving a sprinting player can escape a stripe cat after one close-range hit.
- Make g15 track the same cat and verify both escape distance and survival after the retreat.
- Replace g1's fixed movement delay with a state-based movement wait.
- Launch Vite directly through Node in both E2E runners; remove Windows shell spawning and ensure the preview child is killed on exit.
- Update the release documentation map; archive the pre-R3 status and remove the obsolete changed-files list.

## Release gates still required

The patch must pass GitHub Actions (integrity, typecheck, lint, unit tests, server tests and production build), followed by a fresh Windows run of g1–g17 and the co-op suite. Four-player co-op on separate devices/networks, a physical Android device, real-GPU graphics checks and a human KayKit licence review remain manual checks and must not be represented as automated certification.

**Certification status: pending.** No claim is made that the release-fix branch has already passed its post-patch tests.
