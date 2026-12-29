# APIman

APIman is a local API request workbench with a React/Vite frontend and an authenticated Hono/Node.js proxy. User-configured target requests go through the local backend; the browser does not call those targets directly.

> **Status:** v9 MVP complete (SQLite schema v16, **Feature Access dropdown UX**, **isolated SOAP workspace + Snapshots + Workbench parity**, **expandable Monitor timeline**, **`Docs`**, **Compare auto-wrap**, and **`React.lazy` code-splitting**). See [v9-mvp-plan.md](plans/v9-mvp-plan.md), [test/README.md](test/README.md), and [PROGRESS.md](plans/PROGRESS.md).

## Features

- Build **GET**, **POST**, **PUT**, **PATCH**, **DELETE**, **HEAD**, and **OPTIONS** requests.
- Edit URLs, synchronized query parameters, headers, structured encrypted **Auth** (`Bearer`, `Basic`, `API Key`), and request bodies (with JSON formatting, **Find & Replace**, and **Wrap** toggle).
- Import and export **cURL** commands (with redacted export).
- Manage per-user **Environments & Variables** (`{{var}}` highlighting and server-side substitution, encrypted `is_secret` values via `APIMAN_DATA_KEY`, and **duplicate environment** with secrets cleared).
- Send through the local authenticated proxy (with in-flight **Cancel** support) and inspect status, timing, size, headers, and body (with read-only **Find**, **Wrap**, **Raw / Pretty**, **Download**, **Copy**, and **Compare**).
- Keep up to 100 requests per user in persistent history. Restoring an entry loads its request settings and prior response; entries support delete-one, clear-all, and **JSON/TXT export** with explicit secret warnings and optional sensitive-header redaction.
- Save requests in collections in each account's Personal workspace, with search filtering, **drag-and-drop and up/down arrow reordering** (`sort_order`), **duplication**, **redacted JSON export/import**, smart Save/Update dirty-state disabling, unsaved-changes confirmation guard, and accessible in-app confirmation/prompt modals.
- Compare payloads in the dedicated **JSON/TXT Compare view** (two side-by-side CodeMirror editors, optional JSON key sorting, **auto-wrap ON by default**, visible diff highlighting, Paste/Copy/Clear/Find & Replace/Compare controls, and a Response **Compare** shortcut).
- Decode JWTs locally in the **Web Token** view (`Decoded only — signature NOT verified`, `exp`/`iat`/`nbf` timing status, and read-only **Find** in decoded payload).
- Create live local mocks in the **API Mock** view (up to `APIMAN_MOCKS_MAX_PER_USER`, default `5`, served without restart at `/api/mock/<username>/<method>/<name>` while the owner has an active DB session; returns a uniform `404` when unavailable to prevent username/session enumeration, rate-limited via `APIMAN_MOCK_RATE_LIMIT_MAX` / `APIMAN_MOCK_RATE_LIMIT_WINDOW_MS`, strict client/server validation, dirty-state **Update Mock** disabling, Import/Copy cURL, `hit_count`/`last_called_at`, simulated `delay_ms` `0–5000`, unconditional CSP sandbox headers, and **Test in Workbench**).
- Batch-execute saved collections in the **Runner** view (collection/request checkboxes, in-memory queue with **up/down sort arrows** & **Duplicate**, missing `{{var}}` blocking, **Iterations** `APIMAN_RUNNER_MAX_ITERATIONS` default `10`, post-response **Base delay** `APIMAN_RUNNER_MAX_DELAY_MS`, total execution cap `APIMAN_RUNNER_MAX_TOTAL_EXECUTIONS`, `APIMAN_RUNNER_MAX_REQUESTS` limit default `10`, sequential execution with **Stop on first error** default, total elapsed time display, collapsed one-line summaries expandable to details, `Iter #` pills, **Reset**, no history recording, and redacted JSON export).
- Run bounded parallel performance tests in the **Load Test** view (reuses Runner queue selector, configurable virtual users `APIMAN_LOADTEST_MAX_VUS`, duration `APIMAN_LOADTEST_MAX_DURATION_SEC`, think delay `APIMAN_LOADTEST_MIN_DELAY_MS`, max targets `APIMAN_LOADTEST_MAX_REQUESTS`, live **NDJSON** telemetry streaming, empty baseline & live-animated inline **SVG** timeline graph, **strictly blocks `/api/mock/*` targets**, single-flight `409` guard, no history recording, and JSON summary export with resolved target URLs).
- Communicate with administrators via **Support Tickets** in the account menu (available to **all authenticated users** regardless of `workbench` access; text-only `title` + `4,000`-char `message`, open cap `APIMAN_TICKETS_MAX_OPEN_PER_USER=5`, transactional **10-message auto-close** as `closed_unsolved`, admin status updates with status message & **soft delete** hidden from users / read-only `Deleted` for admins, and unread notification badges over the profile menu).
- Configure **Declarative Request Assertions** (zero-`eval` rules for `status`, `timeMs`, `header`, `bodyContains`, and prototype-pollution-safe `jsonPath`; up to 20 rules/request, dirty-state Save guard; evaluated server-side in **Workbench** with collapsible `X/Y assert` dropdown, **Runner**, **Load Test**, and **Monitors**).
- Capture **Response Snapshots** on saved requests (redacted sensitive headers, cap 10/request) and open **Diff vs Baseline** in **Compare** with one click.
- Schedule **Local Health Monitors** (session-gated watchlist active only while logged in, `/api/mock/*` blocked, `APIMAN_MONITORS_MAX_PER_USER=5`, `APIMAN_MONITORS_MIN_INTERVAL_SEC=60`, create/edit with dirty guard, 10s visible-tab polling, compact 25-check sparkline + **expandable scrollable 100-check timeline modal** with red failure bands and `Failures only` highlight toggle).
- Build **`SOAP / XML`** requests in an isolated workspace (`GET`/`POST`, `@codemirror/lang-xml`, **default Wrap ON**, Format XML, `SOAPAction` helper, dedicated **History / Saved** sidebar persisting `wsdlUrl`, **Snapshots** with redacted headers & **Diff vs Baseline**, Workbench response toolbar parity, and XXE-safe WSDL checker/importer).
- Write personal **`Docs`** (last tab in top navigation, `APIMAN_DOCS_MAX_PER_USER=100`, safe Markdown w/ checklists & callouts, **per-block alignment & letter size**, 7 accessible color swatches, `Write`/`Split`/`Preview`, tags, pinning, duplicate, delete, `.txt`/`.md`/body-only print-PDF/Copy exports — **no import/upload**, and Feature Access-gated links to REST/SOAP saved requests).
- Resize the desktop **History / Saved** sidebar in-session (`220px–520px`, default `280px`, drag handle + `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard support, no persistence).
- Change your own password from the account menu (verifies current password, bumps `auth_version`, and revokes all other sessions and bearer tokens).
- Admin tools: manage users (add, **Filter** by name/username/role, disable, update roles, reset passwords with confirmation banner, delete — with self-modification/last-admin guardrails), configure extensible **Feature Access** (`Workbench`, `Runner`, `Load Test`, `API Mock`, `Compare`, `Web Token` — enforced server-side with immediate session revocation on downgrade; **convention:** new features default to enabled for all users unless explicitly opted out), and inspect the read-only, paginated **Audit log** with action filtering.
- Hardened authentication with `scrypt` passwords, persistent hashed DB sessions, and **persistent SQLite login throttling** (`login_attempts`, `Retry-After` headers, optional `APIMAN_TRUST_PROXY`, and UI sign-in lock on `429` until the username changes).
- Gate private-network access with an opt-in switch; cloud metadata targets remain blocked.

## Requirements and setup

- Node.js 22 or newer
- npm

Install dependencies from the repository root:

```bash
npm install
npm --prefix server install
npm --prefix client install
```

Create `.env` from `.env.example` and set a strong `PROXY_TOKEN_SECRET` (at least 16 characters) and `APIMAN_DATA_KEY` (32-byte key in hex/base64/base64url for field-level AES-256-GCM encryption of saved auth credentials and secret environment variables). On first startup, APIman initializes `db/apiman.db` and chooses accounts in this order:

1. Existing installations may optionally import `local-data/users.json` once when the database has no users. This legacy migration file is not required: for a fresh install, set `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` to create the first hashed admin account. After importing a legacy file, verify sign-in for every account, reset passwords that were stored in plaintext, then delete the file manually. APIman does not remove it itself.
2. If there is no user file, `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` create a hashed bootstrap administrator. Those variables are used only while the database has no users; changing them later does not change saved accounts.
3. Without either source, the server starts and auth endpoints return `503` until an administrator is configured.

The optional `APIMAN_USERS_FILE` path is used only for the one-time import and resolves from the repository root. Set `APIMAN_USERS_IMPORT=off` to disable import. `PROXY_TOKEN_TTL_SECONDS` defaults to 3600 seconds (one hour); persistent sessions use the same absolute lifetime.

Start the client and server:

```bash
npm run dev
```

- Client: `http://localhost:5173`
- API: `http://localhost:3001` (`GET /api/health`)

## Local database and backups

The default database is `db/apiman.db`; `APIMAN_DB_PATH` can select another path (relative paths resolve from the repository root). Numbered, immutable checksummed migrations live under `db/config/migrations/`:

- `001_initial.sql` — initial users, sessions, workspaces, collections, saved requests, history, and audit events.
- `002_datetime_timestamps.sql` — UTC ISO-8601 `TEXT` timestamps for `created_at`/`updated_at`.
- `003_login_throttle.sql` — persistent `login_attempts` table for rate limiting.
- `004_encrypted_auth.sql` — `auth_encrypted` column on `saved_requests` and `request_history`.
- `005_environments.sql` — per-user `environments` and `environment_variables` tables with encrypted `is_secret` values.
- `006_user_feature_access.sql` — extensible `user_feature_access` table for admin-managed per-user feature gating (backfills `workbench`, `compare`, and `webtoken` for existing users).
- `007_backfill_runner_feature.sql` — backfills the `'runner'` feature key for all existing users.
- `008_api_mocks.sql` — creates `mock_endpoints` (unique `(owner_user_id, method, name COLLATE NOCASE)`) and backfills the `'mocks'` feature key for all existing users.
- `009_loadtest_feature.sql` — backfills the `'loadtest'` feature key for all existing users.
- `010_support_tickets.sql` — creates `support_tickets` (with soft-delete `'deleted'` status), `ticket_messages`, and `ticket_reads` tables.
- `011_request_assertions.sql` — creates `request_assertions` table (declarative zero-`eval` rules per saved request).
- `012_response_snapshots.sql` — creates `response_snapshots` table (baseline snapshots with redacted headers).
- `013_monitors.sql` — creates `monitors` and `monitor_runs` tables and backfills the `'monitors'` feature key.
- `014_soap_feature.sql` — backfills the `'soap'` feature key for all existing users.
- `015_soap_workspace.sql` — creates isolated `soap_saved_requests` (with `wsdl_url`), `soap_history`, and `soap_snapshots` tables.
- `016_docs_feature.sql` — creates `docs` (with allowlisted `font_size`, `text_align`, `text_color`), `doc_request_links`, and backfills the `'docs'` feature key.

Before an upgrade migration, APIman creates a backup in `db/backups/` and keeps the latest five.

The database and its backups may contain API keys, authorization headers, request bodies, and response data in plaintext. Do not share, sync, or commit them. Treat backups as sensitive. To make a manual copy, stop APIman cleanly first so SQLite can checkpoint its write-ahead log; restore by stopping APIman and replacing the database file with the backup.

## Workbench behavior

- **URL and Params:** the URL query string is the source of truth for enabled parameter rows. Editing a row updates the URL, and requests are sent without duplicate query parameters.
- **Headers and body:** enabled header rows are sent through the proxy. The JSON body editor supports formatting (`Shift+Alt+F`). A request body is sent for methods other than GET and HEAD.
- **Shortcuts:** Enter in the URL field sends; `Ctrl+Enter` (or `⌘+Enter` on macOS) sends from the workbench; `Ctrl+S` / `⌘+S` saves or updates when there are unsaved changes; `Escape` closes the topmost modal or drawer.
- **History:** summaries load at sign-in. Full requests and responses are stored on this computer, up to 100 entries per user by default. Stored response bodies are capped at 1 MiB by default; the original response size is retained and the UI shows when a history body was truncated. Export history in JSON or TXT with optional sensitive-header redaction (on by default).
- **Saved requests:** requests are stored in the account's Personal workspace. Create collections, move requests between collections, and reorder both via drag-and-drop or up/down arrows.
- **Compare view:** switch between **Workbench** and **Compare** in the header without losing active request/response state. Click **Compare** in the Response panel to load the current response body as the reference.
- **Private network:** access is blocked by default. Enable the request-toolbar switch only when intentionally calling a local or private API.
- **Responsive layout:** wider screens show request and response panes side by side. Narrow screens use a Request/Response switch and a sidebar drawer.

## Proxy limits and safety

- Only HTTP and HTTPS target URLs are accepted.
- Private-network targets require explicit opt-in; cloud metadata targets remain blocked.
- Request bodies are limited to 2 MiB and response bodies to 5 MiB.
- Upstream requests time out after 30 seconds.
- History export payloads are limited to 10 MiB (`APIMAN_HISTORY_EXPORT_MAX_BYTES`).
- Login throttling enforces `user-ip` (default 5 attempts), `user` (≥ 15), and `ip` (≥ 20) caps over a 15-minute window (`APIMAN_LOGIN_MAX_ATTEMPTS`, `APIMAN_LOGIN_WINDOW_MS`). `X-Forwarded-For` is ignored unless `APIMAN_TRUST_PROXY=true`.
- The proxy binds to loopback by default and restricts browser CORS to the local frontend origins (`APIMAN_ALLOWED_ORIGINS` optionally extends allowed origins).

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start client and server |
| `npm run dev:server` | Start only the server |
| `npm run dev:client` | Start only the client |
| `npm run typecheck` | Type-check server and client |
| `npm run build` | Build server and client |
| `npm run test:unit` | Run Node 24 built-in `node:test` pure-utility unit tests (`test/unit/`) |
| `npm run test:api` | Run the isolated Playwright API suite (required for server changes) |
| `npm run test:ui` | Run the isolated Playwright Chromium UI suite |
| `npm run test:all` | Run both API and UI Playwright suites |
| `npm run security:precommit` | Run the staged-file safety check |

Backend API specs live under `test/backend/` (`auth`, `auth-config`, `crypto`, `environments`, `feature-access`, `proxy`, `history`, `history-export`, `mocks`, `rbac`, `audit-log-viewer`, `runner`, `saved-reorder`, `login-throttling`, `security`, `session-restart`, and `v4-portability`) with shared helpers in `test/backend/support.ts`. Run in parallel with `npm run test:api -- --workers=3` (dedicated-port specs use ephemeral port `0`). UI specs live under `test/ui/` (`account`, `admin`, `compare`, `history`, `login`, `mocks`, `runner`, `saved`, `webtoken`, and `workbench`) using Page Objects (`test/ui/pages/`), Playwright fixtures (`test/ui/fixtures.ts`), and optional `.env`-driven `PLAYWRIGHT_UI_*` config (`test/ui/config.ts`). Run UI tests in parallel with `npm run test:ui -- --workers=3` (each worker uses an isolated admin account `uiadmin-w<N>`). See [test/README.md](test/README.md) for the suite index. Both suites use isolated temporary SQLite databases and clean them up automatically after each run.

To target another loopback server with the API suite, set `PLAYWRIGHT_BASE_URL` in the environment launching Playwright. DB-mutating specs are skipped unless `PLAYWRIGHT_ALLOW_DB_MUTATION=1` is also set.

To enable the staged-file safety hook in this checkout, run `git config core.hooksPath .githooks`. It blocks staged database, backup, environment, local user credential, temporary, and generated files.

## Project plans and progress

- [Progress and resume index](plans/PROGRESS.md)
- [v8 MVP plan](plans/v8-mvp-plan.md)
- [v7 MVP plan](plans/v7-mvp-plan.md)
- [v6 MVP plan](plans/v6-mvp-plan.md)
- [v5 MVP plan](plans/v5-mvp-plan.md)
- [v4 MVP plan](plans/v4-mvp-plan.md)
- [v3 MVP plan](plans/v3-mvp-plan.md)
- [v2 MVP plan](plans/v2-mvp-plan.md)
- [v5 UI POM plan](test/plans/v5-ui-pom-plan.md)
- [Test suite review](test/plans/test-suite-review.md)
- [Test suite index](test/README.md)
- [UI login test plan](test/plans/ui-login.plan.md)

Contributors and coding agents should read [AGENTS.md](AGENTS.md) and `plans/PROGRESS.md` before project work.
