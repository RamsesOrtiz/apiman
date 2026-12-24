# apiman v4 MVP plan

**Created:** 2026-12-23
**Completed:** 2026-12-23
**Status:** Completed (all 9/9 items across Waves 1–4 plus admin UX polish and parallel UI workers implemented; detailed execution plan files removed)
**Branch:** `v4-mvp`
**Progress index:** [PROGRESS.md](PROGRESS.md)

## Purpose

Track the completed v4 MVP scope for `apiman` on branch `v4-mvp`. The two completed execution plan files (`v4-waves-1-3-plan.md` and `v4-wave-4-feature-access-plan.md`) were removed on 2026-12-23 after implementation and verification, mirroring the v2/v3 cleanup.

## Owner Scope Decisions

- **Dependency added:** `@codemirror/search` (`^6.7.3`) in `client/package.json` for Find & Replace across CodeMirror editors (0 high/critical vulnerabilities).
- **Schema migration:** `006_user_feature_access.sql` (normalized `user_feature_access` table backfilling `workbench`, `compare`, and `webtoken` for all existing users; extensible via `server/src/features.ts` registry).
- **Out of v4 (future stretch):** Multi-tab Request Workbench, `{{var}}` autocomplete/preview tooltip, multiple workspaces per user, request notes/description field, and cURL export from Saved/History rows.

## Completed v4 Features (9/9)

### Wave 1 — Quick Wins & Find/Replace
- [x] **Find & Replace buttons for text fields:** Added `@codemirror/search` and `client/src/utils/editorSearch.ts`; dark-theme search panel + `.cm-readonly` CSS rule hiding Replace controls on read-only editors. Wired **Find**/**Replace** on editable editors (`RequestEditorPane` Body, `CompareView` Left/Right) and read-only **Find** on `ResponsePane` Body and `WebTokenView` Decoded Payload.
- [x] **Disabled Params/Headers row class fix:** Added missing space before `kv-disabled` in `client/src/components/ui.tsx`.
- [x] **`README.md` sync:** Updated documentation from v2 / schema v3 to current release state.

### Wave 2 — Core Workbench UX & Editor Polish
- [x] **Unsaved-changes guard:** Prompts via `ConfirmModal` before discarding dirty edits on **New request**, saved request click, or history click.
- [x] **Duplicate saved request:** Added `POST /api/requests/:id/duplicate` (`server/src/routes/saved.ts`), `duplicateSaved` (`useSavedRequests.ts`), and row Duplicate button (`Sidebar.tsx`).
- [x] **Word Wrap & Pretty/Raw toggles:** Added `EditorView.lineWrapping` toggles on Request/Response body editors, **Raw / Pretty** toggle, and JSON-aware syntax highlighting in `ResponsePane.tsx`.

### Wave 3 — Portability & Productivity
- [x] **Saved Collections JSON Export & Import:** Added `GET /api/workspaces/:id/export` (redacted by default, bounded byte cap) and `POST /api/workspaces/:id/import` (`bodyLimit`, strict validation, transactional insert) in `server/src/routes/saved.ts`, plus `CollectionsTransferModal.tsx`.
- [x] **Duplicate environment:** Added `POST /api/environments/:id/duplicate` (`server/src/routes/environments.ts` — copies non-secrets, clears secret values, sets `is_active=0`) and Duplicate button in `EnvironmentsDialog.tsx`.

### Wave 4 — Feature Access Management (SQLite schema v6)
- [x] **Admin Feature Access:** Added `006_user_feature_access.sql`, `server/src/features.ts` (`FEATURE_CATALOG`), `requireFeature('workbench')` on `/api/execute` and workbench data routes, `GET /api/admin/features`, `PUT /api/admin/users/:id/features` (self/admin `409` guard, `auth_version` bump + session revocation on downgrade), `FeatureAccessDialog.tsx`, dynamic `PAGE_TABS` filtering, zero-feature empty state, and `user.features_updated` audit logging.

## Post-Wave Polish & Test Infrastructure (2026-12-23)

- [x] **Admin password-reset confirmation & Filter buttons:** `UsersDialog.mutate()` returns a boolean so reset/create success banners appear only on success; added toggleable **Filter** button & search bar (name, `@username`, role) with clear button and empty state to both `UsersDialog.tsx` and `FeatureAccessDialog.tsx`.
- [x] **Export history error diagnosability:** Included HTTP status code on non-JSON failure responses in `ExportHistoryModal.tsx`.
- [x] **Parallel UI workers (zero app/UI changes):** Forwarded extra CLI flags in `test/run-playwright.mjs`, moved default `workers: 1` to top-level `playwright.config.ts`, added per-worker admin accounts (`uiadmin-w<N>`) via `getWorkerAdmin()` in `test/ui/support.ts`, and scoped `users-self-delete.spec.ts` to the active worker's admin row.

## Final Verification Snapshot

- `npm --prefix client audit --audit-level=high`: **0 vulnerabilities**.
- `npm run security:precommit`: **passed**.
- `npm run test:api`: **34 passed** (includes `v4-portability.spec.ts` and `feature-access.spec.ts`).
- `npm run test:ui -- --workers=3`: **36 passed (`38.6s`)** (includes `find-replace-and-wrap.spec.ts`, `feature-access.spec.ts`, and `users-filter-and-reset.spec.ts`).
- Pre-merge owner check: run monorepo `npm run typecheck` and `npm run build` before opening/merging the PR from `v4-mvp` → `main`.
