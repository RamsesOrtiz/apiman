---
name: verify-apiman
description: >-
  Standard verification runbook for apiman. Use after making code changes to
  run isolated Playwright API and UI suites and pre-commit safety checks.
---

# Verify apiman

Run these checks from the repository root (`apiman/`) after editing code in `client/`, `server/`, or `test/`.

## Steps

1. **Backend / server changes (`server/`):**
   ```bash
   npm run test:api -- --workers=3
   ```
   Builds `server/` and runs all isolated API specs under `test/backend/` against a temporary SQLite DB (`tmp/playwright/`). Dedicated-port specs allocate ephemeral ports automatically.
2. **Frontend / UI test changes (`client/` or `test/ui/`):**
   ```bash
   npm run test:ui -- --workers=3
   ```
   Runs all Playwright POM specs under `test/ui/` using isolated per-worker admin accounts (`uiadmin` / `uiadmin-w<N>`) and cleans up temp DBs automatically.
3. **Staged-file safety check (before committing):**
   ```bash
   npm run security:precommit
   ```
4. **Manual checks (do not run routinely per `AGENTS.md`):**
   - Remind the owner to run `npm run typecheck` and `npm run build` locally before merging PRs.
   - Do not stop pre-existing dev servers on ports `3001`/`5173`.
   - Put any temporary diagnostic files strictly inside `tmp/` and delete them immediately afterward.
