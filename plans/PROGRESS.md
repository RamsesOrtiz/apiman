# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-22
- **Current phase:** SQLite implementation and API verification are complete (schema v2 stores `created_at`/`updated_at` as UTC ISO-8601 `TEXT`). `local-data/` is absent; users authenticate from SQLite and `users.json` is only an optional legacy import source. Next: finish browser/accessibility/release checks.
- **Implemented:** seven-method proxy workbench; SQLite users, scrypt passwords, persistent sessions/history, Personal workspaces, saved requests/collections, admin management, isolated API tests, setup docs, and an opt-in staged-file safety hook.
- **Open checks:** browser UI review (no Chromium/Chrome/Edge is installed); client typecheck/build when requested; real-device and accessibility checks.

## Plans

| Plan | Use |
|---|---|
| [SQLite persistence plan](sqlite-persistence-plan.md) | Active v1 implementation and release checklist; code phases done, browser/accessibility/release checks remain. |
| [v1 MVP status and roadmap](v1-mvp-status-and-roadmap.md) | Current feature status and v1 completion checklist. |
| [v1 MVP completion plan](v1-mvp-completion-plan.md) | Scope history and release verification; session-only decisions are superseded. |
| [Frontend UI improvement plan](frontend-ui-improvement-plan.md) | Implemented layout decisions and outstanding manual checks. |

## Resume here

1. When a browser is available, smoke-test sign-in, saved requests, full history restore, admin users, and seven viewports; complete the real-device/accessibility checklist.
2. Keep the v1 milestone open until the SQLite plan's definition of done is recorded.

Per [AGENTS.md](../AGENTS.md), run `npm run test:api` for server changes and do not run typecheck/build routinely.

## Known issues and notes

- **Browser UI review:** Vite starts and the TSX parser accepts `App.tsx`, but browser viewport checks could not run because no Chromium/Chrome/Edge binary is installed.
- **Body editor lag:** Clear body and New request can lag after typing due to deferred CodeMirror external values. History/saved restore dispatches directly to the editor view.
- **SQLite users:** `local-data/` is absent. The developer DB was previously inspected at schema v1 (two users, matching migration checksum) and will automatically back up and migrate to v2 on next server start. `users.json` remains supported only for optional first-run migration.

## Progress log

| Date | Update |
|---|---|
| 2026-12-20 | Created MVP plans and progress handoff; API suite passed 13/13, with five repeated passes of the grouped security test. |
| 2026-12-20 | Implemented the responsive request workbench and URL/Params sync; recorded passing typecheck/build and seven headless viewport checks at that time. |
| 2026-12-21 | Recorded durable SQLite v1 scope, project/database rules, and progress cleanup workflow; plan became the active implementation guide. |
| 2026-12-21 | Implemented SQLite schema/migrations, auth/RBAC, history/saved APIs, client integration, setup docs, and staged-file hook; API suite passed 19 tests with one optional skip. All npm audits reported 0 vulnerabilities; the existing v1 DB has two users and a matching checksum, while browser checks and account cutover remain open. |
| 2026-12-21 | Confirmed `local-data/` is absent; made `users.json` optional legacy-import-only, replaced AUTH-08's conditional skip with an SQLite user create/login/delete flow, and clarified bootstrap docs. `npm run test:api`: 20 passed, 0 skipped. |
| 2026-12-22 | Added migration `002_datetime_timestamps.sql` converting `created_at`/`updated_at` to UTC ISO-8601 `TEXT` across all 7 tables (with FK-safe table rebuilds and `foreign_key_check`), updated server writes/audit pruning and schema docs. `npm run test:api`: 20 passed; synthetic v1→v2 upgrade test passed with 0 FK violations. |
