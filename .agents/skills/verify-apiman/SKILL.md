---
name: verify-apiman
description: >-
  Standard verification runbook for apiman. Use after making code changes to
  typecheck, build, and smoke-test the client and server.
---

# Verify apiman

Run these checks from the repository root (`apiman/`) after editing code in `client/` or `server/`.

## Steps

1. **Run Playwright API smoke tests (when `server/` or auth/proxy behavior changed):**
   ```bash
   npx playwright test test/backend/api-smoke.spec.ts
   ```
   This runs [api-smoke.spec.ts](../../test/backend/api-smoke.spec.ts) against an isolated test server on port `3097`.
2. **Manual smoke-test (when needed):**
   - Start the server (`npm run dev:server`) and verify `GET http://127.0.0.1:3001/api/health` returns `{"ok":true}`.
   - If any temporary files (e.g., stdout/stderr logs) are needed during diagnosis, write them only inside `tmp/` and delete them in a `finally` block immediately after the check.
