# v2 Plan: Self-Service Password Change

**Status:** Completed (2026-12-22 — `AUTH-PW-01` API test and manual UI check confirmed complete)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (`users.password_hash`, `users.auth_version`, and `sessions` already exist)

## Goal

Allow any signed-in user (`admin` or `user`) to change their own password from the account menu, verifying their current password first, incrementing `auth_version`, revoking all *other* sessions (keeping the current session active), and recording a non-secret audit event.

## Current State

- `server/src/data-api.ts` only provides admin password reset: `POST /api/admin/users/:id/password` (deletes all sessions and increments `auth_version`).
- `server/src/passwords.ts` provides `hashPassword` and `verifyPassword` using `scrypt`.
- `server/src/auth.ts` provides `getUserByUsername`, `getUserById`, and `writeAudit`.
- `client/src/App.tsx` renders the account menu (`Account menu for ${displayName}`) with `Users` (admin only) and `Log out`.

## Proposed Changes

### Backend (`server/`)
- **`server/src/data-api.ts`**
  - Add `POST /api/account/password` (authenticated via bearer or cookie session, `bodyLimit` 16 KB, same local-UI origin check already enforced by `createDataApi`).
  - Validate body: `currentPassword` (non-empty string) and `newPassword` (string, length `8–256`).
  - Look up full user row including `password_hash` (by `c.get('userId')`).
  - Verify `currentPassword` with `verifyPassword`; return `401` (`Current password is incorrect.`) on mismatch.
  - Reject if `newPassword === currentPassword` with `400` (`New password must be different from the current password.`).
  - Hash `newPassword` with `hashPassword`.
  - In a `db.transaction(...).immediate()`:
    - Update `users` (`password_hash`, `auth_version = auth_version + 1`, `updated_at = now`).
    - Revoke other sessions: if authenticated via cookie session, delete `sessions` where `user_id = ? AND id != ?` (current session's SHA-256 hash); if authenticated via bearer token, delete all `sessions` for that user.
    - Call `writeAudit('user.password_changed', userId, userId)` (never log passwords or hashes).
  - Return `200 { ok: true }` with `Cache-Control: no-store`.
  - Note: Existing bearer tokens are automatically invalidated because `auth_version` increments.

### Frontend (`client/`)
- **`client/src/App.tsx`**
  - Add a **Change password** menu item inside the account menu (visible to both `admin` and `user` roles).
  - Create a lightweight `ChangePasswordDialog` modal (closes on `Escape` and backdrop click, matching `UsersDialog` styling).
  - Fields: `Current password`, `New password` (`minLength={8}`, `maxLength={256}`), `Confirm new password` (client-side match validation). Use `autoComplete="current-password"` / `"new-password"`.
  - Show inline `role="alert"` error on mismatch/failure; clear sensitive password state on close and submit success; show a brief confirmation message (`Password updated. Other sessions have been signed out.`).
  - Never persist passwords in React global state beyond the open modal or in web storage.

## Security Considerations

- Rate/brute-force awareness: reuse or link with the login throttling mechanism in [v2-enhanced-login-throttling.md](v2-enhanced-login-throttling.md) so wrong `currentPassword` guesses cannot be spammed indefinitely.
- Never return `password_hash`, raw session IDs, or SQLite error details.
- Never log passwords in `audit_events`.
- Ensure the current session remains valid only for the caller's session cookie; all other cookies and bearer tokens are invalidated immediately.

## Verification

- **API tests (`test/backend/`):**
  - Reject unauthenticated request (`401`).
  - Reject wrong `currentPassword` (`401`).
  - Reject short or identical `newPassword` (`400`).
  - Succeed with valid `currentPassword` (`200`), verify old password fails login, new password succeeds login, prior bearer token fails (`401` due to `auth_version`), and second session is revoked while the caller's session remains active.
  - Verify `audit_events` logs `user.password_changed` with no password material.
- **UI tests (`test/ui/`):**
  - Open **Change password** from account menu, validate mismatch/short password errors, submit valid change, verify confirmation state and inputs are cleared.
