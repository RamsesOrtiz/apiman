# SQLite persistence implementation plan

**Created:** 2026-12-21  
**Revised:** 2026-12-21 (aligned with MVP plans and current `server/` code; added v1 scope cut, test isolation, token revocation, storage limits, and go/no-go gates)  
**Status:** Implementation code and documentation for Phases 0–5 are in place and API-verified. Manual developer account cutover and browser/accessibility/release checks remain open; the definition of done is not met yet.  
**Related plans:** [v1 MVP completion plan](v1-mvp-completion-plan.md) · [v1 MVP status and roadmap](v1-mvp-status-and-roadmap.md) · [Progress index](PROGRESS.md)

## Purpose

Replace in-memory sessions, plaintext `local-data/users.json` authentication, and session-only client history with one local SQLite database at `db/apiman.db`. The legacy users file is an optional one-time migration source only; it is not required for startup, authentication, or testing. New installs bootstrap the first admin from environment credentials. This closes the open persistence, authentication, history-restoration, and saved-request items tracked in both MVP plans while keeping APIman local-first, single-process, and free of external database services.

## v1 scope decision (supersedes the "no durable store for v1" proposal)

The [completion plan](v1-mvp-completion-plan.md) originally proposed session-only history and no collections for v1, with SQLite deferred "if durable persistence is selected". The owner has selected durable persistence for v1 (decisions below). This plan follows that plan's section **"If durable persistence is selected for v1 instead"**, with one deliberate change: the database lives in `db/` rather than `local-data/`.

> [!NOTE]
> `AGENTS.md` was updated on 2026-12-21 to make SQLite the approved v1 data store and to add database, path, and test-isolation rules.

### v1 must-have vs. post-v1

To advance the MVP without over-building, implementation is split into a **v1 cut** and **stretch** items. The schema supports both from day one so stretch items need no migration.

| Area | v1 must-have | Stretch / post-v1 |
|---|---|---|
| Auth | SQLite users, `scrypt` hashes, persistent DB sessions, one-time `users.json` import, env bootstrap admin | Self-service "change my password", login throttling beyond the basic limiter |
| History | Persistent full request + response, 100-entry cap, restore, delete one, clear all | Export/import |
| Saved requests | Default **Personal** workspace with collections + saved requests (CRUD, move between collections) | Multiple workspaces per user (create/rename/delete + switcher UI), drag-and-drop reordering |
| Users | Admin-only list/create/disable/reset password/delete, last-admin + self-lockout guardrails | Audit-log viewer UI |
| Out of scope | Shared/team workspaces, environments/variables, cloud sync, encryption at rest | — |

## Confirmed product and technical decisions

| Decision | Confirmed choice |
|---|---|
| SQLite driver | `better-sqlite3` (plus `@types/better-sqlite3`). It is mature, has a synchronous API, and works on Node 22+. Adoption is gated on the Phase 1 go/no-go check (prebuilt binary for Node 24.4.1 on Windows, `npm audit` clean). **Fallback:** `node:sqlite` (built in; no native build), if its stability on the supported Node floor is acceptable at that time. Keep all SQL behind a thin `server/src/db.ts` wrapper so the driver can be swapped. |
| Workspaces & saved data | Personal workspaces per user, each with saved collections and saved requests. The v1 UI exposes only the default **Personal** workspace (see scope table). Shared workspaces and environment variables are out of scope. |
| Auth & session migration | Hash passwords with Node's built-in `crypto.scrypt` (async; random salt per user; versioned parameters; verified with `crypto.timingSafeEqual`). Auto-import `local-data/users.json` on first run when `users` is empty. Persist sessions in SQLite so logins survive server restarts. If there are no DB users and no `users.json`, `PROXY_AUTH_USER` / `PROXY_AUTH_PASSWORD` seed a **hashed** bootstrap admin (used by isolated tests). |
| Request history | Persist the full request configuration and response in SQLite, with a per-user cap of 100 entries. Request fields: `method`, `url`, `headers`, `body`, `allowPrivateNetwork`. Response fields: status, time, size, headers, body. Stored response bodies are capped separately (see limits). Support deleting one entry and clearing all of the current user's history. |
| User management & RBAC | Only `admin` users can create, update, disable, reset passwords for, or delete users. Regular `user` accounts can only use basic workbench functions on their own workspace, collections, saved requests, and history. |

## Database layout, runtime config, and lifecycle

```text
db/
├── config/                    # Tracked in Git (schema, migrations, DB config)
│   ├── migrations/
│   │   └── 001_initial.sql    # Forward-only DDL creating all tables & indexes
│   └── README.md              # Conventions for adding future migrations/config
├── backups/                   # Ignored: automatic pre-migration backups
├── apiman.db                  # Ignored by Git (runtime SQLite data)
├── apiman.db-wal              # Ignored by Git (WAL journal)
└── apiman.db-shm              # Ignored by Git (shared memory)
```

- **Path resolution (important):** Today `server/` resolves `.env` and `users.json` from `process.cwd()` and `cwd/..`. The cwd is `server/` under `npm run dev` and the repo root under Playwright (`node server/dist/index.js`). Resolve the **repo root from `import.meta.url`** instead (`server/src/*.ts` and `server/dist/*.js` are both two levels below the root). Use that root for `db/apiman.db` and `db/config/migrations/`. This also works after `tsc`, which does not copy `.sql` files; they are read from the tracked `db/config/` folder, not from `dist/`.
- **Default path:** `db/apiman.db` (`db/` is created on startup if missing).
- **Environment overrides:**
  - `APIMAN_DB_PATH`: alternative DB file (relative paths resolve from the repo root). Used by Playwright and QA runs, for example `tmp/playwright/apiman-test.db`.
  - `APIMAN_USERS_IMPORT=off`: disables the `users.json` import. **Required for the isolated test server**; otherwise it would import the developer's real `local-data/users.json`, because it runs from the repo root.
  - `APIMAN_HISTORY_LIMIT` (default `100`, clamped 10–1000) and `APIMAN_HISTORY_MAX_BODY_BYTES` (default `1048576`).
- **Tracked schema & config (`db/config/`):** All DDL lives as ordered `*.sql` files committed to Git.
- **Retiring `local-data/`:** The directory is absent in the developer workspace as of 2026-12-21. Existing SQLite users remain the source of authentication; the optional one-time importer is dormant unless the database is empty and a file is explicitly present. The server never deletes legacy files automatically.
- **Git hygiene:** `.gitignore` already ignores `*.db`, `*.db-wal`, `*.db-shm`, and `*.db-journal` globally, which covers `db/`. Add only `db/backups/`. Do **not** ignore the whole `db/` folder, so `db/config/` stays tracked. Add a pre-commit check (see the security gate) confirming that no `db/*.db*` file is staged.
- **File permissions:** On POSIX, create the DB with mode `0600` and `db/` with `0700`. On Windows, rely on the user-profile ACL.
- **Connection pragmas on startup:** `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL`.
- **Clean shutdown:** On `SIGINT` / `SIGTERM`, stop the HTTP server, then close the DB handle so the WAL checkpoints. Playwright's `webServer` teardown must also leave no lock files behind.

## Schema design (`db/config/migrations/001_initial.sql`)

**Migration runner rules:**

- Use a forward-only `schema_migrations` table (`version INTEGER PRIMARY KEY`, `filename TEXT NOT NULL`, `checksum TEXT NOT NULL`, `applied_at INTEGER NOT NULL`).
- Run at startup, **before** `serve()`. Scan `db/config/migrations/NNN_*.sql`, sort by numeric prefix, and apply each unapplied file in its own `BEGIN IMMEDIATE` transaction.
- **Refuse to start** with a clear message in either case:
  - an applied file's SHA-256 checksum has changed (migrations are immutable once applied);
  - the DB has a version newer than the highest known file (downgrade protection).
- Before applying migrations to an **existing, non-empty** DB, write a backup to `db/backups/apiman-<timestamp>-v<from>.db` using the driver's online backup API. Keep the last 5 backups.

**Conventions:**

- `created_at` and `updated_at` timestamps are UTC ISO-8601 strings (`TEXT`, e.g. `2026-12-22T12:16:21.123Z`, added in `002_datetime_timestamps.sql`); internal TTL/throttle columns (`sessions.expires_at`, `sessions.last_seen_at`, `schema_migrations.applied_at`) remain Unix epoch milliseconds (`INTEGER`).
- IDs are UUID v4 `TEXT` from `node:crypto.randomUUID()`.
- Booleans are `INTEGER` with `CHECK (col IN (0,1))`.

### `users`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | UUID v4 |
| `username` | `TEXT NOT NULL UNIQUE COLLATE NOCASE` | **Decision:** trimmed and case-insensitive unique (`Admin` = `admin`). 1–64 chars, `[A-Za-z0-9._-]`. Stored as entered. |
| `display_name` | `TEXT NOT NULL` | 1–80 chars; shown in the header/account menu |
| `password_hash` | `TEXT NOT NULL` | `scrypt$N=16384,r=8,p=1$<salt-b64url>$<hash-b64url>`. Parameters are stored so they can be tuned later. Never returned by any API. |
| `role` | `TEXT NOT NULL CHECK (role IN ('admin','user'))` | Single, clear role hierarchy |
| `is_active` | `INTEGER NOT NULL DEFAULT 1` | `0` blocks login and revokes sessions and tokens immediately |
| `auth_version` | `INTEGER NOT NULL DEFAULT 1` | Incremented on password reset, disable, or role change. Embedded in bearer tokens to revoke them (see sessions). |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`) |

### `sessions`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | SHA-256 hex of the opaque 32-byte cookie value. The raw value is never stored. |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Owning user |
| `expires_at` | `INTEGER NOT NULL` | Absolute expiry. Indexed for pruning. |
| `created_at` / `last_seen_at` | `TEXT NOT NULL` / `INTEGER NOT NULL` | `created_at` is UTC ISO-8601; `last_seen_at` is epoch ms (updated at most once per minute) |

Index: `(user_id)`, `(expires_at)`.

### `workspaces`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | UUID v4 |
| `owner_user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Personal workspace owner |
| `name` | `TEXT NOT NULL` | 1–80 chars; the default is `"Personal"` |
| `is_default` | `INTEGER NOT NULL DEFAULT 0` | Exactly one default per user, enforced by a partial unique index |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`) |

Indexes: `(owner_user_id)`; `UNIQUE (owner_user_id) WHERE is_default = 1`.

### `collections`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | UUID v4 |
| `workspace_id` | `TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE` | Owning workspace |
| `name` | `TEXT NOT NULL` | 1–120 chars |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` | Display ordering |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`) |

Index: `(workspace_id, sort_order)`.

### `saved_requests`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | UUID v4 |
| `workspace_id` | `TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE` | Allows a direct ownership check without extra joins |
| `collection_id` | `TEXT REFERENCES collections(id) ON DELETE SET NULL` | Null means uncategorized. **The app must verify that the collection belongs to the same `workspace_id`.** |
| `name` | `TEXT NOT NULL` | 1–160 chars |
| `method` | `TEXT NOT NULL CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'))` | Same list as `ALLOWED_METHODS` in `server/src/types.ts` |
| `url` | `TEXT NOT NULL` | Raw URL; the query string stays the single source of truth for Params. Max 8 KB. |
| `headers_json` | `TEXT NOT NULL DEFAULT '[]'` | JSON array of `{ key, value, enabled }`, at most 100 rows. UI row ids are regenerated on load. |
| `body` | `TEXT NOT NULL DEFAULT ''` | Same 2 MB limit as the proxy |
| `allow_private_network` | `INTEGER NOT NULL DEFAULT 0` | `0`/`1` |
| `sort_order` | `INTEGER NOT NULL DEFAULT 0` | Order within a collection or the workspace |
| `created_at` / `updated_at` | `TEXT NOT NULL` | UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`) |

Index: `(workspace_id, collection_id, sort_order)`.

### `request_history`

| Column | Type | Notes |
|---|---|---|
| `id` | `TEXT PRIMARY KEY` | UUID v4 |
| `user_id` | `TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Owner, for retention and isolation |
| `workspace_id` | `TEXT REFERENCES workspaces(id) ON DELETE SET NULL` | Optional link to the active workspace |
| `method` / `url` | `TEXT NOT NULL` | Exact executed request |
| `headers_json` | `TEXT NOT NULL DEFAULT '[]'` | Snapshot of the full request headers, including disabled rows, so restore is exact |
| `body` | `TEXT NOT NULL DEFAULT ''` | Request body (≤ 2 MB proxy limit) |
| `allow_private_network` | `INTEGER NOT NULL DEFAULT 0` | Restored when the entry is reselected |
| `response_status` / `response_status_text` | `INTEGER NOT NULL` / `TEXT NOT NULL DEFAULT ''` | Upstream status |
| `response_time_ms` / `response_size_bytes` | `REAL NOT NULL` / `INTEGER NOT NULL` | Measured duration; **original** upstream size |
| `response_headers_json` | `TEXT NOT NULL DEFAULT '{}'` | Response headers map |
| `response_body` | `TEXT NOT NULL DEFAULT ''` | Truncated to `APIMAN_HISTORY_MAX_BODY_BYTES` (default 1 MB). The proxy allows up to 5 MB; without this cap, 100 entries could reach about 500 MB per user. |
| `response_body_truncated` | `INTEGER NOT NULL DEFAULT 0` | The UI shows "Response body truncated in history" when this is `1` |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`) |

Index: `(user_id, created_at DESC)`.  
Retention: in the same transaction as each insert, delete that user's oldest rows beyond `APIMAN_HISTORY_LIMIT`.

### `audit_events` (lightweight security trail)

| Column | Type | Notes |
|---|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | Monotonic ID |
| `actor_user_id` / `target_user_id` | `TEXT REFERENCES users(id) ON DELETE SET NULL` | Who acted and on whom |
| `action` | `TEXT NOT NULL` | Examples: `user.created`, `user.updated`, `user.disabled`, `user.password_reset`, `user.deleted`, `users.migrated_from_json`, `users.bootstrap_admin`, `auth.login_failed` |
| `details_json` | `TEXT NOT NULL DEFAULT '{}'` | Non-secret metadata only. Never passwords, tokens, URLs, headers, or bodies. |
| `created_at` | `TEXT NOT NULL` | UTC ISO-8601. Rows older than 90 days are pruned at startup. |

## Data sensitivity

History and saved requests intentionally keep **runnable** requests, so they can contain API keys, `Authorization` headers, and response secrets in **plaintext** inside `db/apiman.db`. For a local, single-machine tool this is accepted for v1, with these mitigations:

- file permissions;
- the DB is never committed;
- clear-all history and per-entry delete;
- user deletion cascades all of that user's data;
- README warns users not to share or sync `db/apiman.db` and to treat backups as sensitive.

APIman's own login token and session cookie are **never** written into history or saved requests. Encryption at rest is out of scope for v1.

## Authentication, migration, and RBAC rules

### Password hashing
- Use async `crypto.scrypt` (it does not block the event loop) with N=16384, r=8, p=1, a 16-byte salt, and a 64-byte key. Store the parameters in the hash string.
- Compare derived keys with `crypto.timingSafeEqual`. For unknown usernames, hash against a fixed dummy hash so response timing does not reveal whether an account exists.
- Passwords must be 8–256 characters (on create, reset, and bootstrap). Imported `users.json` passwords below 8 characters are still imported, but a startup warning tells the admin to reset them.

### Startup bootstrap order (runs once, after migrations, before `serve()`)
1. **Users exist in the DB:** use SQLite only. Never re-import, and never read `users.json` or env credentials for login.
2. **Else, if import is enabled (`APIMAN_USERS_IMPORT` ≠ `off`) and `users.json` exists** (`APIMAN_USERS_FILE` or the default `local-data/users.json`):
   - Validate entries with the same rules as today's `loadConfiguredUsers()`.
   - Map roles: `roles` containing `'admin'` becomes `admin`, otherwise `user`. Entries without an allowed role are skipped with a warning.
   - In **one transaction**: hash and insert all users, create a default **Personal** workspace for each, and write an audit event `users.migrated_from_json` with the count only.
   - If any entry is invalid, abort the whole import and refuse to start with a clear message (no partial import).
   - Log: *"Imported N users into db/apiman.db. Verify sign-in, then delete local-data/ and rotate passwords that were stored in plaintext."*
3. **Else, if `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` are set:** create one **hashed** bootstrap `admin` with a Personal workspace and an audit event `users.bootstrap_admin`. The isolated Playwright server uses this path with a fresh temp DB. Later changes to the env vars do **not** change the stored password (document this).
4. **Else:** start, but return `503` from auth endpoints with *"No users configured…"* (same behavior as today's `AuthConfigError`).

### Session and token handling
- Keep the `apiman_session` cookie (`HttpOnly; SameSite=Strict; Path=/api`, plus `Secure` on HTTPS). The session row replaces the in-memory `Map`. **Do not store a bearer token inside the session**, as today's code does.
- **Session lifetime:** absolute, using the existing `PROXY_TOKEN_TTL_SECONDS` (default 3600 s, clamped 60 s–24 h) so behavior matches today. A sliding or idle timeout is post-v1.
- On every authenticated request, check that the session row exists, `expires_at > now`, and the user is active. Load `role` and `displayName` **from the DB**, not from a cached claim.
- Prune expired sessions at startup, at login, and every 15 minutes (`setInterval(...).unref()`).
- **Bearer tokens** (`POST /api/auth/token`) keep the same response contract, but the payload changes:
  - `sub` becomes the user **id**, and the payload adds `ver` = `users.auth_version`.
  - Verification looks up the user and rejects tokens where the user is inactive, missing, or `ver` ≠ `auth_version`. This makes disable, reset, and role change revoke outstanding tokens. Today tokens stay valid until they expire.
  - Role checks always use the DB role.
- **Basic login throttling (v1):** an in-memory limiter keyed by `username + IP`. After 5 failures within 15 minutes, return `429` for 15 minutes. Failures are written as `auth.login_failed` audit events, with no password logged.

### Browser request checks (CSRF/origin) and CORS
- Cookie-authenticated requests must send `X-Apiman-Client: local-ui` (the client already does this).
- For **mutating** methods (`POST`/`PATCH`/`DELETE`), `isLocalUiRequest` must also pass (allowed `Origin`).
- `GET` reads rely on `SameSite=Strict` plus the custom header, because browsers do not send `Origin` on same-origin `GET`s.
- Hono `cors({ allowMethods })` lists only `GET, POST, OPTIONS`. This does **not** block the normal UI, because the browser calls `/api/*` same-origin through the Vite proxy (no preflight), and Hono's CORS middleware only adds headers. Still add `PATCH` and `DELETE` for consistency, so a cross-origin preflight from an allowed origin (for example, the page calling `:3001` directly) is not rejected. Origin and session checks remain the real security control.

### Role-based access control
- **`admin`:** all `user` capabilities in their own workspace, plus exclusive access to `/api/admin/users*`. Guardrails:
  - An admin cannot disable, demote, or delete their own account.
  - The last active admin can never be disabled, demoted, or deleted.
  - Both checks run inside the same transaction as the change.
- **`user`:**
  - Can use `/api/execute`, `/api/workspaces*`, `/api/collections*`, `/api/requests*`, and `/api/history*`.
  - Every query is scoped by the session user id. Accessing another user's record by ID returns `404`, so its existence is not revealed.
  - `/api/admin/users*` returns `403`.

## Backend API surface

All endpoints follow these rules:

- Use parameterized prepared statements only (`?`). SQL is never built from user input.
- Validate input with explicit length and type checks.
- Return errors in the existing shape: `{ error: string }`. Never include stack traces or SQLite error text; map constraint violations to `409` or `400`.
- Request bodies are limited with `hono/body-limit`: 16 KB for auth and admin endpoints, 2 MB + 64 KB for saved requests.
- Send `Cache-Control: no-store` on auth and data responses.

### Auth & session (updated)
- `POST /api/auth/session`: authenticates against SQLite, creates a DB session, and sets the cookie. Returns `{ authenticated: true, displayName, user: { id, username, displayName, role } }`. The top-level `displayName` is kept for compatibility with the current client during the transition.
- `GET /api/auth/session`: returns the same shape, or `{ authenticated: false }`.
- `POST /api/auth/logout`: deletes the session row and clears the cookie.
- `POST /api/auth/token`: same request and response contract; verified against SQLite.

### Workspaces, collections & saved requests (own data only)
- `GET /api/workspaces`: lists the user's workspaces and lazily creates **Personal** if it is missing (v1).
- `GET /api/workspaces/:id/tree`: returns collections plus saved-request **summaries** (`id, name, method, url, collectionId, sortOrder`) in one round-trip, for the sidebar (v1).
- `GET /api/requests/:id`: returns the full saved request (v1).
- `POST /api/workspaces/:id/collections` (`{ name }`), `PATCH /api/collections/:id` (`{ name?, sortOrder? }`), `DELETE /api/collections/:id` (v1). Deleting a collection moves its requests to uncategorized via `ON DELETE SET NULL`, so no data is lost.
- `POST /api/workspaces/:id/requests` (`{ name, collectionId?, method, url, headers, body, allowPrivateNetwork }`), `PATCH /api/requests/:id` (update or move), `DELETE /api/requests/:id` (v1).
- Stretch: `POST /api/workspaces`, `PATCH /api/workspaces/:id`, and `DELETE /api/workspaces/:id`. Only non-default workspaces can be deleted; deletion cascades.

### Request history (own data only)
- `GET /api/history?limit=100`: returns summaries only (`id, method, url, responseStatus, responseTimeMs, createdAt`) so a large response body never slows page load.
- `GET /api/history/:id`: returns the full request and response for restore.
- `DELETE /api/history/:id` deletes one entry; `DELETE /api/history` clears all of the user's entries.
- **Auto-recording (decision):**
  - `/api/execute` records an entry **only for cookie-session (UI) requests** that got an upstream response, including 4xx/5xx upstream statuses.
  - Requests that return a proxy validation, SSRF-block, timeout, or upstream-connection error (`ProxyValidationError` / `ProxyUpstreamError`) are **not** recorded in v1.
  - Bearer-token automation is not recorded, which keeps API clients and the smoke tests free of side effects.
  - If the history write fails, the failure is logged and **does not** fail the proxied response. The response includes `historyId` when recorded, so the client can select it.
  - **Header snapshot (decision):** add an optional `requestHeaders: { key, value, enabled }[]` to `ExecuteRequest`, used only for history so disabled rows are restored too. The proxy keeps using the enabled `headers` map. If `requestHeaders` is absent, the server derives enabled rows from `headers`.

### Admin user management (`role === 'admin'` only)
- `GET /api/admin/users`: returns `id, username, displayName, role, isActive, createdAt, updatedAt`. **Never** returns `password_hash`.
- `POST /api/admin/users` (`{ username, displayName, password, role }`): creates the user and their Personal workspace in one transaction. A duplicate username returns `409`.
- `PATCH /api/admin/users/:id` (`{ displayName?, role?, isActive? }`): disabling or changing role increments `auth_version` and deletes the user's sessions.
- `POST /api/admin/users/:id/password` (`{ password }`): increments `auth_version` and revokes all of the user's sessions.
- `DELETE /api/admin/users/:id`: cascades to sessions, workspaces, collections, saved requests, and history.

## Frontend integration outline

1. **Auth state:** Read `user.role` and `user.displayName` from the session endpoints. On any `401` from data endpoints, return to the sign-in screen.
2. **History panel:**
   - Load summaries on sign-in. On select, fetch `GET /api/history/:id`.
   - Restore `method`, `url`, `headers` (regenerating UI row ids), `body` (dispatched through the existing CodeMirror view path so it applies immediately), `allowPrivateNetwork`, and the prior response. Re-derive Params from `url`.
   - Support delete-one and clear-all, with a confirmation step.
   - Copy: "History is saved on this computer (last 100 requests)", replacing the session-only wording. Show the truncated-body notice when it applies.
3. **Saved requests (v1):**
   - Add a **Saved** tab next to **History** in the existing rail/drawer, showing a collection tree for the Personal workspace.
   - Add a **Save** action in the request bar (Ctrl/⌘+S): it creates a new request, or updates the one currently loaded. Track a `loadedSavedRequestId` and show an unsaved-changes dot.
   - Keep the viewport-height layout and zero page scroll at all checked breakpoints.
4. **Admin users UI:** Show a **Users** item in the account menu only when `user.role === 'admin'`. Open a modal to list, add, enable/disable, reset the password of, and delete users, with confirmation for destructive actions. The server still enforces every rule; hiding the UI is not a security control.
5. **Workspace switcher:** stretch; hidden until multiple workspaces are implemented.

## Test isolation plan (required before any DB code merges)

- Extend the `webServer.env` in `playwright.config.ts` with:
  - `APIMAN_DB_PATH=tmp/playwright/apiman-test.db`
  - `APIMAN_USERS_IMPORT=off`
  
  The existing `PROXY_AUTH_USER` / `PROXY_AUTH_PASSWORD` then seed the bootstrap admin into the fresh DB.
- Add Playwright `globalSetup` and `globalTeardown` that delete `tmp/playwright/apiman-test.db*` before and after the run, following the `tmp/` cleanup rule.
- When `PLAYWRIGHT_BASE_URL` targets an external server, skip the DB-mutating specs unless `PLAYWRIGHT_ALLOW_DB_MUTATION=1` is set, so a developer's real DB is never polluted.
- To test that sessions survive a restart, use a dedicated spec that spawns its own server process on port `3096` against a temp DB, signs in, restarts the process, checks the session, and then stops the process in `finally`.

## Phased implementation checklist

### Phase 0: Scope record and independent MVP gap (no DB code)
- [x] `AGENTS.md` updated: SQLite is the approved v1 data store (2026-12-21).
- [x] Record the durable-persistence v1 decision in both MVP plans and `PROGRESS.md` (done in the 2026-12-21 plan alignment).
- [x] Add successful API forwarding tests for `PATCH`, `HEAD`, and `OPTIONS`; the isolated suite passes.

### Phase 1: SQLite core and migrations (`db/config/`, `server/`)
- [x] **Go/no-go:** `better-sqlite3` and its types installed on Node 24.4.1/Windows; the driver loaded in API tests. Root/server/client audits report 0 vulnerabilities.
- [x] Add `db/backups/` to `.gitignore`; existing database ignore rules cover runtime files.
- [x] Add the staged-file safety script and opt-in Git pre-commit hook for databases, backups, env files, local users, and generated artifacts.
- [x] Create the initial schema migration and migration conventions README.
- [x] Add repo-root path resolution and `APIMAN_DB_PATH` support.
- [x] Add SQLite pragmas, POSIX permissions, transactional writes, and clean shutdown.
- [x] Add ordered, checksummed migrations, downgrade refusal, and awaited online backups.
- [x] Add isolated Playwright DB setup/teardown and external-server mutation guard.
- [x] Verify API suite; isolated DB and lock files are removed and test ports are released.

### Phase 2: Users, scrypt auth, sessions and RBAC (`server/`)
- [x] Add async scrypt hash/verify and a dummy hash for unknown usernames.
- [x] Implement DB-first bootstrap, one-time import, hashed env admin, and unconfigured-auth `503`.
- [x] Replace in-memory sessions with hashed SQLite IDs and pruning; remove JSON login after import.
- [x] Add user-id `sub` and `ver` token claims verified against SQLite.
- [x] Enforce user/admin, client header, and origin checks; CORS allows `PATCH`/`DELETE`.
- [x] Add login throttling and non-secret audit events.
- [x] Implement admin user CRUD, password resets, and self/last-admin transaction guardrails.
- [x] API tests cover import fixture, restart-safe sessions, RBAC/ownership, admin operations, revocation, and `429`; 19 passed with one optional skip.

### Phase 3: Saved requests and history API (`server/`)
- [x] Implement workspace, collection, saved-request, and history endpoints with validation, ownership, and same-workspace checks.
- [x] Implement UI-session execute history recording, retention, response truncation, and `historyId`.
- [x] API tests cover saved-request CRUD/move, ownership `404`, collection deletion, full history restore, delete/clear, cap, truncation, and bearer non-recording.

### Phase 4: Client integration (`client/`)
- [x] Switch to the session response shape and use `user.role` to gate Users UI.
- [x] Replace session-only history with server summaries, full restore, delete/clear, and request-header snapshots.
- [x] Add Saved tab, collection CRUD/moves, Save/Update shortcut, and unsaved indicator.
- [x] Add admin-only Users modal for create, role, status, reset, and delete operations.
- [ ] Verify at seven browser viewports and run the manual UI smoke pass. No Chromium/Chrome/Edge browser is installed in this environment.

### Phase 5: Docs, migration cut-over, security gate and release verification
- [x] Update README and `.env.example` with DB path, backup/restore, sensitivity, bootstrap/import, history, and limits.
- [x] Developer confirmed `local-data/` has been removed. The application remains operable with SQLite users; the legacy importer is optional and runs only when a file is available on an empty database.
- [x] Security review: runtime DB/backups ignored, staged-file hook available, SQL parameterized, scrypt/timing-safe checks, server-side ownership/RBAC, no password hash responses or unsafe XSS sinks; all three npm audits report 0 vulnerabilities.
- [x] Run `npm run test:api`; do not run typecheck/build routinely per workspace rules.
- [ ] Complete browser viewport and manual UI checks (real-device keyboard/safe areas, enlarged text, screen reader, measured contrast) and record them.
- [x] Update both MVP plans and the progress handoff with verified results. Task-started servers are stopped.

## Definition of done for the v1 persistence milestone

- [ ] Users, sessions, history, and saved requests survive a server restart. SQLite is authoritative after any optional import; `local-data/` has been removed from the developer workspace.
- [ ] Selecting a history entry restores a runnable request (method, URL, headers, body, private-network setting) and its prior response.
- [ ] Saved requests and collections in the Personal workspace support create, update, move, and delete, and restore exactly.
- [ ] Admin-only user management works, the guardrails hold, and disabling or resetting a user revokes their sessions and tokens.
- [ ] No user can read or modify another user's data, and API tests prove it.
- [x] `npm run test:api` passes (19 passed, one optional skip), including PATCH/HEAD/OPTIONS and persistence/RBAC tests. The test DB is isolated and cleaned up.
- [ ] The security gate and dependency audits are recorded, and the manual UI and accessibility checks are recorded. Audits/security scan passed; manual checks remain.
- [x] README, `.env.example`, visible UI copy, both MVP plans, and `PROGRESS.md` describe the same implemented behavior.

## How this resolves open MVP checklist items

| Open item in MVP plans | Resolved by |
|---|---|
| Unconfirmed v1 persistence scope | v1 scope decision recorded above and in both MVP plans (Phase 0) |
| History persistence (session-only vs. durable) | `request_history` keeps up to 100 entries per user across reloads and restarts |
| Incomplete history restore (missing headers, body, options) | Full request snapshot plus `GET /api/history/:id`; Params re-derived from the URL |
| Saved requests and collections absent | `collections` and `saved_requests` in the default Personal workspace (multiple workspaces are stretch) |
| Plaintext `users.json` and in-memory sessions | One-time hashed import, DB sessions with hashed IDs, `auth_version` token revocation |
| Authentication contract unconfirmed | Multi-user, local, admin/user RBAC, documented bootstrap |
| Missing `PATCH`, `HEAD`, `OPTIONS` forwarding tests | Moved to Phase 0 (independent of SQLite) |
| Manual device and accessibility checks | Phase 5; still required before v1 can be called release-ready |
