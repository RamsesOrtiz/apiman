# apiman v3 — Wave 1 Plan (Quick Wins, Diagnostics & Hardening)

**Created:** 2026-12-23  
**Status:** Completed (2026-12-23 — `npm run test:api`: `28 passed`, `npm run test:ui`: `25 passed`; failure screenshot copy verified)  
**Parent plan:** [v3-mvp-plan.md](v3-mvp-plan.md)  
**Schema impact:** None (zero DB migrations)

## Goal

Deliver fast, high-impact improvements with zero database changes: clean Playwright diagnostics (`screenshots/` + separated `test-results/{api,ui}`), fix the CodeMirror body-editor lag, tighten cross-origin redirect and password-change security, add a Response body **Download** button, and add **Saved** search plus in-flight request **Cancel**.

---

## Item 1: UI Failure Screenshots & Separated `test-results/{api,ui}`

### Current State
- `playwright.config.ts` currently sets root `outputDir: './test-results/artifacts'`, `test-results/api-artifacts`, `test-results/ui-artifacts`, and `test-results/api-html-report` / `test-results/ui-html-report`.
- `ui` project has no `screenshot: 'only-on-failure'` setting.
- `.gitignore` ignores `test-results/` and `playwright-report/`, but does **not** ignore `screenshots/`.

### Proposed Changes
- **`.gitignore`:** Add `/screenshots/`.
- **`scripts/check-staged-sensitive-files.mjs`:** Add `screenshots/` pattern so failure screenshots (which may display usernames or API responses) are blocked from commits.
- **`playwright.config.ts`:**
  - Put API outputs strictly under `test-results/api/`:
    - `outputDir: './test-results/api/artifacts'`
    - HTML report folder: `test-results/api/html-report`
  - Put UI outputs strictly under `test-results/ui/`:
    - `outputDir: './test-results/ui/artifacts'`
    - HTML report folder: `test-results/ui/html-report`
    - Add `use: { ..., screenshot: 'only-on-failure' }` on the `ui` project.
  - Keep `test-results/combined-html-report` when `APIMAN_TEST_SCOPE === 'all'`.
  - Add a small helper (e.g. `test/ui/screenshot-reporter.ts` or in `global-teardown.ts`) that copies any failed UI test PNGs into root `screenshots/<spec>-<test>.png` while keeping `test-results/ui/artifacts/` intact.

### Verification
- Run `npm run test:api` and confirm outputs land under `test-results/api/`.
- Run `npm run test:ui` (and temporarily verify one forced failure locally without committing it) to confirm a PNG is saved into ignored `screenshots/` and `test-results/ui/`.
- Confirm `git status` ignores both `screenshots/` and `test-results/`.

---

## Item 2: Fix CodeMirror Body-Editor Lag

### Current State
`client/src/App.tsx` already defines `replaceRequestBody(value)` (which dispatches directly to CodeMirror's `view`), but calls `setRequestBody('')` instead at:
- Line `664` — `startNewRequest()`
- Line `746` — `signOut()`
- Line `1163` — **Clear body** button

### Proposed Changes
- **`client/src/App.tsx`:** Replace all three `setRequestBody('')` calls with `replaceRequestBody('')`.
- Leave `onChange` (`line 1134`) and the fallback branch in `beautifyBody()` (`line 414`) as-is.

### Verification
- Manual check: type JSON into the Body editor, then click **Clear body** and **New request** — confirm instant clearing with no lag or stale text flash.
- Covered further by UI regression spec in Wave 2.

---

## Item 3: Cross-Origin Redirect Secret Stripping & Password-Change Throttle

### Current State
- `server/src/proxy.ts` (lines ~196–199) strips `Authorization` / `authorization` when redirecting to a different origin, but does **not** strip `Proxy-Authorization`, `Cookie`, or `X-API-Key`.
- `server/src/data-api.ts` `POST /api/account/password` verifies `currentPassword` with `scrypt` without a per-user failure throttle.

### Proposed Changes
- **`server/src/proxy.ts`:**
  - On cross-origin redirect (`nextResolution.url.origin !== currentUrl.origin`), delete headers case-insensitively matching: `authorization`, `proxy-authorization`, `cookie`, `x-api-key`.
- **`server/src/rate-limit.ts`:**
  - Reuse the existing SQLite `login_attempts` table with dedicated helper functions (`checkPasswordChangeThrottle`, `recordPasswordChangeFailure`, `clearPasswordChangeFailures`) keyed by `pwchange:<userId>` (default 5 attempts per 15 min window).
- **`server/src/data-api.ts`:**
  - Guard `POST /api/account/password` with the per-user throttle: return `429` with `Retry-After` when blocked, record failure on wrong `currentPassword`, and clear on success.

### Security Considerations
- Prevents credential/session leakage to third-party origins after `301`/`302`/`303`/`307`/`308` redirects.
- Prevents online brute-forcing of `currentPassword` against an unlocked session without locking out the user's normal login key.
- Parameterized prepared statements only; no secrets logged in `audit_events`.

### Verification
- **`test/backend/security.spec.ts`:** Add redirect test with two local HTTP servers on different ports (origins) asserting `Authorization`, `Proxy-Authorization`, `Cookie`, and `X-API-Key` are **all** stripped on cross-origin redirect, while still forwarded on same-origin redirect.
- **`test/backend/auth.spec.ts`:** Add password-change throttle test verifying 5 wrong `currentPassword` attempts return `401` and the 6th returns `429` with `Retry-After`.
- Run `npm run test:api`.

---

## Item 4: Response Body Download Button

### Current State
- Response panel header in `client/src/App.tsx` has **Compare**, **Copy**, and **Clear response** buttons.
- `ExportHistoryModal.tsx` already proves the `Blob` + `URL.createObjectURL` + `URL.revokeObjectURL` download pattern.

### Proposed Changes
- **`client/src/App.tsx`:**
  - Add a **Download** icon button (`Download` from `lucide-react`, `aria-label="Download response body"`) beside **Copy** in the Response panel header when `response && responseTab === 'Body'`.
  - Determine file extension cleanly:
    - Valid JSON or `content-type` includes `json` → `.json` (pretty-printed via `prettyBody(response.body)`).
    - `content-type` includes `xml` → `.xml`, `html` → `.html`, `csv` → `.csv`.
    - Otherwise → `.txt`.
  - Filename format: `apiman-response-YYYY-MM-DD.<ext>`.
  - Trigger download via temporary `<a download>`, immediately revoke object URL, and announce briefly for accessibility.

### Verification
- **`test/ui/workbench/response-download.spec.ts`:** Send a local request to `/api/health`, click **Download**, assert `apiman-response-*.json` downloads with valid `{"ok":true}` JSON.

---

## Item 5: Saved Search/Filter & Cancel In-Flight Request

### Current State
- `HistoryPanel` has a search filter box; `SavedPanel` does not.
- `sendRequest()` in `client/src/App.tsx` has no `AbortController`, so users must wait out the 30 s proxy timeout (`UPSTREAM_TIMEOUT_MS`) for slow upstream requests.

### Proposed Changes
- **`client/src/App.tsx`:**
  - **Saved search/filter:** Add `savedQuery` state and a compact `search-box` input in `SavedPanel` matching `HistoryPanel`. Filter collections and saved requests by `name`, `method`, and `url` (keeping non-matching collections hidden when a filter term is active; disable drag-and-drop/arrow reordering while a filter is active so indices stay exact!).
  - **Cancel in-flight request:** Store an `AbortController` ref (`requestAbortRef`) inside `sendRequest()`. While `busy` is true, show a **Cancel** button beside (or replacing) **Send** that aborts the fetch. Handle `AbortError` cleanly with a non-alarming status message (`Request cancelled.`), reset `busy`, and clear the ref.

### Verification
- **`test/ui/workbench/saved-search-and-cancel.spec.ts`:** Verify Saved filter narrows items and restores on clear, and cancelling a delayed mocked `/api/execute` call resets **Send** immediately and displays `Request cancelled.`.
- Run `npm run test:all`.
