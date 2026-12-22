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

- [ ] **Self-service password change:** Allow signed-in users to update their own password (verifying current password, incrementing `auth_version`, and revoking other sessions).
- [ ] **Drag-and-drop reordering with manual arrows:** Reorder collections and saved requests via drag-and-drop and up/down arrow buttons for manual ordering (`sort_order` is already in the schema).
- [ ] **Confirmation modals:** Replace native JS `alert`/`confirm` dialogs with lightweight, first-sight (non-scrolling) confirmation modals.
- [ ] **Smart save/update button state:** Disable Save and Update buttons when no changes were made and there is nothing to save.
- [ ] **JSON/TXT compare view:** Add a tab or button opening a dedicated compare page with two editors (left = reference, right = compared) that highlights differences visibly, plus Clear, Copy, Paste, and Compare buttons.
- [ ] **History export:** Export user's history with size/validation checks and explicit secret warnings. Use JSON or TXT format options.
- [ ] **Audit-log viewer UI (admin only):** Read-only, paginated view over `audit_events` for admins.
- [ ] **Enhanced login throttling:** Persist or harden throttling beyond the current in-memory `username + IP` limiter. Add a api test to assure the login throttling.
