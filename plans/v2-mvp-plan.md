# apiman v2 MVP plan

**Created:** 2026-12-22  
**Status:** Active â€” carryover v1 verification and v2 feature planning  
**Progress index:** [PROGRESS.md](PROGRESS.md)

## Purpose

Consolidate all remaining items from the completed v1 plans and define the focus for v2. The v1 plans (`frontend-ui-improvement-plan.md`, `sqlite-persistence-plan.md`, `v1-mvp-completion-plan.md`, and `v1-mvp-status-and-roadmap.md`) were removed on 2026-12-22 after their implemented work was verified and pending items were moved here.

## v1 completion summary (2026-12-22)

- **Overall v1 completion:** **~94%** of implementation and checklist items complete (**32/34** phase tasks in the former SQLite plan; manual accessibility and real-device checks marked completed by the owner on 2026-12-22).
- **Completed in v1:**
  - Seven-method proxy workbench (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) with synchronized URL/Params, headers, JSON body editor, private-network toggle, and response inspection.
  - Responsive viewport-height UI (1440Ã—900 down to 360Ã—640, desktop 45/55 split, collapsible history rail/drawer, mobile Request/Response switch).
  - SQLite persistence (`db/apiman.db`, schema v2 with UTC ISO-8601 `created_at`/`updated_at`), ordered checksummed migrations, automatic pre-migration backups, and repo-root path resolution.
  - Authentication & RBAC: `scrypt` password hashing, persistent hashed DB sessions, `auth_version` token revocation, optional legacy `users.json` import, env bootstrap admin, login throttling (`429`), non-secret audit events, and admin user CRUD with last-admin/self-lockout guardrails.
  - Per-user history (100-entry cap, full request/response restore, truncation flag, delete-one/clear-all) and default **Personal** workspace with collections and saved requests.
  - API verification (`npm run test:api`: 20 passed, 0 skipped), dependency audits (0 vulnerabilities across root/server/client), security gate, setup documentation, and staged-file safety hook.
  - Manual real-device, enlarged-text, screen-reader, and accessibility checks (**marked completed by owner, 2026-12-22**).

## Pending carryover from v1 (do first)

These items were still open when v1 plans were consolidated and should be closed at the start of v2:

- [x] **Browser UI smoke pass & 7-viewport re-check (post-SQLite UI):** Login, role visibility, errors, session persistence/logout, keyboard focus, and 390×844 login rendering now pass in the isolated UI suite. Still manually verify Saved tab, collection CRUD/moves, Save/Update (`Ctrl/⌘+S`), unsaved indicator, full history restore, delete/clear history, admin Users modal, and zero document scrolling across viewports (1440×900, 1366×768, 1280×720, 1024×768, 820×1180, 390×844, 360×640).

## v2 MVP scope

All post-v1/stretch items from the SQLite persistence plan are carried forward below. Items under **Scope decision needed** must be confirmed before implementation.

### Planned v2 features (already schema-ready or scoped)

- [x] **Self-service password change** ([plan](v2-self-service-password-change.md)): Added `POST /api/account/password`, `ChangePasswordDialog` (`client/src/components/ChangePasswordDialog.tsx`), account menu item, and `AUTH-PW-01` API test. Validated and completed.
- [x] **Drag-and-drop reordering with manual arrows** ([plan](v2-drag-and-drop-reordering.md)): Added batch reorder endpoints (`collections/reorder`, `requests/reorder`), `sortOrder` support on `PATCH /api/requests/:id`, HTML5 DnD + accessible up/down arrows in `SavedPanel`, and `REORDER-01` API test (`npm run test:api`: `26 passed`). Manual UI check confirmed complete.
- [x] **Confirmation modals** ([plan](v2-confirmation-modals.md)): Replaced all 7 native `confirm`/`prompt` dialogs with `ConfirmModal` and `PromptModal` (`client/src/components/Modal.tsx`); manual check, `typecheck`, `build`, and `npm run test:ui` (`20 passed`) confirmed complete.
- [x] **Block admin self-deletion in Users dialog** ([plan](v2-block-admin-self-delete.md)): Added `currentUserId` tracking from `/api/auth/session`, `You` badge, blocked the signed-in admin's **Delete** button with an accessible tooltip (`aria-disabled` + `.has-tip`), and added `RBAC-02` API test (`npm run test:api`: `21 passed`). Manual check confirmed complete.
- [x] **Smart save/update button state** ([plan](v2-smart-save-update-state.md)): Disabled Save/Update (and guarded `Ctrl/⌘+S`) when untouched, clean, empty URL, or saving (`saveBusy`), with dynamic tooltips and disabled button styling. Manual check confirmed complete.
- [x] **JSON/TXT compare view** ([plan](v2-json-txt-compare-view.md)): Added pure TS line-diff utility (`client/src/utils/diff.ts`), `CompareView` (`client/src/components/CompareView.tsx`) with JSON/TXT mode, key sorting, highlighted side-by-side diff, Paste/Copy/Clear/Compare controls, `Workbench`/`Compare` header switcher, Response panel **Compare** shortcut, and `test/ui/compare/compare-view.spec.ts`. Verified `npm run test:ui`: `23 passed`.
- [x] **History export** ([plan](v2-history-export.md)): Added `GET /api/history/export?format=json|txt&redact=true|false` (placed before `:id`, 10 MB cap, `nosniff`/`no-store`, `history.exported` audit), `ExportHistoryModal` with secret warning, `test/backend/history-export.spec.ts`, and `test/ui/history/history-export.spec.ts`. Verified `24` API and `21` UI tests passed.
- [x] **Audit-log viewer UI (admin only)** ([plan](v2-audit-log-viewer.md)): Added read-only paginated `GET /api/admin/audit` (admin-only RBAC, action filter, limit clamping, username joins), `AuditLogDialog`, `test/backend/audit-log-viewer.spec.ts`, and `test/ui/admin/audit-log-viewer.spec.ts`. Verified `25` API and `22` UI tests passed.
- [x] **Enhanced login throttling** ([plan](v2-enhanced-login-throttling.md)): Added migration `003_login_throttle.sql`, `server/src/rate-limit.ts` (SQLite-backed `user-ip`, `user`, and `ip` caps, `APIMAN_TRUST_PROXY` guard, `Retry-After` header, periodic pruning), and `AUTH-THROTTLE` restart/spoofing/reset API test. `npm run test:api`: `22 passed`.
