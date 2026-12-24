# apiman v5 MVP plan — Runner

**Created:** 2026-12-24
**Status:** Completed (implemented and verified on `v5-mvp`, 2026-12-24)
**Branch:** `v5-mvp` (branched from `main` `531e5bf`, tracking `origin/v5-mvp`)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:** Migration `007_backfill_runner_feature.sql` (backfills `'runner'` in the existing normalized `user_feature_access` table; no new tables or columns needed).
**New dependencies:** None.

## Goal

Add a dedicated **Runner** view gated by **Feature Access** where users select saved collections/requests (or duplicate/reorder them in a run queue), choose an environment, catch missing `{{var}}` tokens (blocking the entire run until fixed), execute up to `APIMAN_RUNNER_MAX_REQUESTS` (default `10`) requests sequentially with **Stop on first error** enabled by default, inspect collapsed one-line summaries (expandable to full details), re-run or **Reset**, and export the run results as JSON (redacted by default, with optional unredacted warning).

## Finalized Owner Decisions

- **Name & key:** **Runner** (`PageView = 'workbench' | 'compare' | 'webtoken' | 'runner'`, `feature_key: 'runner'`, `.env` var `APIMAN_RUNNER_MAX_REQUESTS=10`).
- **Feature Access rollout:** Enabled by default for **all** users — existing users backfilled via migration `007_backfill_runner_feature.sql`, new users via `DEFAULT_FEATURE_KEYS`. Admins can revoke/grant it in **Feature Access**.
- **Empty & default states:**
  - If no saved requests/collections exist, display a clear message and disable **Run**.
  - All collections/requests start **unselected by default** with a message prompting the user to select requests to run.
- **Selection & run queue:**
  - Collection checkbox toggles all its requests (with indeterminate state); individual request checkboxes underneath.
  - **Sort arrows** (up/down) reorder requests in the run queue.
  - **Duplicate button** clones a request entry inside the in-memory run queue (does **not** mutate saved Workbench requests).
  - Exceeding `APIMAN_RUNNER_MAX_REQUESTS` displays a clear message showing the current limit and disables **Run**.
- **Execution:**
  - Runs **sequentially** in queue order.
  - **Stop on first error** checkbox **checked by default** (user can uncheck).
  - **Missing `{{var}}` blocks the entire run** (client pre-flight + server `400` validation) with a clear message listing what must be fixed.
  - **No Workbench History recording.**
  - Keeps the exact run configuration after finishing so the user can **re-run** immediately; provides a **Reset** button to return to the initial state.
- **Export JSON:** Matches History/Collections export behavior — **redacted by default**, with an opt-in unredacted toggle showing an explicit warning about secrets and sensitive headers.

## Current State (verified on `v5-mvp` `531e5bf`)

- **Feature registry:** [features.ts](../server/src/features.ts) defines `FEATURE_KEYS = ['workbench', 'compare', 'webtoken'] as const`. Adding `'runner'` requires no table changes because `user_feature_access` stores `feature_key TEXT`.
- **Saved collections & requests:** [saved.ts](../server/src/routes/saved.ts) serves `GET /api/workspaces`, `GET /api/workspaces/:id/tree`, and `GET /api/requests/:id`.
- **Environments & variable substitution:** [auth-config.ts](../server/src/auth-config.ts) provides `loadActiveEnvironmentMap(userId)`, `substituteVariables(input, vars)`, and `substituteRequestPayload(payload, userId)`.
- **Environment variables metadata:** `GET /api/environments/:id` ([environments.ts](../server/src/routes/environments.ts)) returns `{ id, key, value, hasValue, isSecret, enabled }` without exposing secret values.
- **Proxy execution:** `executeProxyRequest(payload, signal)` ([proxy.ts](../server/src/proxy.ts)) handles SSRF checks, DNS pinning, timeouts, redirects, header sanitization, and abort propagation.
- **Views & gating:** [App.tsx](../client/src/App.tsx) and [AppHeader.tsx](../client/src/components/AppHeader.tsx) render `PAGE_TABS` filtered by `allowedViews` from `/api/auth/session`.

## Proposed Implementation

### 1. Migration & Feature Access Registration
- **New `db/config/migrations/007_backfill_runner_feature.sql`:**
  ```sql
  INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
  SELECT id, 'runner', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
  ```
- **Update [features.ts](../server/src/features.ts):**
  - Add `'runner'` to `FEATURE_KEYS` and `FEATURE_CATALOG` (`label: 'Runner'`, `defaultEnabled: true`, `enforcement: 'server+ui'`).
- **Update [types.ts](../client/src/types.ts) & [AppHeader.tsx](../client/src/components/AppHeader.tsx):**
  - Add `'runner'` to `PageView` and `PAGE_TABS` (with `Play` icon from `lucide-react`).
- **Note on users with `runner` but NOT `workbench`:**
  - Provide read-only Runner bootstrap endpoints (`/api/runner/config`, `/api/runner/catalog`) guarded by `requireFeature('runner')` so a user with only `Runner` access can still load their saved collections/requests and environment names/variable **keys** (never secret values) without needing `workbench` permission.

### 2. Server Configuration & Backend Routes
- **Limit helper ([shared.ts](../server/src/routes/shared.ts)):**
  - `runnerMaxRequests()`: parses `APIMAN_RUNNER_MAX_REQUESTS` (default `10`, clamped to `1..100`).
  - Document in `.env.example` and `README.md`.
- **Variable helpers ([auth-config.ts](../server/src/auth-config.ts)):**
  - `loadEnvironmentMap(userId, environmentId | null)` (reused by `loadActiveEnvironmentMap(userId)`).
  - `findMissingVariables(input, availableKeys)` returning deduplicated missing `{{varName}}` names without exposing secret values.
- **New route file `server/src/routes/runner.ts` (registered in [data-api.ts](../server/src/data-api.ts)):**
  - `GET /api/runner/config` (`requireFeature('runner')`): returns `{ maxRequests }`.
  - `GET /api/runner/catalog` (`requireFeature('runner')`): returns the signed-in user's collections, saved request summaries (plus variable references extracted server-side so pre-flight checks work without exposing secret values or requiring `workbench` access), and environment summaries (`id`, `name`, `isActive`, `variableKeys`).
  - `POST /api/runner/execute` (`requireFeature('runner')`, `bodyLimit`, CSRF/origin check inherited from `data-api.ts`):
    - Accepts `{ requestIds: string[], environmentId: string | null, stopOnError?: boolean }` (note: duplicate IDs in `requestIds` are intentionally **allowed** to support cloned queue entries).
    - Validates `1 <= requestIds.length <= maxRequests` (`400` with explicit limit message if empty or exceeded).
    - Verifies ownership of every unique `requestId` and `environmentId` if provided (`404` on cross-user access).
    - Loads the selected environment map **server-side** without changing the user's active environment in Workbench.
    - **Pre-flight validation across the entire queue:** inspects URL, header keys/values, body, and auth fields for missing `{{var}}` tokens. If **any** queued request has missing variables, returns `400` with `{ error, missingVariables: [{ index, requestId, name, variables }] }` and executes **zero** requests.
    - Executes queued requests **sequentially** via `executeProxyRequest(substituted, c.req.raw.signal)`. When `stopOnError !== false`, stops on the first network/validation error or HTTP status `>= 400` (remaining items marked `status: 'skipped'`).
    - Does **not** write to `request_history`.
    - Writes audit event `runner.executed` via `writeAudit` (user, counts, `environmentId`, `stopOnError` — no secrets or bodies).
    - Returns `{ runId, startedAt, finishedAt, environmentId, environmentName, maxRequests, stopOnError, total, succeeded, failed, skipped, results }`.

### 3. Frontend — `RunnerView.tsx`
- Create `client/src/components/RunnerView.tsx` (keep `App.tsx` thin):
  - **Toolbar:**
    - Environment selector (`No env` or any user env, defaulting to currently active env).
    - **Stop on first error** checkbox (**checked by default**).
    - Queue count badge (`Selected: X / max`) — amber/red warning message when exceeding `maxRequests`.
    - **Run** / **Cancel** button (disabled when 0 requests queued, no saved requests exist, limit exceeded, or missing variables detected).
    - **Reset** button (clears queue, results, errors, resets env & `Stop on first error` back to initial state).
    - **Export JSON** button (disabled until a run finishes; opens a compact redaction modal/confirm matching `ExportHistoryModal` with redact ON by default and explicit warning when unredacted).
  - **Left pane — Collections & Queue:**
    - When **no saved collections/requests** exist: clear empty-state message explaining to create requests in Workbench first; **Run** disabled.
    - All collections/requests **unselected by default** with helper message (`"Select collections or requests to run."`).
    - Collection checkbox toggles all requests in that collection (indeterminate when partial); individual request checkboxes underneath.
    - Missing-variable indicator badge on any queued request missing a `{{var}}` in the selected environment, plus top error banner blocking **Run** until fixed.
    - **Run queue** section showing the exact ordered execution list with **up/down sort arrows**, **Duplicate** button (clones entry with a new local `queueId`), and **Remove** button.
  - **Right pane — Results:**
    - Each run result starts **collapsed** as a single scannable line: `[Method] [Name]  [Status / Error / Skipped]  [Time ms]  [Size]  [Expand]`.
    - Expanding shows resolved/redacted request metadata, headers/body, response headers, and read-only CodeMirror response body (reusing `editorSearchExtension` + `.cm-readonly` for **Find**).
    - Configuration remains intact after finishing so the user can re-run immediately.
- **Audit Log ([AuditLogDialog.tsx](../client/src/components/AuditLogDialog.tsx)):**
  - Add `'runner.executed'` to `AUDIT_ACTIONS`.

## Security Considerations

- **Server-side enforcement:** `requireFeature('runner')` guards all `/api/runner/*` routes (`403` when revoked). Users with `runner` only do not gain access to `/api/execute` or mutating Workbench endpoints.
- **RBAC / Ownership:** Every unique `requestId` and `environmentId` verified against the authenticated user (`404` on cross-user access).
- **Secrets handling:** Secret variable values (`is_secret=1`) are never sent to the browser during pre-flight checks (keys only). JSON export redacts auth credentials and sensitive headers by default with an explicit warning if unredacted is selected.
- **SSRF & resource bounds:** Every request executes through `executeProxyRequest` (SSRF allowlist, metadata block, DNS pinning, 30s timeout, response cap). `APIMAN_RUNNER_MAX_REQUESTS` bounds batch size; `c.req.raw.signal` cancels remaining requests on abort.
- **Audit logging:** Logs `runner.executed` with counts and IDs only (never payloads or secrets).

## Verification Plan

- **Backend API (`test/backend/runner.spec.ts`):**
  - Migration `007` backfills `'runner'` for existing users.
  - `403` when `'runner'` is revoked via Feature Access; `runner`-only user can run `/api/runner/*` while still receiving `403` on `/api/execute` and `/api/workspaces`.
  - Enforces `APIMAN_RUNNER_MAX_REQUESTS` (`400` when exceeded, `400` when empty).
  - Duplicate `requestIds` execute multiple times in exact submitted order.
  - Cross-user `requestId` and `environmentId` return `404`.
  - Missing `{{var}}` blocks the **entire** run (`400`, zero requests executed).
  - `stopOnError: true` stops after first failure and marks remaining `skipped`; `stopOnError: false` runs all.
  - Does not create `request_history` rows; records `runner.executed` audit event.
- **UI (`test/ui/runner/runner-view.spec.ts`):**
  - Empty state disables **Run** when no saved requests exist.
  - All unselected by default with prompt message; collection checkbox toggles children.
  - Queue reordering arrows, duplicate button, and limit-exceeded warning.
  - Missing variable blocks **Run** with clear error message.
  - Sequential execution with `Stop on first error` checked by default, collapsed one-line summaries, expand details, **Reset**, and redacted JSON export.
  - Admin can revoke **Runner** in **Feature Access** and tab disappears for restricted user.
  - Mobile `360×640` header & runner check.
- **Manual checks:** `.env.example`, `README.md`, `npm run security:precommit`, `npm run typecheck`, `npm run build`.

## Verification Results (2026-12-24)

- `npm run test:api`: **35 passed (`26.4s`)** (includes `test/backend/runner.spec.ts` `RUNNER-01` and updated `feature-access.spec.ts`).
- `npm run test:ui -- --workers=3`: **37 passed (`52.4s`)** (includes `test/ui/runner/runner-view.spec.ts`).
- `npm run security:precommit`: **passed**.
- Not run (per `AGENTS.md`): `npm run typecheck`, `npm run build` — owner to run locally before opening/merging the PR from `v5-mvp` → `main`.
