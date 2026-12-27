# APIman — Architecture Map

**Last updated:** 2026-12-27 (SQLite schema v10, branch `v7-mvp`)
**Maintained by:** [`.agents/skills/architecture-map/SKILL.md`](.agents/skills/architecture-map/SKILL.md)

Read this file first (alongside [`plans/PROGRESS.md`](plans/PROGRESS.md)) to locate the exact modules you need without scanning the entire repository. Only **tracked** files are listed — git-ignored runtime, secret, build, and temp files are excluded.

## Overview

- **Frontend (`client/`):** React 19 + TypeScript + Vite + Tailwind CSS v4 + CodeMirror 6 (`:5173`, proxies `/api/*` to `:3001`).
- **Backend (`server/`):** Node.js + TypeScript (`NodeNext`) + Hono (`:3001`) — proxy-first execution with SSRF protection, DNS pinning, `scrypt` passwords, persistent hashed DB sessions, AES-256-GCM field encryption, and server-side Feature Access enforcement.
- **Database (`db/`):** SQLite (`better-sqlite3`). Only `db/config/` (migrations + README) is tracked; runtime `.db*` and `db/backups/` are ignored.
- **Tests (`test/`):** Isolated Playwright API (`test/backend/`, 38 specs) and UI POM (`test/ui/`, 42 specs) suites supporting `--workers=3`.

## Root & Config Files

| Path | Responsibility |
|---|---|
| `package.json` / `package-lock.json` | Root orchestration scripts (`dev`, `build`, `typecheck`, `test:api`, `test:ui`, `test:all`, `security:precommit`). |
| `tsconfig.json` | Root TypeScript reference config. |
| `playwright.config.ts` | Playwright config for isolated `api` (`:3097`) and `ui` (`:5173` / `:3098`) projects using `test/ui/config.ts`. |
| `.env.example` | Documented template for server, encryption, runner limit, API Mock limits/rate-limit, and `PLAYWRIGHT_UI_*` env vars. |
| `.editorconfig` / `.gitignore` | Formatting and ignore rules. |
| `.githooks/pre-commit` | Staged-file safety hook calling `scripts/check-staged-sensitive-files.mjs`. |
| `.gemini/settings.json` | Gemini CLI workspace settings. |
| `scripts/check-staged-sensitive-files.mjs` | Blocks committing `.env`, DBs, backups, temp files, and secrets. |
| `AGENTS.md` / `CLAUDE.md` / `README.md` | Project rules, agent entry docs, and setup/usage guide. |
| `tmp/.gitkeep` | Placeholder for ignored scratch/test temp directory. |

## Backend (`server/`)

Config: `server/package.json`, `server/package-lock.json`, `server/tsconfig.json`.

### Core Modules (`server/src/`)
| File | Responsibility |
|---|---|
| `index.ts` | Hono app bootstrap, CORS, `/api/health`, live `/api/mock/:username/:method/:name`, `/api/auth/token`, `/api/auth/session`, `/api/auth/logout`, `/api/execute`, history capture, session pruning. |
| `data-api.ts` | Mounts authenticated `/api/*` data API with CSRF/Origin checks, `/api/account/password`, `requireFeature('workbench')`, and route registration. |
| `auth.ts` | User lookup, credential verification, bearer token sign/verify, workspace creation, `writeAudit`, bootstrap/legacy `users.json` import. |
| `auth-config.ts` | Structured Auth (`none`, `bearer`, `basic`, `api-key`) validation/encryption/redaction, `loadEnvironmentMap`, `extractTemplateVariables`, `findMissingVariables`, `applyEnvironmentToPayload`. |
| `crypto.ts` | Field-level AES-256-GCM encryption/decryption (`APIMAN_DATA_KEY`, `v1:<iv>:<tag>:<ciphertext>`). |
| `db.ts` | `better-sqlite3` connection wrapper (WAL mode, parameterized prepared statements). |
| `env.ts` / `paths.ts` | Repo-root path resolution and `.env` loader (`loadLocalEnv`). |
| `features.ts` | Single source of truth for `FEATURE_KEYS` (`workbench`, `compare`, `webtoken`, `runner`, `mocks`, `loadtest`), `FEATURE_CATALOG`, `getUserFeatures`, `userHasFeature`, `replaceUserFeatures`, `requireFeature`. |
| `migrations.ts` | Checksummed migration runner with automatic pre-upgrade backups to `db/backups/`. |
| `passwords.ts` | `scrypt` password hashing & constant-time verification. |
| `proxy.ts` | Safe outbound HTTP execution with DNS pinning, redirect header stripping, timeouts, byte caps, and `AbortSignal` propagation. |
| `rate-limit.ts` | Persistent SQLite login throttling (`login_attempts`) and password-change throttling. |
| `security.ts` | SSRF/private-network/metadata checks, CRLF header sanitization, `isSensitiveHeader`, auth header application. |
| `session.ts` | Cookie/session parsing, SHA-256 session ID hashing, `ALLOWED_UI_ORIGINS`, `resolveActiveSession`. |
| `types.ts` | Shared server request/response/auth/method types. |

### Route Modules (`server/src/routes/`)
| File | Endpoints / Responsibility |
|---|---|
| `admin.ts` | `/api/admin/audit`, `/api/admin/features`, `/api/admin/users` CRUD, password reset, `PUT /api/admin/users/:id/features` (self/admin `409` guards, session revocation). |
| `tickets.ts` | `/api/tickets` (text-only user ↔ admin support tickets, `unread-count`, transactional 10-msg auto-close `closed_unsolved`, admin status/soft-delete `deleted`; independent of `workbench`). |
| `saved.ts` | `/api/workspaces`, tree, collections CRUD & reorder, saved requests CRUD, reorder, `POST /api/requests/:id/duplicate`, `GET /api/workspaces/:id/export`, `POST /api/workspaces/:id/import`. |
| `history.ts` | `/api/history` list/detail/delete/clear and redacted `GET /api/history/export` (`json` / `txt`). |
| `environments.ts` | `/api/environments` CRUD, variable replace (preserving encrypted secrets by `id`), `POST /api/environments/:id/duplicate`. |
| `runner.ts` | `GET /api/runner/config`, `GET /api/runner/catalog`, `POST /api/runner/execute` (iterations, post-response delay, total cap; guarded by `requireFeature('runner')`). |
| `loadtest.ts` | `GET /api/loadtest/catalog`, `POST /api/loadtest/execute` (NDJSON live stream, single-flight `409`, `/api/mock/*` block `400`, body discard, reservoir sampling; guarded by `requireFeature('loadtest')`). |
| `mocks.ts` | `handlePublicMockRequest` (session-gated, rate-limited live responder with CSP sandbox) and `GET/POST /api/mocks`, `PATCH/DELETE /api/mocks/:id` (guarded by `requireFeature('mocks')`). |
| `shared.ts` | Shared validators (`isPlainObject`, `isValidName`, `jsonHeaders`), `apiError`, `historyLimit()`, `runnerMax*()`, `loadtest*()`, `ticketsMaxOpenPerUser()`, `mocksLimitPerUser()`, `mockRateLimit*()`. |

## Frontend (`client/`)

Config & assets: `client/package.json`, `client/package-lock.json`, `client/tsconfig.json`, `client/vite.config.ts`, `client/vite.ui.config.ts`, `client/index.html`, `client/public/APIman.{ico,png}`, `client/src/main.tsx`, `client/src/vite-env.d.ts`, `client/src/index.css` (design tokens, dark CodeMirror + `.cm-readonly` search styling).

### Entry, Types & Hooks
| Path | Responsibility |
|---|---|
| `client/src/App.tsx` | Top-level state/layout orchestrator: auth/session gate, allowed view routing, resizable History/Saved sidebar (`220px–520px`), modals, keyboard shortcuts. |
| `client/src/types.ts` | Shared client types (`HttpMethod`, `PageView`, `FeatureKey`, `FeatureDescriptor`, `ProxyAuthConfig`, `Environment*`, `HistoryItem`, `Saved*`, `AdminUser`). |
| `client/src/hooks/useEnvironments.ts` | Load environments and switch active environment. |
| `client/src/hooks/useHistory.ts` | Load, filter, prepend, and clear request history state. |
| `client/src/hooks/useSavedRequests.ts` | Load workspace tree, move, duplicate, and reorder collections/requests. |
| `client/src/hooks/useRequestRunner.ts` | Execute/cancel proxy requests, copy cURL, copy/download response. |
| `client/src/hooks/useMediaQuery.ts` | Responsive viewport breakpoint hook. |

### Components (`client/src/components/`)
| File | Responsibility |
|---|---|
| `AppHeader.tsx` | Top bar, sidebar toggle, Feature Access-filtered nav tabs (`Workbench`, `Runner`, `API Mock`, `Compare`, `Web Token`), account menu. |
| `LoginScreen.tsx` | Unauthenticated sign-in form with `429` lock handling. |
| `RequestToolbar.tsx` | Environment selector, cURL import/copy, New/Save/Update, private-network switch. |
| `RequestEditorPane.tsx` | Params, Auth, Headers, and Body tabs (JSON formatting, Find/Replace, Wrap). |
| `ResponsePane.tsx` | Status/time/size/headers/body viewer (Find, Wrap, Raw/Pretty, Compare, Download, Copy). |
| `Sidebar.tsx` | `RailTabs`, `HistoryPanel`, `SavedPanel` (filter, drag/arrow reorder, duplicate, transfer button). |
| `AuthEditor.tsx` | Structured Auth editor (`none`, `bearer`, `basic`, `api-key`, decrypt error state). |
| `TemplateInput.tsx` | Single-line URL input with `{{var}}` highlight backdrop. |
| `MocksView.tsx` | Local API Mock orchestrator; sub-modules in `components/mocks/` (`mockValidation.ts`, `MockListPane.tsx`, `MockEditorPane.tsx`). |
| `RunnerView.tsx` | Batch collection runner (iterations, post-response delay, total execution cap, missing-var blocking, Stop on first error, Reset, collapsible results with `Iter #` pills, redacted JSON export); queue selector extracted to `components/runner/RequestQueueSelector.tsx`. |
| `LoadTestView.tsx` | Parallel virtual-user load test tool (reuses `RequestQueueSelector`, NDJSON streaming, `/api/mock/*` blocking, KPI cards, live-animated SVG chart in `components/loadtest/TimelineChart.tsx`). |
| `CompareView.tsx` | Side-by-side JSON/TXT diff tool with Find/Replace and key sorting. |
| `WebTokenView.tsx` | Local JWT decoder with unverified warning, timing badge, and Find in payload. |
| `Modal.tsx` / `ui.tsx` | Accessible `ModalFrame`, `ConfirmModal`, `PromptModal`, `IconButton`, `TabList`, `KeyValueEditor`, `PrivateNetworkControl`. |
| `UsersDialog.tsx` | Admin user management (Filter, Add, Disable, Role, Reset password with confirmation, Delete, self-guards). |
| `FeatureAccessDialog.tsx` | Admin per-user Feature Access matrix (Filter, dynamic catalog checkboxes, locked admin/self rows). |
| `AuditLogDialog.tsx` | Read-only paginated audit log viewer with action filter. |
| `TicketsDialog.tsx` | Support tickets dialog (text-only create/reply, 10-msg limit, admin status & soft-delete controls, unread clearing). |
| `ChangePasswordDialog.tsx` | Self-service password change dialog. |
| `EnvironmentsDialog.tsx` | Environment & variable CRUD, secret masking, and duplicate (secrets cleared). |
| `ExportHistoryModal.tsx` | History export (JSON/TXT, redaction warning, HTTP status error reporting). |
| `CollectionsTransferModal.tsx` | Saved collections JSON export (redacted default) & import. |
| `ImportCurlModal.tsx` | cURL command import modal. |

### Utilities (`client/src/utils/`)
| File | Responsibility |
|---|---|
| `curl.ts` | Pure-string cURL tokenizer/parser (`parseCurl`) and redacted exporter (`toCurl`). |
| `diff.ts` | JSON canonicalizer (`canonicalizeJson`) and line diff (`computeLineDiff`). |
| `editorSearch.ts` | Shared CodeMirror search/wrap extensions (`editorSearchExtension`, `lineWrappingExtension`, `openEditorSearch`, `isJsonPayload`). |
| `http.ts` | HTTP methods, URL/Params sync, request fingerprinting, formatting, status badges. |
| `jwt.ts` | Local Base64URL JWT decoder (2- and 3-segment tokens) and claim timing helper. |
| `templateHighlight.ts` | CodeMirror decoration plugin highlighting `{{var}}` tokens. |

## Database (`db/config/`)

| Migration | Schema Change |
|---|---|
| `001_initial.sql` | `users`, `sessions`, `workspaces`, `collections`, `saved_requests`, `request_history`, `audit_events`. |
| `002_datetime_timestamps.sql` | UTC ISO-8601 `TEXT` timestamps for `created_at`/`updated_at`. |
| `003_login_throttle.sql` | Persistent `login_attempts` table. |
| `004_encrypted_auth.sql` | `auth_encrypted` column on `saved_requests` and `request_history`. |
| `005_environments.sql` | `environments` and `environment_variables` tables (`value_plain` / `value_encrypted`). |
| `006_user_feature_access.sql` | Normalized `user_feature_access` table (backfills `workbench`, `compare`, `webtoken`). |
| `007_backfill_runner_feature.sql` | Backfills `'runner'` feature key for all existing users. |
| `008_api_mocks.sql` | `mock_endpoints` table (unique `(owner_user_id, method, name COLLATE NOCASE)`) and backfills `'mocks'` feature key. |
| `009_loadtest_feature.sql` | Backfills `'loadtest'` feature key for all existing users. |
| `010_support_tickets.sql` | `support_tickets` (with soft-delete `'deleted'` status), `ticket_messages`, and `ticket_reads` tables. |

Also tracked: `db/config/README.md`.

## Test Suite (`test/`)

Index & runner files: `test/README.md`, `test/tsconfig.json`, `test/run-playwright.mjs` (forwards CLI args such as `--workers=3`), `test/global-setup.ts`, `test/global-teardown.ts`, `test/db-cleanup.ts`, `test/ui/clean-db.mjs`.

- **Backend API (`test/backend/`):** `support.ts` + 19 spec files (`audit-log-viewer`, `auth`, `auth-config`, `crypto`, `environments`, `feature-access`, `history`, `history-export`, `loadtest`, `login-throttling`, `mocks`, `proxy`, `rbac`, `runner`, `saved-reorder`, `security`, `session-restart`, `tickets`, `v4-portability`). Ephemeral ports for parallel safety (`npm run test:api -- --workers=3`).
- **UI POM (`test/ui/`):**
  - Core: `config.ts` (`PLAYWRIGHT_UI_*`), `fixtures.ts`, `support.ts` (`getWorkerAdmin`), `helpers/api.ts`.
  - Pages: `pages/{BasePage,LoginPage,WorkbenchPage,RunnerPage,LoadTestPage,MocksPage,ComparePage,WebTokenPage}.ts` and `pages/dialogs/{AdminDialogs,TicketsDialog,WorkbenchDialogs}.ts`.
  - Specs (42 total): `seed.spec.ts`, `account/` (1), `admin/` (4), `compare/` (1), `history/` (1), `loadtest/` (1), `login/` (19), `mocks/` (1), `runner/` (2), `saved/` (1), `tickets/` (1), `webtoken/` (1), `workbench/` (8).
- **Test Plans (`test/plans/`):** `api-proxy-smoke.md`, `ui-login.plan.md`, `v5-ui-pom-plan.md`, `test-suite-review.md`.

## Plans & Skills

- **Project Plans (`plans/`):** `PROGRESS.md` (handoff index), `v2-mvp-plan.md`, `v3-mvp-plan.md`, `v4-mvp-plan.md`, `v5-mvp-plan.md`, `v6-mvp-plan.md`, `v7-mvp-plan.md`.
- **Workspace Skills (`.agents/skills/`):** `architecture-map`, `clean-progress`, `git-github`, `head-of-product`, `playwright-cli` (+ `references/`), `proxy-endpoint`, `request-ui`, `research-explorer`, `security-gate`, `verify-apiman`.
- **Reusable Subagent Prompts (`.agents/agents/`):** `apiman-backend.md`, `apiman-frontend.md`, `apiman-security-reviewer.md`, `apiman-test-runner.md`, `apiman-tester.md`, `apiman-researcher.md` (load and register via `define_subagent` when running parallel/isolated work; otherwise use skills directly).
