# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-29
- **Current phase:** **v9 MVP complete on `v9-mvp`** (Waves 1–5 consolidated into [v9-mvp-plan.md](v9-mvp-plan.md), SQLite schema v16). Ready for owner `typecheck`/`build`, commit, push, and PR `v9-mvp` → `main`.
- **Open checks:** Owner to run `npm run typecheck` and `npm run build` locally (verify Vite chunk warning cleared with `React.lazy` code-splitting).

## Plans

| Plan | Use |
|---|---|
| [v9 MVP plan](v9-mvp-plan.md) | **Completed** — Feature Access dropdown, SOAP workspace (`015`), expandable Monitor graph, **`Docs`** (`016`), Compare wrap, `React.lazy` code-splitting. |
| [v8 MVP plan](v8-mvp-plan.md) | **Closed** — Assertions (`011`), Snapshots (`012`), Monitors (`013`), **`SOAP / XML` + WSDL** (`014`), merged via PR #10. |
| [v7 MVP plan](v7-mvp-plan.md) | **Completed** — Runner iterations/delay, **Load Test** (default enabled, NDJSON live + empty SVG chart, `/api/mock/*` blocked, migration `009`), **Support Tickets** (soft delete, 10-msg auto-close, always-on, migration `010`). |
| [v6 MVP plan](v6-mvp-plan.md) | **Closed** — **API Mock** (`/api/mock/<user>/<method>/<name>`, migration `008`, merged to `main` via PR #8, `typecheck`/`build` passed). |
| [v5 MVP plan](v5-mvp-plan.md) | Completed v5 summary (**Runner** batch tool, migration `007`, verification snapshot). |
| [v5 UI POM plan](../test/plans/v5-ui-pom-plan.md) | **Completed** — Playwright POM refactor across all UI specs with `.env`-driven `test/ui/config.ts`. |
| [Test suite review](../test/plans/test-suite-review.md) | Completed `test/` quality audit & applied improvements (`35` API / `39` UI specs). |
| [v4 MVP plan](v4-mvp-plan.md) | Completed v4 summary (Waves 1–4, admin UX polish, parallel UI workers, and final verification snapshot). |
| [v3 MVP plan](v3-mvp-plan.md) | Completed v3 summary (Waves 1–3, security/RBAC hardening, and final verification snapshot). |
| [v2 MVP plan](v2-mvp-plan.md) | Completed v1/v2 summary and verification snapshot. |
| [UI login test plan](../test/plans/ui-login.plan.md) | Isolated Playwright UI project and 19 login scenarios. |

## Resume here

1. Run `npm run typecheck` and `npm run build` locally to confirm the v9 build and `React.lazy` chunking, then commit, push `v9-mvp`, and open PR → `main`.

## Known issues and notes

- **Test runners:** Use `npm run test:api`, `npm run test:ui`, or `npm run test:all`; Playwright separates reports/artifacts under `test-results/{api,ui}` and cleans temporary DBs automatically.
- **SQLite users:** `local-data/` is absent; `users.json` remains supported only for optional first-run migration.

## Progress log

| Date | Update |
|---|---|
| 2026-12-20 | Built the responsive seven-method workbench with URL/Params sync; initial API suite (`13/13`), typecheck/build, and seven headless viewport checks passed. |
| 2026-12-21 | Implemented SQLite v1 persistence, auth/RBAC, history/saved APIs, client integration, setup docs, and staged-file hook (`users.json` optional). `npm run test:api`: `20 passed`; audits reported 0 vulnerabilities. |
| 2026-12-22 | Added migration `002_datetime_timestamps.sql`, isolated UI login suite (`ui-login.plan.md`), and all 9 v2 features (`v2-mvp-plan.md`, schema v3, split backend specs). Verified `test:api`: `26 passed`, `test:ui`: `23 passed`, `security:precommit`: passed. |
| 2026-12-22 | Updated `README.md` for v2/schema v3, cleaned completed v1/v2 plans, added `head-of-product` skill, and drafted [v3-mvp-plan.md](v3-mvp-plan.md) on branch `feat/v3-mvp`. |
| 2026-12-23 | Completed v3 Waves 1–3 (`12/12` items, migrations `004`–`005`, AES-256-GCM encryption, Auth tab, cURL import/export, Environments + `{{var}}` highlighting, Web Token decoder, Response download, Saved search, Cancel, UI failure screenshots, and 6 new UI specs). |
| 2026-12-23 | Completed code-review & RBAC hardening (`server/src/routes/`, `session.ts`, `ModalFrame` across all dialogs, upstream abort propagation, incremental export cap, admin self-modification guard, `useHistory`/`useSavedRequests`/`useRequestRunner`, Vite `manualChunks`, `.editorconfig`), pushed `f3b363c`. Verified `test:api`: `32 passed`, `test:ui`: `33 passed`, `security:precommit`: passed, 0 vulnerabilities/XSS/`any`. |
| 2026-12-23 | Removed completed `v3-wave-{1,2,3}-plan.md` files, consolidated [v3-mvp-plan.md](v3-mvp-plan.md), and cleaned `PROGRESS.md` to current release state. Docs-only change; no code tests run. |
| 2026-12-23 | Completed v4 MVP on `v4-mvp` (Waves 1–4, migration `006_user_feature_access.sql`, admin password-reset feedback & Filter buttons, per-worker parallel UI admins); removed completed execution plans, consolidated [v4-mvp-plan.md](v4-mvp-plan.md), and updated `README.md`. Verified `test:api`: `34 passed`, `test:ui -- --workers=3`: `36 passed` (`38.6s`), `security:precommit`: passed, client audit: 0 vulnerabilities. |
| 2026-12-24 | Completed v5 MVP on `v5-mvp`: **Runner** batch tool (`007_backfill_runner_feature.sql`, `server/src/routes/runner.ts`, `RunnerView.tsx`, `APIMAN_RUNNER_MAX_REQUESTS=10`), resizable History/Saved sidebar (`220px–520px`), full UI POM refactor + `.env` `uiConfig` (`test/ui/pages/`, `fixtures.ts`, `helpers/api.ts`), test-suite review fixes (`v4-unsaved-and-portability`, `runner-mobile-and-continue`, `WorkbenchDialogs.ts`, `test/README.md`), and ephemeral ports for parallel API workers. Verified `test:api -- --workers=3`: `35 passed` (`10.8s`), `test:ui -- --workers=3`: `39/39` passing, `security:precommit`: passed. |
| 2026-12-24 | On `v6-mvp` (`392cf61`): created `architecture-map` + `ARCHITECTURE.md`, drafted [v6-mvp-plan.md](v6-mvp-plan.md), added 6 `.agents/agents/` prompts, updated `research-explorer`, and refreshed workspace skills. |
| 2026-12-24 | Completed v6 **API Mock** (`008_api_mocks.sql`, `mocks.ts`, `MocksView` split under `components/mocks/*`, `.env.example`, `MocksPage.ts`, `mocks.spec.ts`, `mocks-view.spec.ts`), security hardening (CSP sandbox, forbidden headers, bounded rate-limit map, uniform `404` anti-enumeration, transactional cap check, `PATCH` `null` check, shared `runThrottledAuth`, `POST /api/auth/session` `features`, dirty-state **Update Mock**), `security-gate` skill & LF fixes, and `LoginPage.signInAs` scoping. Verified `test:api -- --workers=3`: `36 passed` (`12.2s`), `test:ui`: `39/40` + `mocks-view.spec.ts` `1 passed` (`2.9s`), `security:precommit`: passed. |
| 2026-12-26 | Closed v6 (PR #8 `c57f329`; owner confirmed `typecheck`/`build` passed). Created & pushed `v7-mvp`, finalized [v7-mvp-plan.md](v7-mvp-plan.md) with owner decisions (Load Test default-enabled + future-feature convention, NDJSON empty/live SVG graph, `/api/mock/` blocked in Load Test, `APIMAN_TICKETS_MAX_OPEN_PER_USER=5`, soft delete, tickets independent of `workbench`), and created wave plans `v7-wave-{1..4}-*.md`. |
| 2026-12-26 | Completed v7 Wave 1 ([v7-wave-1-runner-plan.md](v7-wave-1-runner-plan.md)): Runner `iterations` (`1–50` via `APIMAN_RUNNER_MAX_ITERATIONS`), `AbortSignal`-aware post-response `delayMs`, `totalExecutions` cap, `totalElapsedMs` display & export, `.env.example` vars, extracted `RequestQueueSelector.tsx`, `Iter #` pills, updated `ARCHITECTURE.md` & tests. Verified `test/backend/runner.spec.ts`: `1 passed`, `test/ui/runner/runner-view.spec.ts`: `1 passed`, `security:precommit`: passed. |
| 2026-12-27 | Completed **v8 MVP** Waves 1–6 (consolidated [v8-mvp-plan.md](v8-mvp-plan.md), removed `v8-wave-{1..6}-*.md`): **Test in Workbench** guard; `execution-shared.ts`, `ALL_FEATURES`, view splits, `node:test` + `unit-test-gate`; **Assertions** (`011`, zero-`eval`, collapsible Workbench `X/Y assert`); **Snapshots** (`012`, redacted baselines, `38fr/62fr` layout); **Monitors** (`013`, session-gated, edit + `/api/mock/*` block, 10s polling); **`SOAP / XML` & WSDL** (`014`, `@codemirror/lang-xml`, XXE-safe `wsdl.ts`, `initialFocusRef` fix); updated `README.md` & `ARCHITECTURE.md`. Verified `test:unit`: `18 passed`, `test:api -- --workers=3`: `42 passed`, `test:ui -- --workers=3`: `48 passed`, `security:precommit`: passed, `build`: `4.61s`. |
| 2026-12-29 | Completed **v9 MVP** Waves 1–5 on `v9-mvp` (consolidated [v9-mvp-plan.md](v9-mvp-plan.md), removed `v9-wave-{1..5}-*.md`): `FeatureAccessDialog` dropdown + panel; SOAP workspace (`015`, isolated History/Saved/`wsdlUrl`, Snapshots, Workbench parity, Wrap ON); `MonitorTimelineChart` (25-check compact + expandable scrollable 100-check modal); **`Docs`** (`016`, last tab, safe Markdown w/ checklists, callouts, per-block align & letter size, 7 color swatches, Write/Split/Preview, duplicate, delete, `.txt`/`.md`/body-only print-PDF/Copy, no import, linked REST/SOAP requests); Compare default-on **Wrap**; `React.lazy` code-splitting; updated `.env.example`, `README.md`, `ARCHITECTURE.md`. Verified `test:unit`: `22 passed`, `test:api -- --workers=3`: `44 passed` (`18.5s`), `test:ui -- --workers=3`: `49 passed` (`1.5m`), `security:precommit`: passed. |
