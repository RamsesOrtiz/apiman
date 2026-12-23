# v2 Plan: Audit-Log Viewer UI (Admin Only)

**Status:** Completed (2026-12-22 — `npm run test:api`: `25 passed`, `npm run test:ui`: `22 passed`)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (`audit_events` table already exists; consider optional index on `created_at DESC` in a future migration if volume grows)

## Goal

Provide administrators with a read-only, paginated **Audit Log** viewer in the UI to inspect non-secret security and account events recorded in `audit_events`, with strict server-side admin-only RBAC.

## Current State

- `db/config/migrations/002_datetime_timestamps.sql` defines `audit_events`:
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`
  - `target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`
  - `action TEXT NOT NULL`
  - `details_json TEXT NOT NULL DEFAULT '{}'`
  - `created_at TEXT NOT NULL` (UTC ISO-8601)
- `server/src/index.ts` prunes `audit_events` older than 90 days in `removeExpiredSessions()`.
- `server/src/data-api.ts` already enforces `api.use('/admin/*', ...)` requiring `role === 'admin'` (`403` for regular users).
- No `/api/admin/audit` endpoint or UI viewer exists yet.

## Proposed Changes

### Backend (`server/`)
- **`server/src/data-api.ts`**
  - Add `GET /api/admin/audit` under the existing `/admin/*` admin-only middleware.
  - Query params (validated & clamped):
    - `page` (default `1`, integer `>= 1`) or cursor (`beforeId`)
    - `limit` (default `25`, clamped `1..100`)
    - `action` (optional exact filter, e.g. `auth.login_failed`, `user.created`, `user.deleted`, `user.password_reset`, `user.password_changed`, `history.exported`)
  - Join `users` twice (LEFT JOIN) for `actor_user_id` and `target_user_id` to return friendly `actorUsername` / `targetUsername` (falling back to `null` / `System` when deleted or null).
  - Order by `a.id DESC` (newest first).
  - Return paginated envelope:
    ```json
    {
      "items": [
        {
          "id": 42,
          "action": "auth.login_failed",
          "actorUserId": null,
          "actorUsername": null,
          "targetUserId": "...",
          "targetUsername": "alice",
          "details": {},
          "createdAt": "2026-12-22T17:00:00.000Z"
        }
      ],
      "page": 1,
      "limit": 25,
      "total": 42,
      "totalPages": 2
    }
    ```
  - Safely parse `details_json` (fallback to `{}` on parse error); never expose raw SQL errors.
  - Read-only: do **not** add `POST`, `PATCH`, or `DELETE` endpoints for `audit_events`.

### Frontend (`client/`)
- **`client/src/App.tsx`**
  - Add an **Audit log** menu item in the account menu under `userRole === 'admin'` (next to **Users**).
  - Create a read-only `AuditLogDialog` modal (similar dimensions/backdrop to `UsersDialog`, closes on `Escape` and backdrop click):
    - Action filter dropdown (`All events` + known action values).
    - Refresh button.
    - Clean responsive table/list: timestamp (formatted local date/time with UTC tooltip), action badge, actor, target, and compact JSON details summary.
    - Pagination controls: **Previous**, `Page X of Y (Z events)`, **Next**.
    - Empty state (`No audit events match this filter.`) and inline error state.
  - Never render any HTML from `details`; render strings via escaped React nodes only.

## Security Considerations

- Admin-only enforcement strictly on the server (`/api/admin/audit` behind `/admin/*` middleware returning `403` for non-admin users, `401` for unauthenticated).
- Read-only view — admins cannot edit or delete audit entries from the UI.
- Verify no writer ever places passwords, hashes, session IDs, tokens, or request bodies into `audit_events.details_json`.

## Verification

- **API tests (`test/backend/`):**
  - Unauthenticated request returns `401`.
  - Regular user (`role: 'user'`) receives `403`.
  - Admin receives `200` with paginated `{ items, page, limit, total, totalPages }`.
  - Verify `limit` clamping (`limit=500` clamped to `100`).
  - Verify `action` filter returns only matching rows.
  - Verify `actorUsername` and `targetUsername` resolve properly (and return `null` when deleted/system).
- **UI tests (`test/ui/`) / manual check:**
  - Verify **Audit log** menu item is hidden for regular users and visible for admins.
  - Open modal as admin, test action filter, pagination next/previous, and `Escape` close.
