# apiman Test Suite Review & Quality Report

**Reviewed:** 2026-12-24
**Status:** Historical v5 review; improvements applied & verified (2026-12-24). For the current v10 inventory and follow-up recommendations, see [the test quality evaluation plan](../../plans/test-quality-evaluation-plan.md).
**Branch:** `v5-mvp`
**Scope:** Entire `test/` directory (backend API specs, UI POM suite, fixtures, helpers, runners, and test plans)

## Applied Improvements (2026-12-24)

- [x] Added missing v4/v5 UI coverage: `test/ui/workbench/v4-unsaved-and-portability.spec.ts` (unsaved-changes `ConfirmModal` guard, duplicate saved request, `CollectionsTransferModal` redacted export, `EnvironmentsDialog` duplicate clearing secrets) and `test/ui/runner/runner-mobile-and-continue.spec.ts` (`360×640` mobile check + `Stop on first error` unchecked).
- [x] Switched hardcoded ports (`3096`, `3095`) in `test/backend/session-restart.spec.ts` to ephemeral port `0` (`getFreePort()`).
- [x] Pruned duplicated `createUser`/`ADMIN`/`USER_PASSWORD`/`signIn`/`openLogin`/`openAccountMenu` exports from `test/ui/support.ts` (kept `getWorkerAdmin()`).
- [x] Replaced generic `expect(res.ok()).toBeTruthy()` in `test/ui/helpers/api.ts` and `test/ui/support.ts` with explicit `expect(res.status(), ...).toBe(200)`.
- [x] Added `test/ui/pages/dialogs/WorkbenchDialogs.ts` (`EnvironmentsDialog`, `ExportHistoryModal`, `ImportCurlModal`, `CollectionsTransferModal`) and wired into `test/ui/fixtures.ts`.
- [x] Added `test/README.md` indexing backend/UI suites and `test/plans/`.
- **Verified:** `npm run test:api`: **35 passed (`13.3s`)**; `npm run test:ui -- --workers=3`: **38 passed (`42.2s`)** + `v4-unsaved-and-portability.spec.ts` **1 passed (`9.5s`)** (**39/39 passing**); `npm run security:precommit`: **passed**.

## Executive Summary

The `apiman` test suite is **strong, well-isolated, and fast**: **35/35 backend API tests** and **37/37 UI tests** pass cleanly against isolated temporary SQLite databases, with zero `test.only` calls, zero `waitForTimeout()` sleeps, and zero `console.log` noise.

Following the v5 POM refactor, all 37 UI specs now use typed Page Objects, Playwright fixtures, `.env`-driven `uiConfig`, and parallel worker admin accounts (`npm run test:ui -- --workers=3`: `~43–47s`). The main remaining improvement opportunities are: (1) adding a few missing UI specs (Collections Transfer modal, Runner `360×640` mobile check, unsaved-changes guard), (2) consolidating small duplication in `test/ui/support.ts`, and (3) aligning `test/backend/` with a central `config.ts` (similar to `test/ui/config.ts`) and verifying backend parallel safety.

## Inventory & Metrics

| Area | Files | Specs / Status | Strengths |
|---|---|---|---|
| `test/backend/` | 17 files (16 specs + `support.ts`) | **35 passed** (`~26s`, 1 worker) | Covers auth, crypto, SSRF/redirects, throttling, RBAC, history export, environments, reordering, portability, Feature Access, and Runner. Every DB-mutating spec safely skips when `PLAYWRIGHT_EXTERNAL_SERVER=1`. |
| `test/ui/` | 45+ files (`config.ts`, `fixtures.ts`, `helpers/api.ts`, 6 pages, 1 dialogs module, 37 specs) | **37 passed** (`~43–47s`, 3 workers) | 100% migrated to POM + `fixtures.ts` + `.env`-driven `uiConfig`. Zero hardcoded `127.0.0.1:3098`, `127.0.0.1:5173`, `example.com`, or `waitForTimeout()`. Role/label-first locators throughout. |
| `test/` root | `global-setup.ts`, `global-teardown.ts`, `db-cleanup.ts`, `run-playwright.mjs`, `tsconfig.json` | Clean | Isolated temp DBs under `tmp/playwright/`, automatic cleanup, CLI flag forwarding (`--workers=3`). |
| `test/plans/` | `api-proxy-smoke.md`, `ui-login.plan.md` | Slightly dated | Reflect v1/v2 era; do not yet cover v3–v5 features. |

## Quality Assessment (Static Audit)

- **Anti-pattern scan (`test/**/*.ts`):**
  - `waitForTimeout()`: **0 hits** (removed from `saved-requests.spec.ts`).
  - `test.only()`: **0 hits**.
  - `console.log()`: **0 hits**.
  - `test.skip()`: **18 intentional guards** (`PLAYWRIGHT_EXTERNAL_SERVER === '1'` and dedicated-port checks in `login-throttling.spec.ts` / `session-restart.spec.ts`).
  - `toBeTruthy()`: **9 hits** (minor — mostly `expect(login.ok()).toBeTruthy()` and download path checks).
- **Hardcoded URLs:**
  - `test/ui/**/*.spec.ts`: **0 leftover** `127.0.0.1:3098`, `127.0.0.1:5173`, or `example.com` literals.
  - `test/backend/*.ts`: **50 occurrences** of `127.0.0.1` / `localhost` / `example.com` (mostly ephemeral echo servers in `http.createServer`, which are fine, plus repeated mock URLs).
- **Locator quality:** **182** `getByRole` / `getByLabel` / `locator()` references in `test/ui/`; raw CodeMirror CSS (`.cm-content`, `.cm-panel.cm-search`) is isolated inside page objects (`WorkbenchPage`, `ComparePage`, `RunnerPage`, `WebTokenPage`).

## Gaps & Proposed Changes

### Priority 1 — High Value (Coverage & Reliability)

1. **Missing UI coverage for newer v4/v5 flows:**
   - **Unsaved-changes `ConfirmModal` guard** (dirty draft → click **New** / saved request / history item).
   - **Saved Collections Export/Import modal (`CollectionsTransferModal.tsx`)** and **Duplicate saved request** button in `SavedPanel`.
   - **Environment Duplicate** button in `EnvironmentsDialog.tsx` (confirm secret values are cleared in copied env).
   - **Runner `360×640` mobile overflow** & **Runner `Stop on first error` unchecked** UI paths.
2. **Backend parallel test safety:**
   - `test/backend/` currently runs with **1 worker** (`26s`). Notice `login-throttling.spec.ts` and `session-restart.spec.ts` bind hardcoded ports (`3095`, `3096`) and `auth.spec.ts` tests login throttling against shared `127.0.0.1`. Moving hardcoded ports to ephemeral port `0` (like `runner.spec.ts` and `environments.spec.ts` already do) removes port-conflict skips and unlocks safe parallel runs.

### Priority 2 — Clean Refactors (Maintainability & Speed)

3. **Eliminate duplicated helper code in `test/ui/support.ts`:**
   - `createUser()` and `ADMIN` / `USER_PASSWORD` duplicate `ApiHelper.createUser()` and `uiConfig.admin` / `uiConfig.regularPassword`. Once nothing imports them externally, prune unused exports from `support.ts` so `getWorkerAdmin()` is the single responsibility there (or move it into `fixtures.ts`).
4. **Add `test/ui/pages/dialogs/WorkbenchDialogs.ts`:**
   - `EnvironmentsDialog`, `ExportHistoryModal`, `ImportCurlModal`, and `CollectionsTransferModal` are currently interacted with directly inside specs (`auth-curl-env.spec.ts`, `history-export.spec.ts`). Extracting lightweight dialog POMs will keep those specs as clean as the admin specs.
5. **Centralize backend test config (`test/backend/config.ts`):**
   - Mirror `test/ui/config.ts` for shared mock URLs, default passwords, and timeouts so backend specs share the same `.env`-overridable pattern.
6. **Optional UI speed boost (`storageState` caching):**
   - Authenticated non-login specs currently submit the Login form on every test. Caching one `HttpOnly` cookie `storageState` file per worker under `tmp/playwright/ui/` (cleaned by `clean-db.mjs`) could shave another ~10–15 seconds off `--workers=3` runs.

### Priority 3 — Documentation & Minor Polish

7. **Replace generic `expect(res.ok()).toBeTruthy()`** in `helpers/api.ts` and `support.ts` with `expect(res.status()).toBe(200)` (or include response text on failure) for clearer failure diagnostics.
8. **Update or archive `test/plans/`:**
   - `api-proxy-smoke.md` and `ui-login.plan.md` are accurate for their original scopes; add a brief index line pointing to v3–v5 specs or consolidate into a single living `test/README.md`.

## Refactor Verdict

**Major refactor NOT required.** The suite is already modular, parallel-safe on UI (`37/37` with 3 workers), and well-isolated on API (`35/35`). Focus effort incrementally on:
1. Adding the 4 missing v4/v5 UI coverage cases (Priority 1).
2. Pruning duplicated `createUser`/`ADMIN` exports in `test/ui/support.ts` and extracting `WorkbenchDialogs.ts` (Priority 2).
3. Switching hardcoded ports (`3095`, `3096`) in `session-restart.spec.ts` to ephemeral port `0` (Priority 1).
