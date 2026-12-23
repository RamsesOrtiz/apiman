# v2 Plan: Block Self-Deletion in Users Dialog

**Status:** Completed (2026-12-22 — manual check, `RBAC-02` API test, and UI tests passed)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (server already enforces `409` on self-delete)

## Goal

Prevent the currently signed-in administrator from clicking **Delete** on their own account in the **Users** dialog by disabling the button and showing a clear tooltip explaining why.

## Current State

- **Server (`server/src/data-api.ts`):** `DELETE /api/admin/users/:id` already blocks self-deletion with `409` (`You cannot delete your own account.`), and `PATCH /api/admin/users/:id` already blocks self-demotion/disabling with `409`.
- **Session response (`server/src/index.ts`):** `GET /api/auth/session` already returns `user: { id, username, displayName, role }`.
- **Client (`client/src/App.tsx`):**
  - Only stores `userRole` from `/api/auth/session`, ignoring `user.id`.
  - `UsersDialog` renders an enabled **Delete** button for every row, including the signed-in admin's own profile (relying solely on the backend `409` error after confirmation).

## Proposed Changes

### Frontend (`client/`)
- **`client/src/App.tsx`**
  - Store `currentUserId` (`string | null`) from `payload.user?.id` in the session check, and reset it to `null` on sign-out.
  - Pass `currentUserId` as a prop to `UsersDialog`.
  - In `UsersDialog`, compute `isSelf = currentUserId !== null && user.id === currentUserId`.
  - When `isSelf` is true:
    - Disable the **Delete** button (`disabled={isSelf}`).
    - Add clear tooltip / accessible explanation using the existing `.has-tip` / `.tip` pattern (hover + keyboard focus) and `aria-describedby` / `title`:
      - Message: `"You can't delete the account you're currently signed in with."`
    - Also guard the `onClick` handler (`if (isSelf) return;`) as defense-in-depth.
    - Keep the disabled button styled visibly muted (`opacity-45 cursor-not-allowed no-underline`) and keep the server-side `409` check untouched.

## Note on Tooltip Focus & Disabled Buttons

Native `disabled` `<button>` elements do not receive keyboard focus or hover events reliably across all browsers. Wrapping the disabled button in a `<span className="has-tip inline-flex" tabIndex={0}>` (or using `aria-disabled="true"` with an inert click handler + `.has-tip`) ensures the tooltip appears on both mouse hover and keyboard focus!
Using `aria-disabled={isSelf || undefined}` + ignoring clicks inside `onClick` keeps the button keyboard-focusable so keyboard/screen-reader users can still discover the explanation via tooltip and `aria-describedby`.

## Verification

- `npm run test:api` passes (`21 passed`), including dedicated `RBAC-02` verifying both:
  - A signed-in secondary admin cannot delete themselves even when another active admin exists (`409`, `'You cannot delete your own account.'`).
  - A signed-in regular user cannot delete themselves via `DELETE /api/admin/users/:id` (`403`).
- `npm run test:ui` passes (`20 passed`).
- Manual check: open **Users** dialog as admin, hover and Tab to your own row's **Delete** button — confirm it looks disabled, shows the tooltip (`"You can't delete the account you're currently signed in with."`), and cannot open the delete confirmation modal.
- Confirm other users' **Delete** buttons remain enabled and open the confirmation modal as before.
- Confirm server-side `DELETE /api/admin/users/:id` still returns `409` when called directly for the signed-in user.
