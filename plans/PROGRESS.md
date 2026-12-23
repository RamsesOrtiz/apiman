# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-22
- **Current phase:** **v2 MVP complete (9/9 features implemented)** on branch `feat/v2-mvp` (pushed at `6159564`). Completed individual feature plans were removed; summary lives in [v2-mvp-plan.md](v2-mvp-plan.md).
- **Implemented:** seven-method proxy workbench; SQLite schema v3 (UTC ISO-8601 `created_at`/`updated_at`, persistent `login_attempts` throttling), `scrypt` passwords, self-service password change, persistent sessions/history with JSON/TXT export, Personal workspaces, saved requests/collections with DnD + arrow reordering, confirmation modals, admin user management with self-delete guard, read-only audit-log viewer, smart Save/Update state, JSON/TXT compare view, isolated API tests (`26 passed, 0 skipped` across split specs), isolated UI tests (`23 passed`), setup docs, and staged-file safety hook.
- **Open checks:** run monorepo `npm run typecheck` and `npm run build` before merging PR to `main`; developer DB auto-migrates v1/v2 → v3 on next server start; known body editor lag remains.

## Plans

| Plan | Use |
|---|---|
| [v2 MVP plan](v2-mvp-plan.md) | Completed v1/v2 summary and final verification snapshot. |
| [UI login test plan](../test/plans/ui-login.plan.md) | Isolated Playwright UI project and 19 login scenarios. |

## Resume here

1. Run `npm run typecheck` and `npm run build`, then commit these README/plans cleanup changes and merge `feat/v2-mvp` → `main` via PR.
2. Address the known body editor lag or start v3 planning (multiple workspaces, shared workspaces, environments/variables, encryption at rest, or cloud sync) as desired.

Per [AGENTS.md](../AGENTS.md), run `npm run test:api` for server changes and do not run typecheck/build routinely.

## Known issues and notes

- **UI test runner:** Run `npm run test:api`, `npm run test:ui`, or `npm run test:all`; the root Playwright config writes separate API and UI HTML reports and cleans temporary DBs automatically.
- **Body editor lag:** Clear body and New request can lag after typing due to deferred CodeMirror external values.
- **SQLite users:** `local-data/` is absent; `users.json` remains supported only for optional first-run migration. Existing developer DBs auto-back up and migrate to schema v3 on next server start.

## Progress log

| Date | Update |
|---|---|
| 2026-12-20 | Built the responsive seven-method workbench with URL/Params sync; initial API suite (`13/13`), typecheck/build, and seven headless viewport checks passed. |
| 2026-12-21 | Implemented SQLite v1 persistence, auth/RBAC, history/saved APIs, client integration, setup docs, and staged-file hook; removed `local-data/` dependency (`users.json` optional). `npm run test:api`: `20 passed, 0 skipped`; audits reported 0 vulnerabilities. |
| 2026-12-22 | Added migration `002_datetime_timestamps.sql` (UTC ISO-8601 `TEXT` timestamps, 0 FK violations) and consolidated v1 plans (~94% complete; accessibility/real-device checks marked complete by owner) into [v2-mvp-plan.md](v2-mvp-plan.md). |
| 2026-12-22 | Implemented [ui-login.plan.md](../test/plans/ui-login.plan.md) (`test/ui/` isolated runner, 19 login specs, root Playwright/TS config) and verified `npm run test:all` (`20` API, `20` UI). Committed and pushed `feat/v2-mvp` (`7de7c6f`). |
| 2026-12-22 | Implemented all 9 v2 features (`ConfirmModal`/`PromptModal`, admin self-delete guard + `RBAC-02`, smart Save/Update state, schema v3 SQLite login throttling + `AUTH-THROTTLE` + UI `429` lock, self-service password change + `AUTH-PW-01`, history export + specs, admin audit-log viewer + specs, DnD/arrow reordering + `REORDER-01`, JSON/TXT compare view + spec), split `api-smoke.spec.ts` into focused backend specs, and pushed `6159564`. Verified `npm run test:api`: `26 passed`, `npm run test:ui`: `23 passed`, `security:precommit`: passed, XSS/eval scan: 0 hits; owner confirmed manual checks. |
| 2026-12-22 | Updated [README.md](../README.md) for v2/schema v3, deleted the 9 completed individual `v2-*.md` feature plan files, updated [v2-mvp-plan.md](v2-mvp-plan.md), and cleaned `PROGRESS.md`. Docs-only change; no code tests run. |
