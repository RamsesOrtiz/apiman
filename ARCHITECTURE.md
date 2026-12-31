# APIman — Architecture Map

**Last updated:** 2026-12-31 (post-change audit; SQLite schema v22, branch `v10-mvp`)
**Maintained by:** [`.agents/skills/architecture-map/SKILL.md`](.agents/skills/architecture-map/SKILL.md)

Read this file first (alongside [`plans/PROGRESS.md`](plans/PROGRESS.md)) to locate the exact modules you need without scanning the entire repository. Only **tracked** files are listed — git-ignored runtime, secret, build, and temp files are excluded.

## Overview

- **Frontend (`client/`):** React 19 + TypeScript + Vite + Tailwind CSS v4 + CodeMirror 6 (`:5173`, proxies `/api/*` to `:3001`).
- **Backend (`server/`):** Node.js + TypeScript (`NodeNext`) + Hono (`:3001`) — proxy-first execution with SSRF protection, DNS pinning, `scrypt` passwords, persistent hashed DB sessions, AES-256-GCM field encryption, and server-side Feature Access enforcement.
- **Database (`db/`):** SQLite (`better-sqlite3`). Only `db/config/` (migrations + README) is tracked; runtime `.db*` and `db/backups/` are ignored.
- **Tests (`test/`):** Node 24 built-in unit tests (`test/unit/`, 7 files), plus isolated Playwright API (`test/backend/`, 28 spec files) and UI POM (`test/ui/`, 50 spec files) suites supporting `--workers=3`.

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
| `index.ts` | Hono app bootstrap, CORS, `/api/health`, live `/api/mock/:username/:method/:name`, `/api/auth/token`, `/api/auth/session`, `/api/auth/logout`, rate-limited `/api/auth/register-request` & `/api/auth/forgot-password`, `/api/execute`, history capture, session/throttle pruning. |
| `data-api.ts` | Mounts authenticated `/api/*` data API with CSRF/Origin checks, `/api/account/password`, `requireFeature('workbench')`, and route registration. |
| `assertions.ts` | Zero-`eval` declarative assertion evaluator (`status`, `timeMs`, `header`, `bodyContains`, prototype-pollution-safe `jsonPath`). |
| `auth.ts` | User lookup, credential verification, bearer token sign/verify, workspace creation, `writeAudit`, bootstrap/legacy `users.json` import. |
| `auth-config.ts` | Structured Auth (`none`, `bearer`, `basic`, `api-key`) validation/encryption/redaction, `loadEnvironmentMap`, `extractTemplateVariables`, `findMissingVariables`, `applyEnvironmentToPayload`. |
| `crypto.ts` | Field-level AES-256-GCM encryption/decryption (`APIMAN_DATA_KEY`, `v1:<iv>:<tag>:<ciphertext>`). |
| `db.ts` | `better-sqlite3` connection wrapper (WAL mode, parameterized prepared statements). |
| `env.ts` / `paths.ts` | Repo-root path resolution and `.env` loader (`loadLocalEnv`). |
| `features.ts` | Single source of truth for `FEATURE_KEYS` (`workbench`, `compare`, `webtoken`, `runner`, `mocks`, `loadtest`, `monitors`, `soap`, `docs`), `FEATURE_CATALOG`, `getUserFeatures`, `userHasFeature`, `replaceUserFeatures`, `requireFeature`. |
| `migrations.ts` | Checksummed migration runner with automatic pre-upgrade backups to `db/backups/`. |
| `monitors-scheduler.ts` | Background 15s session-gated monitor scheduler (`APIMAN_MONITORS_SCHEDULER=off` to disable). |
| `passwords.ts` | `scrypt` password hashing & constant-time verification. |
| `proxy.ts` | Safe outbound HTTP execution with DNS pinning, redirect header stripping, timeouts, byte caps, and `AbortSignal` propagation. |
| `rate-limit.ts` | Persistent SQLite login throttling (`login_attempts`) and password-change throttling. |
| `security.ts` | SSRF/private-network/metadata checks, CRLF header sanitization, `isSensitiveHeader`, auth header application. |
| `session.ts` | Cookie/session parsing, SHA-256 session ID hashing, `ALLOWED_UI_ORIGINS`, `resolveActiveSession`. |
| `wsdl.ts` | Pure XXE-safe WSDL 1.1/1.2 parser (rejects `<!DOCTYPE`/`<!ENTITY`, generates SOAP envelopes). |
| `types.ts` | Shared server request/response/auth/method types. |

### Route Modules (`server/src/routes/`)
| File | Endpoints / Responsibility |
|---|---|
| `admin.ts` | `/api/admin/audit`, `/api/admin/features`, `/api/admin/users` CRUD, password reset, `PUT /api/admin/users/:id/features` (self/admin `409` guards, session revocation). |
| `tickets.ts` | `/api/tickets` (text-only user ↔ admin support tickets + admin-only `registration`/`password_reset` system tickets, `unread-count`, 10-msg auto-close, `approve-registration`, `reset-password`, admin soft-delete; independent of `workbench`). |
| `saved.ts` | `/api/workspaces`, tree, collections CRUD & reorder, saved requests CRUD, reorder, `POST /api/requests/:id/duplicate`, `GET/PUT /api/requests/:id/assertions`, `GET /api/workspaces/:id/export`, `POST /api/workspaces/:id/import`. |
| `snapshots.ts` | `GET/POST /api/requests/:id/snapshots`, `DELETE /api/snapshots/:id` (cap `10`/request, redacted sensitive headers, ownership `404`). |
| `monitors.ts` | `GET/POST /api/monitors`, `PATCH/DELETE /api/monitors/:id`, `GET /api/monitors/:id/runs`, `POST /api/monitors/:id/run-now` (session-gated, `/api/mock/*` blocked, cap `5`/user, evaluates assertions; guarded by `requireFeature('monitors')`). |
| `soap.ts` | `/api/soap/wsdl` (SSRF/XXE-safe WSDL checker), `/api/soap/execute` (isolated `soap_history`), `/api/soap/saved` CRUD (`wsdlUrl`), `/api/soap/history`, and `/api/soap/saved/:id/snapshots` (redacted, cap 10); guarded by `requireFeature('soap')`. |
| `docs.ts` | `/api/docs` CRUD, `POST /api/docs/:id/duplicate`, search/tag/sort filtering, strict style allowlists (`fontSize`, `textAlign`, `textColor`), owned REST/SOAP request links; guarded by `requireFeature('docs')`. No import/upload endpoints. |
| `history.ts` | `/api/history` list/detail/delete/clear and redacted `GET /api/history/export` (`json` / `txt`). |
| `environments.ts` | `/api/environments` CRUD, variable replace (preserving encrypted secrets by `id`), `POST /api/environments/:id/duplicate`. |
| `runner.ts` | `GET /api/runner/config`, `GET /api/runner/catalog`, `POST /api/runner/execute` (iterations, post-response delay, total cap; uses `execution-shared.ts`; guarded by `requireFeature('runner')`). |
| `loadtest.ts` | `GET /api/loadtest/catalog`, `POST /api/loadtest/execute` (NDJSON live stream, single-flight `409`, `/api/mock/*` block `400`, body discard, reservoir sampling; uses `execution-shared.ts`; guarded by `requireFeature('loadtest')`). |
| `execution-shared.ts` | Shared catalog loader, owned saved-request loader, header parsing, template string collection, and `AbortSignal`-aware sleep helper for Runner & Load Test. |
| `mocks.ts` | `handlePublicMockRequest` (session-gated, rate-limited live responder with CSP sandbox) and `GET/POST /api/mocks`, `PATCH/DELETE /api/mocks/:id` (guarded by `requireFeature('mocks')`). |
| `shared.ts` | Shared validators (`isPlainObject`, `isValidName`, `jsonHeaders`), `apiError`, `historyLimit()`, `runnerMax*()`, `loadtest*()`, `ticketsMaxOpenPerUser()`, `mocksLimitPerUser()`, `mockRateLimit*()`. |

## Frontend (`client/`)

Config & assets: `client/package.json`, `client/package-lock.json`, `client/tsconfig.json`, `client/vite.config.ts`, `client/vite.ui.config.ts`, `client/index.html`, `client/public/APIman.{ico,png}`, `client/src/main.tsx`, `client/src/vite-env.d.ts`, `client/src/index.css` (design tokens, dark CodeMirror + `.cm-readonly` search styling).

### Entry, Types & Hooks
| Path | Responsibility |
|---|---|
| `client/src/App.tsx` | Top-level state/layout orchestrator: auth/session gate, allowed view routing, `React.lazy` + `Suspense` code-splitting for secondary views, resizable History/Saved sidebar (`220px–520px`), modals, keyboard shortcuts. |
| `client/src/types.ts` | Shared client types (`HttpMethod`, `PageView`, `FeatureKey`, `FeatureDescriptor`, `ProxyAuthConfig`, `Environment*`, `HistoryItem`, `Saved*`, `AdminUser`). |
| `client/src/theme.tsx` | `ThemeProvider` / `useTheme()` context for per-user Dark/Light mode (`PATCH /api/account/theme`) and dynamic CodeMirror themes. |
| `client/src/hooks/useEnvironments.ts` | Load environments and switch active environment. |
| `client/src/hooks/useHistory.ts` | Load, filter, prepend, and clear request history state. |
| `client/src/hooks/useSavedRequests.ts` | Load workspace tree, move, duplicate, and reorder collections/requests. |
| `client/src/hooks/useRequestRunner.ts` | Execute/cancel proxy requests, copy cURL, copy/download response. |
| `client/src/hooks/useMediaQuery.ts` | Responsive viewport breakpoint hook. |

### Components (`client/src/components/`)
| File | Responsibility |
|---|---|
| `AppHeader.tsx` | Top bar, sidebar toggle, Feature Access-filtered nav tabs (`Workbench`, `Runner`, `Load Test`, `Monitors`, `SOAP / XML`, `API Mock`, `Compare`, `Web Token`, `Docs`), account menu with unread ticket badge. |
| `LoginScreen.tsx` | Dark-locked unauthenticated `Sign in`, `Register` (no password), and `Forgot Password?` request forms with `429` lock handling. |
| `RequestToolbar.tsx` | Environment selector, cURL import/copy, New/Save/Update, private-network switch. |
| `RequestEditorPane.tsx` | Params, Auth, Headers, and Body tabs (JSON formatting, Find/Replace, Wrap). |
| `ResponsePane.tsx` | Status/time/size/headers/body viewer (Find, Wrap, Raw/Pretty, Compare, Download, Copy). |
| `Sidebar.tsx` | `RailTabs`, `HistoryPanel`, `SavedPanel` (filter, drag/arrow reorder, duplicate, transfer button); shared primitives (`RailSearchBox`, `RailResizeHandle`, `HistoryItemRow`) live in `components/rail/RailPrimitives.tsx`. |
| `AuthEditor.tsx` | Structured Auth editor (`none`, `bearer`, `basic`, `api-key`, decrypt error state). |
| `TemplateInput.tsx` | Single-line URL input with `{{var}}` highlight backdrop. |
| `MocksView.tsx` | Local API Mock orchestrator; sub-modules in `components/mocks/` (`mockValidation.ts`, `MockListPane.tsx`, `MockEditorPane.tsx`). |
| `RunnerView.tsx` | Batch collection runner (iterations, post-response delay, total cap, missing-var blocking, Stop on first error, Reset, redacted JSON export); sub-modules under `components/runner/` (`RequestQueueSelector`, `RunnerResultsPane`, `RunnerExportModal`). |
| `LoadTestView.tsx` | Parallel virtual-user load test tool (reuses `RequestQueueSelector`, NDJSON streaming, `/api/mock/*` blocking); sub-modules under `components/loadtest/` (`TimelineChart`, `LoadTestMetrics`). |
| `MonitorsView.tsx` | Session-gated local health monitors (list, create/edit with dirty guard, `/api/mock/*` block, 10s auto-refresh, Run now); chart extracted to `components/monitors/MonitorTimelineChart.tsx` (compact 25-check + expandable scrollable 100-check modal). |
| `SoapXmlView.tsx` | Isolated XML/SOAP workspace (`@codemirror/lang-xml`, default Wrap ON, Format XML, `SOAPAction` helper, WSDL checker modal, dirty-state Save/Update with `wsdlUrl`, Workbench response toolbar parity); sub-modules under `components/soap/` (`SoapSidebar`, `SoapSnapshotsModal`). |
| `DocsView.tsx` | Personal docs/notes tab (placed last in `PAGE_TABS`, Write/Split/Preview, safe Markdown, size/align/color swatches, tags, pins, duplicate, delete, `.txt`/`.md`/print-PDF/Copy exports, no import, linked REST/SOAP requests); sub-modules under `components/docs/` (`DocsSidebar`, `SafeMarkdown`, `docExport`, `docStyles`). |
| `CompareView.tsx` | Side-by-side JSON/TXT diff tool with default-on **Wrap** toggle, Find/Replace, and key sorting. |
| `WebTokenView.tsx` | Local JWT decoder with unverified warning, timing badge, and Find in payload. |
| `Modal.tsx` / `ui.tsx` | Accessible `ModalFrame`, `ConfirmModal`, `PromptModal`, `IconButton`, `TabList`, `KeyValueEditor`, `PrivateNetworkControl`. |
| `UsersDialog.tsx` | Admin user management (Filter incl. email/phone, Add w/ mandatory unique email & optional phone, Edit profile, Disable, Role, Reset password with confirmation, Delete, hidden `is_system` protection) with `PasswordGeneratorModal.tsx` (`client/src/utils/passwordGenerator.ts`). |
| `FeatureAccessDialog.tsx` | Admin per-user Feature Access editor (searchable user dropdown + right-side feature toggles, Enable/Disable all, Reset/Save, `Off globally` badge) with button opening `FeatureManagerDialog.tsx` (tab ordering `↑`/`↓` + global On/Off for user profiles). |
| `FeatureManagerDialog.tsx` | Admin global Feature Access settings and tab ordering dialog. |
| `PasswordGeneratorModal.tsx` | CSPRNG password generation dialog shared by user management and system-ticket actions. |
| `AuditLogDialog.tsx` | Read-only paginated audit log viewer with action filter. |
| `AssertionsDialog.tsx` | Declarative request assertion editor (up to 20 rules, zero `eval`, dirty-state Save guard; evaluated in Workbench, Runner & Load Test). |
| `SnapshotsModal.tsx` | Baseline response snapshots modal (save redacted snapshot, delete, **Diff vs Baseline** in Compare). |
| `TicketsDialog.tsx` | Support & admin-only `SYSTEM` tickets dialog (10-msg limit, Approve Registration / Reset Password with `PasswordGeneratorModal`, status & soft-delete controls, unread clearing); sub-modules under `components/tickets/` (`ticketMeta`, `TicketListPane`, `TicketCreateForm`). |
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
| `passwordGenerator.ts` | CSPRNG password generation and strength labeling. |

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
| `011_request_assertions.sql` | `request_assertions` table (up to 20 declarative rules per saved request). |
| `012_response_snapshots.sql` | `response_snapshots` table (up to 10 baseline snapshots per saved request). |
| `013_monitors.sql` | `monitors`, `monitor_runs` tables and backfills `'monitors'` feature key. |
| `014_soap_feature.sql` | Backfills `'soap'` feature key for all existing users. |
| `015_soap_workspace.sql` | Adds SOAP workspace storage. |
| `016_docs_feature.sql` | Adds personal docs storage and Feature Access. |
| `017_user_theme.sql` | Adds per-user theme preference. |
| `018_soap_collections.sql` | Adds SOAP collections and ordering. |
| `019_feature_settings.sql` | Adds feature ordering/settings. |
| `020_feature_global_toggle.sql` | Adds global feature availability. |
| `021_users_contact_and_system.sql` | Adds user contact fields and system-user marker. |
| `022_system_tickets.sql` | Adds registration and password-reset system tickets. |

Also tracked: `db/config/README.md`.

## Test Suite (`test/`)

Index & runner files: `test/README.md`, `test/tsconfig.json`, `test/run-playwright.mjs` (forwards CLI args such as `--workers=3`), `test/global-setup.ts`, `test/global-teardown.ts`, `test/db-cleanup.ts`, `test/ui/clean-db.mjs`.

- **Backend API (`test/backend/`):** `support.ts` + 28 spec files covering assertions, admin users/audit, auth and auth requests, body limits, auth config, crypto, docs, environments, Feature Access, history, load test, throttling, mocks, monitors, proxy, RBAC, Runner, saved ordering, security, session restart, snapshots, SOAP, tickets, theme, and portability. Ephemeral ports for parallel safety (`npm run test:api -- --workers=3`).
- **UI POM (`test/ui/`):**
  - Core: `config.ts` (`PLAYWRIGHT_UI_*`), `fixtures.ts`, `support.ts` (`getWorkerAdmin`), `helpers/api.ts`.
  - Pages: `pages/{BasePage,LoginPage,WorkbenchPage,RunnerPage,LoadTestPage,MocksPage,ComparePage,WebTokenPage}.ts` and `pages/dialogs/{AdminDialogs,TicketsDialog,WorkbenchDialogs}.ts`.
  - Specs (50 files): `seed.spec.ts`, `account/` (2), `admin/` (5), `compare/` (1), `docs/` (1), `history/` (1), `loadtest/` (1), `login/` (20), `mocks/` (1), `monitors/` (1), `runner/` (2), `saved/` (1), `soap/` (1), `tickets/` (1), `webtoken/` (1), `workbench/` (10).
- **Unit (`test/unit/`):** 7 `node:test` files (`assertions`, `client-utils`, `doc-export`, `password-generator`, `security-and-url`, `server-helpers`, `wsdl`).
- **Test Plans (`test/plans/`):** `api-proxy-smoke.md`, `ui-login.plan.md`, `v5-ui-pom-plan.md`, `test-suite-review.md`.

## Plans & Skills

- **Project Plans (`plans/`):** `PROGRESS.md` (handoff index), `final-security-and-quality-audit.md`, `v2-mvp-plan.md` through `v10-mvp-plan.md`, and `theme-toggle-plan.md`.
- **Workspace Skills (`.agents/skills/`):** `architecture-map`, `clean-progress`, `git-github`, `head-of-product`, `playwright-cli` (+ `references/`), `proxy-endpoint`, `request-ui`, `research-explorer`, `security-gate`, `unit-test-gate`, `verify-apiman`.
- **Reusable Subagent Prompts (`.agents/agents/`):** `apiman-backend.md`, `apiman-frontend.md`, `apiman-security-reviewer.md`, `apiman-test-runner.md`, `apiman-tester.md`, `apiman-researcher.md` (load and register via `define_subagent` when running parallel/isolated work; otherwise use skills directly).
