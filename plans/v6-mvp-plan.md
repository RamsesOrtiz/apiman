# apiman v6 MVP plan — API Mock

**Created:** 2026-12-24
**Status:** Closed (merged to `main` via PR #8 `c57f329`; owner confirmed `npm run typecheck` & `npm run build` passed 2026-12-26)
**Branch:** `v6-mvp` (branched from `main` `392cf61`, tracking `origin/v6-mvp`)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:** Migration `008_api_mocks.sql` (new `mock_endpoints` table + `'mocks'` backfill in `user_feature_access`).
**New dependencies:** None.

## Goal

Add a dedicated **API Mock** view gated by **Feature Access** where users create up to `APIMAN_MOCKS_MAX_PER_USER` (default `5`) local mock HTTP endpoints served live (no restart needed) at `/api/mock/:username/:method/:name`. Mocks require the owner to have an active logged-in session in SQLite, enforce configurable `.env` rate limits, validate every field strictly before allowing save, reuse cURL import/copy, and include `hit_count`, `last_called_at`, simulated `delay_ms` (`0–5000`), and **Test in Workbench**.

## Finalized Owner Decisions

- **UI label:** **`API Mock`** (code/feature key/routes stay `mocks` / `/api/mock/...`).
- **URL namespace:** **`/api/mock/<username_lowercase>/<method_lowercase>/<name>`** (zero cross-user collisions; allows same `name` with different methods).
- **Live mock auth model:** No `Authorization` header or cookie required from callers (works from `curl`, browsers, Workbench, and Runner), **but the mock owner must have an active unexpired session in SQLite `sessions`** (`403` when the owner is logged out or session expired).
- **Rate limiting:** Enforce a per-mock (or per-owner) sliding-window rate limit configurable via `.env`:
  - `APIMAN_MOCK_RATE_LIMIT_MAX=60` (default `60` requests per window)
  - `APIMAN_MOCK_RATE_LIMIT_WINDOW_MS=60000` (default `60s`)
  - Returns `429` with `Retry-After` header when exceeded.
- **Per-user cap:** `APIMAN_MOCKS_MAX_PER_USER=5` (clamped `1–100`).
- **Feature Access rollout:** Enabled by default for **all** users — existing users backfilled via migration `008_api_mocks.sql`, new users via `DEFAULT_FEATURE_KEYS`. Admins can grant/revoke `'mocks'` in **Feature Access**.
- **Bonus features included:** `hit_count`, `last_called_at`, simulated `delay_ms` (`0–5000`), and **Test in Workbench** button.

## Architecture

### 1. Database Migration (`db/config/migrations/008_api_mocks.sql`)
```sql
CREATE TABLE mock_endpoints (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS')),
  status_code INTEGER NOT NULL DEFAULT 200 CHECK (status_code BETWEEN 100 AND 599),
  headers_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  delay_ms INTEGER NOT NULL DEFAULT 0 CHECK (delay_ms BETWEEN 0 AND 5000),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_called_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX mock_endpoints_owner_idx ON mock_endpoints(owner_user_id);
CREATE UNIQUE INDEX mock_endpoints_owner_method_name_idx ON mock_endpoints(owner_user_id, method, name COLLATE NOCASE);

-- Backfill 'mocks' feature for all existing users.
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'mocks', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
```

### 2. Backend (`server/src/`)
- **`features.ts`:** Add `'mocks'` to `FEATURE_KEYS` and `FEATURE_CATALOG` (`label: 'API Mock'`, `defaultEnabled: true`, `enforcement: 'server+ui'`).
- **`routes/shared.ts`:** Add `mocksLimitPerUser()` (`APIMAN_MOCKS_MAX_PER_USER`, default `5`, clamped `1–100`), `mockRateLimitMax()` (`APIMAN_MOCK_RATE_LIMIT_MAX`, default `60`), and `mockRateLimitWindowMs()` (`APIMAN_MOCK_RATE_LIMIT_WINDOW_MS`, default `60000`).
- **New `routes/mocks.ts` (inside `createDataApi()`, guarded by `requireFeature('mocks')`):**
  - `GET /api/mocks` — returns `{ items, count, limit, username, baseUrl, rateLimitMax, rateLimitWindowMs }`.
  - `POST /api/mocks` (`bodyLimit` `600 KiB`) — enforces `APIMAN_MOCKS_MAX_PER_USER`, validates all fields, returns `201` with created mock + live URL, logs `mock.created`.
  - `PATCH /api/mocks/:id` — ownership-checked (`404` cross-user), validates all fields, logs `mock.updated`.
  - `DELETE /api/mocks/:id` — ownership-checked (`404`), logs `mock.deleted`.
  - **Strict validation:**
    - `name`: `1–64` chars, `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`.
    - `method`: in `ALLOWED_METHODS`.
    - `statusCode`: integer `100–599`.
    - `headers`: max 50 rows, valid names, no CRLF (`\r`/`\n`), reject hop-by-hop headers (`host`, `content-length`, `transfer-encoding`, `connection`).
    - `body`: `<= 512 KiB`; if `Content-Type` declares `application/json` and body is non-empty, validate `JSON.parse(body)`.
    - `delayMs`: integer `0–5000`.
    - Duplicate `(owner_user_id, method, name)` returns `409`.
- **Live mock responder in [index.ts](../server/src/index.ts) (mounted BEFORE `app.route('/api', createDataApi())`):**
  - `app.all('/api/mock/:username/:method/:name', ...)`
  - Resolves owner by `LOWER(username) = LOWER(:username)` (`is_active = 1`), checks `'mocks'` feature access (`403` if revoked), and checks owner has an unexpired row in `sessions` (`expires_at > Date.now()`, `403` if signed out).
  - Validates `:method` segment against `ALLOWED_METHODS` (`400` if invalid) and verifies HTTP request method matches `:method` (`405` + `Allow` header on mismatch).
  - Applies in-memory sliding-window rate limit keyed by `${owner.id}:${method}:${name.toLowerCase()}` (`429` + `Retry-After` when exceeded).
  - Looks up active mock (`is_active = 1`); returns `404` if missing or inactive.
  - Applies optional `delay_ms` (cancellable via `c.req.raw.signal`).
  - Atomically increments `hit_count` and sets `last_called_at`.
  - Sets configured response headers + `X-Content-Type-Options: nosniff` + `Cache-Control: no-store` (+ `Content-Security-Policy: sandbox` if `Content-Type` is HTML/SVG).
  - Returns exact configured `status_code` and `body` (`null` body for `HEAD`/`204`/`304`).

### 3. Frontend (`client/src/`)
- **`types.ts`:** Add `'mocks'` to `PageView` and `MockEndpoint` interface.
- **`AppHeader.tsx`:** Add `{ id: 'mocks', label: 'API Mock', icon: Webhook }` to `PAGE_TABS`.
- **`AuditLogDialog.tsx`:** Add `'mock.created'`, `'mock.updated'`, `'mock.deleted'` to `AUDIT_ACTIONS`.
- **New `components/MocksView.tsx`:**
  - Left pane: limit badge (`X / max`), rate-limit hint badge, **New Mock** button (disabled at limit), mock list rows with method badge, `/api/mock/<user>/<method>/<name>`, status pill, **Active** toggle, hit count, delete button (`ConfirmModal`).
  - Right pane: Name slug input, Method select, Status code input (`100–599`), Active switch, Delay (ms) input (`0–5000`), live preview URL, **Import cURL** (reuses `ImportCurlModal` + `parseCurl`), **Copy cURL** (reuses `toCurl`), **Test in Workbench** button, `KeyValueEditor` for response headers, CodeMirror response body editor (`editorSearchExtension`, `lineWrappingExtension`, JSON Format, Find/Replace).
  - Strict inline validation messages + error banner; **Save / Create / Update** disabled while any error exists.
- **`App.tsx`:** Wire `'mocks'` into `allowedViews`, `hasMocks`, and **Test in Workbench** callback (sets method, URL, `allowPrivateNetwork: true`, switches to Workbench).

## Security Considerations

- **Session-gated live mocks:** Owner must have an active unexpired DB session (`sessions`); signing out immediately disables all their mocks (`403`).
- **Rate limiting:** Sliding-window cap via `APIMAN_MOCK_RATE_LIMIT_MAX` / `APIMAN_MOCK_RATE_LIMIT_WINDOW_MS` returns `429` + `Retry-After`.
- **Stored XSS / header injection:** `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox` on HTML/SVG, CRLF and hop-by-hop headers rejected.
- **RBAC & ownership:** Management routes require `requireFeature('mocks')` + CSRF + ownership (`404` cross-user).
- **SSRF unchanged:** Calling `/api/mock/*` from Workbench/Runner still requires **Private network: Allowed**.
- **Audit logging:** Logs `mock.created`, `mock.updated`, `mock.deleted` metadata only.

## Verification Plan

- **Backend API (`test/backend/mocks.spec.ts`):**
  - Feature Access gating (`403` when revoked), per-user cap (`APIMAN_MOCKS_MAX_PER_USER`), strict validation (`400` on bad slug/status/CRLF/hop-by-hop/invalid JSON).
  - Live `/api/mock/:username/:method/:name` works without auth header while owner is signed in, returns uniform `404` (`Mock endpoint could not be reached.`) when the owner is unknown/disabled/signed out, feature is revoked, or mock is inactive/missing, `405` + `Allow` on method mismatch, `429` + `Retry-After` on rate-limit hit, and increments `hit_count`.
  - Cross-user `PATCH`/`DELETE` returns `404`; same name with different methods works cleanly.
  - `mock.created`/`mock.updated`/`mock.deleted` audit events recorded.
- **UI (`test/ui/mocks/mocks-view.spec.ts` + `MocksPage.ts` POM):**
  - Inline validation blocks save on invalid name/status/JSON.
  - Create, activate multiple mocks, import/copy cURL, **Test in Workbench** hits mock and matches configured status/body.
  - Admin revokes **API Mock** in **Feature Access** → tab disappears.
  - Mobile `360×640` overflow check.
- **Checks:** `.env.example`, `README.md`, `ARCHITECTURE.md`, `npm run test:api -- --workers=3`, `npm run test:ui -- --workers=3`, `npm run security:precommit`, owner runs `npm run typecheck` & `npm run build`.

## Verification Results (2026-12-24)

- **Security review fixes applied:**
  - Unconditionally sets `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` after applying custom headers on all live mock responses.
  - Added `te`, `trailer`, `proxy-authenticate`, `proxy-authorization`, `x-content-type-options`, `cache-control`, `content-security-policy`, and `set-cookie` to `FORBIDDEN_RESPONSE_HEADERS` (server and client).
  - Validated `rawName` slug and looked up active `mock_endpoints` before inserting into `mockHitWindows` (keyed by `${owner.id}:${row.id}`), with expired-bucket pruning when `mockHitWindows.size > 500`.
  - Rejected control/non-Latin-1 header values (`INVALID_HEADER_VALUE_PATTERN`) and re-checked `HEADER_NAME_PATTERN` in `handlePublicMockRequest`.
- **Test fixes:**
  - Updated `test/backend/mocks.spec.ts` (`MOCK-01`) to send `POST` on the `/post/users` logout test and assert `content-security-policy: sandbox` and `cache-control: no-store`.
  - Scoped `LoginPage.signInAs` in `test/ui/pages/LoginPage.ts` to `header` so history entries containing the username (e.g., `/api/mock/uiadmin/...`) do not cause strict-mode locator collisions.
- **Automated suites:**
  - `npm run test:api -- --workers=3`: **36 passed (10.9s)**
  - `npm run test:ui -- --workers=3`: **40 passed (49.4s)**
- **Owner follow-up:** Run `npm run typecheck` and `npm run build` locally before merging PR `v6-mvp` → `main`.
- **Post-review hardening (2026-12-24):**
  - Uniform `404` `{ error: 'Mock endpoint could not be reached.' }` for unknown/inactive users, revoked `'mocks'` feature, signed-out owners, invalid slugs, and inactive/missing mocks (eliminates username/session-state enumeration).
  - Wrapped `POST /api/mocks` cap check, duplicate check, and insert inside `db.transaction(...).immediate()`.
  - Fixed `PATCH /api/mocks/:id` explicit `null` handling (`=== undefined` checks).
  - Split `MocksView.tsx` into `client/src/components/mocks/{mockValidation.ts,MockListPane.tsx,MockEditorPane.tsx}` and aligned client header validation with the server.
  - Disabled **Update Mock** when no changes exist (`isDraftEqual` / `isDirty` in `MocksView`).
  - Extracted shared `runThrottledAuth` helper in `server/src/index.ts` and returned `user.features` from `POST /api/auth/session`.
  - Updated stale `api-smoke.spec.ts` reference in `.agents/skills/security-gate/SKILL.md` and normalized LF endings on modified skill files.
  - Expanded `test/backend/mocks.spec.ts` and `test/ui/mocks/mocks-view.spec.ts`.
  - Verified after hardening: `npm run test:api -- --workers=3`: **36 passed (12.2s)**; `npm run test:ui -- --workers=3`: **39/40** + `mocks-view.spec.ts` re-run after async checkbox & dirty-state assertions: **1 passed (2.9s)**; `npm run security:precommit`: **passed**.
