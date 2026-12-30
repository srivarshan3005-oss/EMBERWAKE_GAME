# EMBERWAKE ARENA v0.8.0 — Targeted Science Fix Report

## Scope
Only the three previously reported science issues were reviewed. No architecture, dependency, gameplay system, UI, or unrelated feature work was performed.

## Findings and changes

### 1. Technology age assignments
- The uploaded archive already contains age assignments for all 102 technology IDs.
- Static source inspection found 102 technology IDs and 102 unique age assignments, with no unassigned IDs.
- No source change was needed.

### 2. Technology count mismatch
- The uploaded archive's fresh-save progression test already expects 102 completed technologies.
- The technology catalogue contains 102 IDs.
- This mismatch was already corrected in the uploaded archive; no source change was needed.
- The earlier report's expected count of 92 does not match this archive's current test.

### 3. One-time knowledge economy margin
- The earlier test output reported 3,037 one-time knowledge against a required threshold of 3,060.75, a shortfall of 23.75.
- Increased five existing, one-time main-story mission rewards by 5 knowledge each (+25 total):
  - Pattern in the Stone: 12 -> 17
  - Voices of the Reach: 16 -> 21
  - The Refined Art: 20 -> 25
  - A Town Remembers: 24 -> 29
  - The Cradle Protocol: 30 -> 35
- These remain existing mission rewards; no repeatable source or duplicate reward path was added.
- Based on the previously reported total, this raises the one-time source total from 3,037 to 3,062, which is 1.25 above the required 3,060.75 threshold.

## Verification
- Static source check: 102 technology IDs found.
- Static source check: 102 unique age assignments found; zero missing.
- Source check: progression test expects 102 completed technologies.
- Source check: all five mission reward adjustments are present.
- Automated targeted Vitest cases were NOT run. `npm ci` timed out twice in the execution environment, so dependencies were unavailable.
- Full test suite, full verification pipeline, and production build were NOT run.

## Files changed
- `src/revival/missions.ts`

## Limitations
The knowledge arithmetic is based on the previously supplied failing-test result (3,037 vs 3,060.75). The targeted Vitest assertion still needs to be run in the user's local environment to confirm the test passes. No claim of automated test success is made.
