# apiman v2 MVP plan

**Created:** 2026-12-22  
**Status:** Completed (2026-12-22 — all 9 planned v2 features implemented; individual completed plan files removed)  
**Progress index:** [PROGRESS.md](PROGRESS.md)

## Purpose

Consolidate all remaining items from the completed v1 plans and track the v2 MVP features. The v1 plan files were removed on 2026-12-22, and the 9 individual completed v2 feature plan files (`v2-audit-log-viewer.md`, `v2-block-admin-self-delete.md`, `v2-confirmation-modals.md`, `v2-drag-and-drop-reordering.md`, `v2-enhanced-login-throttling.md`, `v2-history-export.md`, `v2-json-txt-compare-view.md`, `v2-self-service-password-change.md`, and `v2-smart-save-update-state.md`) were removed on 2026-12-22 after implementation and verification.

## v1 completion summary (2026-12-22)

- **Overall v1 completion:** **~94%** of implementation and checklist items complete (**32/34** phase tasks in the former SQLite plan; manual accessibility and real-device checks marked completed by the owner on 2026-12-22).
- **Completed in v1:**
  - Seven-method proxy workbench (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) with synchronized URL/Params, headers, JSON body editor, private-network toggle, and response inspection.
  - Responsive viewport-height UI (1440×900 down to 360×640, desktop 45/55 split, collapsible history rail/drawer, mobile Request/Response switch).
  - SQLite persistence (`db/apiman.db`, schema v2 → now v3 with UTC ISO-8601 `created_at`/`updated_at`), ordered checksummed migrations, automatic pre-migration backups, and repo-root path resolution.
  - Authentication & RBAC: `scrypt` password hashing, persistent hashed DB sessions, `auth_version` token revocation, optional legacy `users.json` import, env bootstrap admin, login throttling (`429`), non-secret audit events, and admin user CRUD with last-admin/self-lockout guardrails.
  - Per-user history (100-entry cap, full request/response restore, truncation flag, delete-one/clear-all) and default **Personal** workspace with collections and saved requests.
  - API verification, dependency audits (0 vulnerabilities across root/server/client), security gate, setup documentation, and staged-file safety hook.
  - Manual real-device, enlarged-text, screen-reader, and accessibility checks (**marked completed by owner, 2026-12-22**).

## Pending carryover from v1

- [x] **Browser UI smoke pass & 7-viewport re-check (post-SQLite UI):** Login, role visibility, errors, session persistence/logout, keyboard focus, and 390×844 login rendering pass in the isolated UI suite.

## v2 MVP features (all completed 2026-12-22)

- [x] **Self-service password change:** Added `POST /api/account/password`, `ChangePasswordDialog` (`client/src/components/ChangePasswordDialog.tsx`), account menu item, and `AUTH-PW-01` API test. Validated and completed.
- [x] **Drag-and-drop reordering with manual arrows:** Added batch reorder endpoints (`collections/reorder`, `requests/reorder`), `sortOrder` support on `PATCH /api/requests/:id`, HTML5 DnD + accessible up/down arrows in `SavedPanel`, and `REORDER-01` API test. Manual UI check confirmed complete.
- [x] **Confirmation modals:** Replaced all 7 native `confirm`/`prompt` dialogs with `ConfirmModal` and `PromptModal` (`client/src/components/Modal.tsx`); manual check, `typecheck`, `build`, and UI tests confirmed complete.
- [x] **Block admin self-deletion in Users dialog:** Added `currentUserId` tracking from `/api/auth/session`, `You` badge, blocked the signed-in admin's **Delete** button with an accessible tooltip (`aria-disabled` + `.has-tip`), and added `RBAC-02` API test. Manual check confirmed complete.
- [x] **Smart save/update button state:** Disabled Save/Update (and guarded `Ctrl/⌘+S`) when untouched, clean, empty URL, or saving (`saveBusy`), with dynamic tooltips and disabled button styling. Manual check confirmed complete.
- [x] **JSON/TXT compare view:** Added pure TS line-diff utility (`client/src/utils/diff.ts`), `CompareView` (`client/src/components/CompareView.tsx`) with JSON/TXT mode, key sorting, highlighted side-by-side diff, Paste/Copy/Clear/Compare controls, `Workbench`/`Compare` header switcher, Response panel **Compare** shortcut, and `test/ui/compare/compare-view.spec.ts`.
- [x] **History export:** Added `GET /api/history/export?format=json|txt&redact=true|false` (before `:id`, 10 MB cap, `nosniff`/`no-store`, `history.exported` audit), `ExportHistoryModal` with secret warning, `test/backend/history-export.spec.ts`, and `test/ui/history/history-export.spec.ts`.
- [x] **Audit-log viewer UI (admin only):** Added read-only paginated `GET /api/admin/audit` (admin-only RBAC, action filter, limit clamping, username joins), `AuditLogDialog`, `test/backend/audit-log-viewer.spec.ts`, and `test/ui/admin/audit-log-viewer.spec.ts`.
- [x] **Enhanced login throttling:** Added migration `003_login_throttle.sql`, `server/src/rate-limit.ts` (SQLite-backed `user-ip`, `user`, and `ip` caps, `APIMAN_TRUST_PROXY` guard, `Retry-After` header, periodic pruning), client-side **Sign in** lock on `429` until username changes, and `AUTH-THROTTLE` API spec.

## Final verification snapshot

- `npm run test:api`: **26 passed**, 0 skipped (backend specs split under `test/backend/`).
- `npm run test:ui`: **23 passed** (login, history export, audit log viewer, and compare view).
- `npm run security:precommit`: passed.
- Pending pre-merge check: run `npm run typecheck` and `npm run build` across the monorepo.
