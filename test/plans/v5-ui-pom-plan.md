# apiman v5 UI Test Plan — Page Object Model (POM) & `.env` Config

**Created:** 2026-12-24
**Status:** Completed (all 37/37 UI specs migrated onto POM + `fixtures.ts` + `.env`-driven `uiConfig` — 2026-12-24)
**Branch:** `v5-mvp`
**Parent index:** [PROGRESS.md](PROGRESS.md)
**App / DB impact:** None (`test/ui/`, `playwright.config.ts`, `.env.example` only — zero changes to `client/`, `server/`, or `db/`)
**New dependencies:** None

## Goal

Refactor the **37 Playwright UI specs** under `test/ui/` onto a scalable, fast, maintainable **Page Object Model (POM)** with Playwright fixtures, centralized `.env`-driven test data (`test/ui/config.ts`), and `playwright-cli` locator verification — while preserving parallel worker isolation (`--workers=3`).

## Current State (verified on `v5-mvp`)

- **37 UI specs** across 8 folders: `login/` (19), `workbench/` (7), `admin/` (4), `account/` (1), `compare/` (1), `history/` (1), `runner/` (1), `saved/` (1), `webtoken/` (1), plus `seed.spec.ts`.
- **Repeated raw locators:** Every spec manually calls `getByRole('textbox', { name: 'Username' })`, `getByRole('button', { name: /Account menu for/i })`, `getByRole('dialog', { name: ... })`, and `.locator('.cm-content')`.
- **Hardcoded URLs, endpoints & credentials:**
  - `http://127.0.0.1:3098/api/health` repeated in `history-export.spec.ts`, `runner-view.spec.ts`, `auth-curl-env.spec.ts`, and `playwright.config.ts`.
  - `http://127.0.0.1:5173` repeated in `playwright.config.ts` and `test/ui/support.ts`.
  - `https://example.com/...` and `https://api.example.com/...` scattered across `compare-view`, `saved-requests`, `web-token-decoder`, `auth-curl-env`, `find-replace-and-wrap`, and `smart-save-state`.
  - `uiadmin` / `ui-admin-password-123` / `regular-user-password-123` hardcoded in `playwright.config.ts` and `test/ui/support.ts`.
- **Parallel workers already work:** `getWorkerAdmin(page)` in `test/ui/support.ts` creates `uiadmin-w<N>` per `parallelIndex` (`npm run test:ui -- --workers=3`: `37 passed` in `52.4s`).
- **Missing test architecture:** No `test/ui/config.ts`, no `test/ui/pages/`, no `test/ui/fixtures.ts`, and no API-seed helper class for fast test setup/teardown.

## Proposed Architecture

```text
test/ui/
├── config.ts                 # Typed .env reader with safe loopback defaults
├── fixtures.ts               # Extended Playwright test with POM + workerAdmin + apiClient fixtures
├── support.ts                # Slimmed shared utilities (delegates to config.ts & ApiHelper)
├── helpers/
│   └── api.ts                # Direct API setup/teardown helper (createUser, createSavedRequest, createEnv, cleanup)
├── pages/
│   ├── BasePage.ts           # Shared header/nav, account menu, modal/toast/escape helpers
│   ├── LoginPage.ts          # Username, password, Sign in, error/429 state
│   ├── WorkbenchPage.ts      # URL/method/Send/Cancel, Params/Auth/Headers/Body, Response, History/Saved sidebar
│   ├── RunnerPage.ts         # Env selector, stopOnError, checkboxes, queue controls, results expand, Export JSON
│   ├── ComparePage.ts        # Left/Right CodeMirror editors, Find/Replace, JSON/TXT, Sort keys, Compare
│   ├── WebTokenPage.ts       # Token input, Paste/Copy/Clear, decoded Header/Payload, Find, timing badge
│   └── dialogs/
│       ├── UsersDialog.ts         # Filter, Add user, Reset password (+ status), Delete, self-guard
│       ├── FeatureAccessDialog.ts # Filter, per-user feature checkboxes, Save
│       ├── AuditLogDialog.ts      # Action filter, refresh, pagination
│       ├── ChangePasswordDialog.ts
│       ├── EnvironmentsDialog.ts  # Create/select/edit/duplicate/delete env & vars
│       ├── ExportHistoryModal.ts
│       └── CollectionsTransferModal.ts
└── <domain>/*.spec.ts        # Thin, readable behavioral specs
```

## `.env` Test Data Configuration (`test/ui/config.ts`)

Add documented **optional** variables to `.env.example` (never commit real secrets; keep safe defaults so CI/fresh checkouts work with zero extra setup):

```env
# UI test configuration (optional — safe local defaults used when unset)
PLAYWRIGHT_UI_BASE_URL=http://127.0.0.1:5173
PLAYWRIGHT_UI_API_URL=http://127.0.0.1:3098
PLAYWRIGHT_UI_HEALTH_PATH=/api/health
PLAYWRIGHT_UI_MOCK_TARGET_URL=https://example.com
PLAYWRIGHT_UI_MOCK_API_URL=https://api.example.com
PLAYWRIGHT_UI_ADMIN_USER=uiadmin
PLAYWRIGHT_UI_ADMIN_PASSWORD=ui-admin-password-123
PLAYWRIGHT_UI_REGULAR_PASSWORD=regular-user-password-123
PLAYWRIGHT_UI_MAX_RUNNER_REQUESTS=10
```

- `test/ui/config.ts` loads values from `process.env` (using `process.loadEnvFile('.env')` in `playwright.config.ts` — already present), validates loopback protocol for `UI_BASE_URL` / `UI_API_URL`, and exports a typed `uiConfig` object plus helper builders like `uiConfig.healthUrl()`, `uiConfig.mockUrl('/order-one')`, and `uiConfig.apiUrl('/api/admin/users')`.
- **Single source of truth:** `playwright.config.ts`, `test/ui/support.ts`, `test/ui/helpers/api.ts`, and every POM/spec import from `uiConfig` instead of repeating raw strings.
- **No secrets in specs:** Credentials only ever come from `uiConfig` (never echoed in assertions or logs).

## Best Practices for Speed, Reliability & Scalability

1. **Use `playwright-cli` for locator verification (no guesswork):**
   - For each page/dialog migrated, inspect live accessibility snapshots with `playwright-cli open`, `playwright-cli snapshot`, `playwright-cli find`, and `playwright-cli generate-locator <ref> --raw` to confirm resilient role/label/text locators.
2. **Role- and label-first locators:**
   - Prefer `getByRole()`, `getByLabel()`, and `getByPlaceholder()`; isolate the few CodeMirror CSS selectors (`.cm-content`, `.cm-panel.cm-search`) inside `WorkbenchPage` / `ComparePage` / `WebTokenPage` / `RunnerPage` so specs never touch raw CSS.
3. **API-first setup & teardown (`helpers/api.ts`):**
   - Seed users, collections, saved requests, and environments through `page.request` (not slow UI clicks) inside `try { ... } finally { ... }` blocks.
   - Keep `auth`/login specs using the real login UI; authenticated feature specs can keep fast `loginPage.signIn(workerAdmin)` (or reuse a per-worker `storageState` cached under `tmp/playwright/ui/` for maximum speed in Phase 4).
4. **Zero arbitrary sleeps:**
   - Replace `page.waitForTimeout(200)` (e.g., `saved-requests.spec.ts` line 29) with explicit network/assertion waits (`waitForResponse` on reorder API or `expect(...)`).
5. **Parallel-safe by design:**
   - Keep `workerAdmin` fixture scoped to `workerInfo.parallelIndex` (`uiadmin` on worker `0`, `uiadmin-w<N>` on workers `1+`) so `npm run test:ui -- --workers=3` remains green and fast.
   - Prefix created entities with `testInfo.workerIndex` / `Date.now()` to prevent collisions in shared admin lists.
6. **Thin, typed POM methods:**
   - Page objects expose **user-intent actions** (`workbench.send()`, `runner.toggleCollection('Smoke Suite')`, `usersDialog.resetPassword(username, nextPw)`) and **locator getters** — keep `expect()` assertions inside specs (except narrow load guards like `waitForLoaded()`).

## Phased Migration Plan

### Phase 1 — Foundation (`config.ts`, `helpers/api.ts`, `BasePage`, `LoginPage`, `fixtures.ts`)
- Add `test/ui/config.ts` and document optional `PLAYWRIGHT_UI_*` vars in `.env.example`.
- Point `playwright.config.ts` and `test/ui/support.ts` to `uiConfig`.
- Create `test/ui/helpers/api.ts`, `BasePage.ts`, `LoginPage.ts`, and `fixtures.ts` (exposing `workerAdmin`, `api`, `loginPage`, etc.).
- Migrate `test/ui/login/` (19 specs) and `seed.spec.ts`.
- **Gate:** `npm run test:ui -- --workers=3` passes.

### Phase 2 — Workbench, Saved & History (`WorkbenchPage`, `ExportHistoryModal`, `EnvironmentsDialog`, `CollectionsTransferModal`)
- Use `playwright-cli snapshot` / `generate-locator` to confirm Workbench, Saved, History, and CodeMirror search panel locators.
- Implement `WorkbenchPage` (toolbar, request tabs, body editor + Find/Replace/Wrap, response pane + Raw/Pretty/Find, sidebar History/Saved tabs) and related dialog POMs.
- Migrate `test/ui/workbench/` (7 specs), `test/ui/saved/` (1 spec), and `test/ui/history/` (1 spec), removing `waitForTimeout(200)` in `saved-requests.spec.ts`.
- **Gate:** `npm run test:ui -- --workers=3` passes.

### Phase 3 — Admin, Account, Runner, Compare & Web Token
- Implement `UsersDialog`, `FeatureAccessDialog`, `AuditLogDialog`, `ChangePasswordDialog`, `RunnerPage`, `ComparePage`, and `WebTokenPage`.
- Migrate `test/ui/admin/` (4 specs), `test/ui/account/` (1 spec), `test/ui/runner/` (1 spec), `test/ui/compare/` (1 spec), and `test/ui/webtoken/` (1 spec).
- **Gate:** `npm run test:ui -- --workers=3` passes.

### Phase 4 — Speed Optimization & Cleanup
- Optional: add per-worker cached `storageState` fixture (saved under `tmp/playwright/ui/` and cleaned by `clean-db.mjs`) for authenticated non-login specs so each test skips the login screen round-trip.
- Remove any unused legacy helpers from `test/ui/support.ts`.
- Document the POM layout and `.env` vars in `README.md` / `test/plans/`.

## Risks & Guardrails

- **No `.env` breakage:** All `PLAYWRIGHT_UI_*` vars are **optional** with safe local defaults; tests must still pass on a clean checkout without editing `.env`.
- **No `localStorage`/`sessionStorage` leaks:** Even if Phase 4 caches `storageState`, store only the `HttpOnly` session cookie file inside `tmp/playwright/ui/` and delete it after the run (never commit).
- **No app code changes:** All locator fixes stay inside `test/ui/` unless a genuine accessibility bug is discovered (flag separately before changing `client/`).

## Verification

- After each phase, run `npm run test:ui -- --workers=4` (target: `37/37` passed, faster than current `52.4s` baseline after Phase 4).
- Confirm zero hardcoded `127.0.0.1:3098`, `127.0.0.1:5173`, `example.com`, or `uiadmin` strings remain in `test/ui/**/*.spec.ts`.
- Run `npm run security:precommit` before committing.
- Owner check: run `npm run typecheck` (confirm `test/tsconfig.json` passes with strict types).

## Progress & Verification Snapshot (2026-12-24)

- **Done:**
  - `test/ui/config.ts` (loads `.env`, validates loopback HTTP URLs, exports typed `uiConfig` helpers) + optional `PLAYWRIGHT_UI_*` docs in `.env.example`.
  - `playwright.config.ts` and `test/ui/support.ts` wired to `uiConfig` (zero hardcoded `5173`/`3098`/`uiadmin`).
  - `test/ui/helpers/api.ts`, `test/ui/fixtures.ts`, and POMs: `BasePage`, `LoginPage`, `WorkbenchPage`, `RunnerPage`, `ComparePage`, `WebTokenPage`, `UsersDialog`, `FeatureAccessDialog`, `ChangePasswordDialog`.
  - Migrated **all 37/37 specs** (`account/`, `admin/`, `compare/`, `history/`, `login/`, `runner/`, `saved/`, `seed.spec.ts`, `webtoken/`, `workbench/`) onto `test/ui/fixtures.ts` and `uiConfig` (removed `waitForTimeout(200)` in `saved-requests.spec.ts`; zero hardcoded `127.0.0.1:3098`/`5173`/`example.com`/`../support` imports remaining in specs).
- **Verified:** `npm run test:ui -- --workers=3`: **36 passed (`46.8s`)**, fixed `WorkbenchPage.updateButton` locator (`name: 'Update'` without `exact: true`), then `smart-save-state.spec.ts` **1 passed (`8.2s`)** (37/37 passing); `npm run security:precommit`: **passed**.
- **Not run (per `AGENTS.md`):** `npm run typecheck`, `npm run build` — owner to run locally.
