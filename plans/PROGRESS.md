# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-24
- **Current phase:** **v5 MVP complete on `v5-mvp`** (SQLite schema v7, **Runner** batch tool, resizable History/Saved sidebar, full UI POM suite with `.env` `uiConfig`, and parallel API & UI workers). Verified: `npm run test:api -- --workers=3` (`35 passed` in `10.8s`), `npm run test:ui -- --workers=3` (`39/39` passing), `security:precommit` passed.
- **Open checks:** Run `npm run typecheck` and `npm run build` locally, then open/merge PR `v5-mvp` → `main`. Existing developer DBs auto-back up and apply `007_backfill_runner_feature.sql` on next server start.

## Plans

| Plan | Use |
|---|---|
| [v5 MVP plan](v5-mvp-plan.md) | Completed v5 summary (**Runner** batch tool, migration `007`, verification snapshot). |
| [v5 UI POM plan](../test/plans/v5-ui-pom-plan.md) | **Completed** — Playwright POM refactor across all UI specs with `.env`-driven `test/ui/config.ts`. |
| [Test suite review](../test/plans/test-suite-review.md) | Completed `test/` quality audit & applied improvements (`35` API / `39` UI specs). |
| [v4 MVP plan](v4-mvp-plan.md) | Completed v4 summary (Waves 1–4, admin UX polish, parallel UI workers, and final verification snapshot). |
| [v3 MVP plan](v3-mvp-plan.md) | Completed v3 summary (Waves 1–3, security/RBAC hardening, and final verification snapshot). |
| [v2 MVP plan](v2-mvp-plan.md) | Completed v1/v2 summary and verification snapshot. |
| [UI login test plan](../test/plans/ui-login.plan.md) | Isolated Playwright UI project and 19 login scenarios. |

## Resume here

1. Run `npm run typecheck` and `npm run build` locally, then commit/push `v5-mvp` and open the PR → `main`.
2. Existing developer DBs auto-back up to `db/backups/` and apply `007_backfill_runner_feature.sql` on next server start.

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
