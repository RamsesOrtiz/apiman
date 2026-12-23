# apiman project progress

The entry point for resuming work. Keep it short: a current snapshot, links to the detailed plans, and one line per dated change. Put details in the plans, not here.

## Current snapshot

- **Last reviewed:** 2026-12-22
- **Current phase:** **v2 implementation complete (9/9 planned features done)** — `npm run test:api`: `26 passed`, `npm run test:ui`: `23 passed`. Ready for client `typecheck`/`build` and final release check. Tracked in [v2-mvp-plan.md](v2-mvp-plan.md).
- **Implemented:** seven-method proxy workbench; SQLite schema v3 (`created_at`/`updated_at` as UTC ISO-8601 `TEXT`, `login_attempts` throttling table), scrypt passwords, persistent sessions/history with JSON/TXT export, Personal workspaces, saved requests/collections with DnD + arrow reordering, admin user management and read-only audit-log viewer, isolated API tests (`26 passed, 0 skipped`), isolated UI tests (`23 passed`), confirmation modals, admin self-delete guard, smart Save/Update state, self-service password change, JSON/TXT compare view, setup docs, and staged-file safety hook.
- **Open checks (v2 carryover):** broader post-SQLite workbench UI and seven-viewport review (login coverage is complete), client `typecheck`/`build` when requested, developer DB migration startup verification, and body editor lag fix.

## Plans

| Plan | Use |
|---|---|
| [v2 MVP plan](v2-mvp-plan.md) | Active plan: v1 carryover items, v2 scope, phases, and definition of done. |
| [UI login test plan](../test/plans/ui-login.plan.md) | Isolated Playwright UI project and 19 login scenarios. |

## Resume here

1. Run `npm run typecheck` and `npm run build` across the monorepo, then commit/push the completed v2 features and open a PR if ready.
2. Review any remaining v1 carryover notes (developer DB migration startup check, body editor lag fix).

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
| 2026-12-22 | Committed and pushed `feat/v2-mvp` (`7de7c6f`, passed staged-file safety hook); created 8 individual v2 feature plan files linked from [v2-mvp-plan.md](v2-mvp-plan.md). Docs-only change; no code tests run. |
| 2026-12-22 | Implemented [v2-confirmation-modals.md](v2-confirmation-modals.md) (`client/src/components/Modal.tsx`, replaced all 7 native `confirm`/`prompt` calls in `client/src/App.tsx`); owner confirmed manual check, `typecheck`, and `build` passed. |
| 2026-12-22 | Created [v2-block-admin-self-delete.md](v2-block-admin-self-delete.md), blocked self-deletion in `UsersDialog` (`currentUserId`, `You` badge, `aria-disabled` Delete button + tooltip), and added `RBAC-02` API test. Verified `npm run test:api` (`21 passed`) and `npm run test:ui` (`20 passed`). Manual check pending. |
| 2026-12-22 | Implemented [v2-smart-save-update-state.md](v2-smart-save-update-state.md) (`DEFAULT_REQUEST_SNAPSHOT`, `canSave`, `saveBusy`, guarded `Ctrl/⌘+S`, disabled styling); owner confirmed manual checks for both smart Save/Update and admin self-delete guard. |
| 2026-12-22 | Implemented [v2-enhanced-login-throttling.md](v2-enhanced-login-throttling.md): migration `003_login_throttle.sql`, `server/src/rate-limit.ts` (`user-ip`/`user`/`ip` SQLite limits, `APIMAN_TRUST_PROXY` guard, `Retry-After`, pruning), `AUTH-THROTTLE` API spec (`npm run test:api`: `22 passed`), and disabled **Sign in** button on `429` until username changes (updated `should-handle-rate-limit-429-response` spec). |
| 2026-12-22 | Implemented [v2-self-service-password-change.md](v2-self-service-password-change.md): added `POST /api/account/password`, `client/src/components/ChangePasswordDialog.tsx`, account menu item, and `AUTH-PW-01` API test. `npm run test:api`: `23 passed`. Manual UI check pending. |
| 2026-12-22 | Implemented [v2-history-export.md](v2-history-export.md): `GET /api/history/export?format=json|txt&redact=true|false` (before `:id`, 10 MB cap, `history.exported` audit), `ExportHistoryModal` with secret warning, `test/backend/history-export.spec.ts`, and `test/ui/history/history-export.spec.ts`. Verified `npm run test:api` (`24 passed`) and `npm run test:ui` (`21 passed`). |
| 2026-12-22 | Implemented [v2-audit-log-viewer.md](v2-audit-log-viewer.md): read-only paginated `GET /api/admin/audit` (admin-only, action filter, limit clamp, username joins), `AuditLogDialog`, `test/backend/audit-log-viewer.spec.ts`, and `test/ui/admin/audit-log-viewer.spec.ts`. Verified `npm run test:api` (`25 passed`) and `npm run test:ui` (`22 passed`). |
| 2026-12-22 | Owner validated [v2-self-service-password-change.md](v2-self-service-password-change.md). Implemented [v2-drag-and-drop-reordering.md](v2-drag-and-drop-reordering.md) (`collections/reorder`, `requests/reorder`, `sortOrder`, HTML5 DnD + up/down arrows, `REORDER-01`: `26 passed`); owner confirmed manual UI check complete. |
| 2026-12-22 | Implemented [v2-json-txt-compare-view.md](v2-json-txt-compare-view.md): `client/src/utils/diff.ts`, `client/src/components/CompareView.tsx` (JSON/TXT, sort keys, side-by-side highlighted diff, Paste/Copy/Clear/Compare), `Workbench`/`Compare` switcher, Response **Compare** button, and `test/ui/compare/compare-view.spec.ts`. Verified `npm run test:ui`: `23 passed`. All 9 v2 feature plans are now complete. |
| 2026-12-22 | Split `test/backend/api-smoke.spec.ts` into focused specs (`auth.spec.ts`, `proxy.spec.ts`, `history.spec.ts`, `rbac.spec.ts`, `security.spec.ts`) with shared `test/backend/support.ts` and deleted `api-smoke.spec.ts`. Verified `npm run test:api`: `26 passed`. |
