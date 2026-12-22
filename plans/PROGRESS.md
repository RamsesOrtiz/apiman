# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-22
- **Current phase:** Transitioned from v1 (~94% complete; accessibility/real-device checks marked completed by owner) to **v2 MVP planning**. Old v1 plan files were consolidated and removed; active work is tracked in [v2-mvp-plan.md](v2-mvp-plan.md).
- **Implemented:** seven-method proxy workbench; SQLite schema v2 (`created_at`/`updated_at` as UTC ISO-8601 `TEXT`), scrypt passwords, persistent sessions/history, Personal workspaces, saved requests/collections, admin management, isolated API tests (`20 passed, 0 skipped`), isolated login UI tests (`20 passed`), setup docs, and staged-file safety hook.
- **Open checks (v2 carryover):** broader post-SQLite workbench UI and seven-viewport review (login coverage is complete), client `typecheck`/`build` when requested, developer DB migration startup verification, and body editor lag fix.

## Plans

| Plan | Use |
|---|---|
| [v2 MVP plan](v2-mvp-plan.md) | Active plan: v1 carryover items, v2 scope, phases, and definition of done. |
| [UI login test plan](../test/plans/ui-login.plan.md) | Isolated Playwright UI project and 19 login scenarios. |

## Resume here

1. Close the remaining v1 carryover items in [v2-mvp-plan.md](v2-mvp-plan.md): broader workbench UI and viewport review, developer DB migration startup verification, client `typecheck`/`build`, and body editor lag fix.
2. Confirm scope decisions for v2 features (environments/variables, shared workspaces, encryption at rest, cloud sync) before starting Phase 1+.

Per [AGENTS.md](../AGENTS.md), run `npm run test:api` for server changes and do not run typecheck/build routinely.

## Known issues and notes

- **UI test runner:** Chromium is installed; run `npm run test:api`, `npm run test:ui`, or `npm run test:all`. The root Playwright config scopes servers and test matching per project and writes separate API and UI HTML reports.
- **Body editor lag:** Clear body and New request can lag after typing due to deferred CodeMirror external values (tracked in v2 carryover).
- **SQLite users:** `local-data/` is absent. The developer DB was previously inspected at schema v1 (two users, matching migration checksum) and will automatically back up and migrate to v2 on next server start. `users.json` remains supported only for optional first-run migration.

## Progress log

| Date | Update |
|---|---|
| 2026-12-20 | Created MVP plans and progress handoff; API suite passed 13/13, with five repeated passes of the grouped security test. |
| 2026-12-20 | Implemented the responsive request workbench and URL/Params sync; recorded passing typecheck/build and seven headless viewport checks at that time. |
| 2026-12-21 | Recorded durable SQLite v1 scope, project/database rules, and progress cleanup workflow; implemented SQLite schema/migrations, auth/RBAC, history/saved APIs, client integration, setup docs, and staged-file hook; API suite passed 19 tests (1 optional skip) and audits reported 0 vulnerabilities. |
| 2026-12-21 | Confirmed `local-data/` is absent; made `users.json` optional legacy-import-only, replaced AUTH-08's conditional skip with an SQLite user create/login/delete flow, and clarified bootstrap docs. `npm run test:api`: 20 passed, 0 skipped. |
| 2026-12-22 | Added migration `002_datetime_timestamps.sql` converting `created_at`/`updated_at` to UTC ISO-8601 `TEXT` across all 7 tables (with FK-safe rebuilds and `foreign_key_check`), updated server writes/audit pruning and schema docs. `npm run test:api`: 20 passed; synthetic v1â†’v2 upgrade test passed with 0 FK violations. |
| 2026-12-22 | Consolidated v1 plans (~94% complete; accessibility/real-device checks marked complete by owner), moved all pending carryover and post-v1 items to [v2-mvp-plan.md](v2-mvp-plan.md), and deleted the four completed v1 plan files. Updated planned v2 features with confirmation modals, up/down reorder arrows, dirty-state Save/Update disabling, and a JSON/TXT compare view. Docs-only change; no code tests run. |
| 2026-12-22 | Implemented [ui-login.plan.md](../test/plans/ui-login.plan.md): isolated `test/ui/` runner, Chromium seed, and 19 scenario specs; unified API/UI projects in the root Playwright config, inspected the seed with `playwright-cli`, and verified `npm run test:all` passes 20 API and 20 UI tests. Added a root TS config for Playwright’s Node imports; targeted TypeScript check passed. |
