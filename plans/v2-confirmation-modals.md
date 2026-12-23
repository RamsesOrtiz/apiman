# v2 Plan: Confirmation Modals

**Status:** Completed (2026-12-22 — manual check, `typecheck`, `build`, and `npm run test:ui` passed)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (frontend only)

## Goal

Replace all native browser `window.confirm` and `window.prompt` (and any `alert`) dialogs with lightweight, accessible, first-sight (non-scrolling) in-app modals styled consistently with the rest of `apiman`.

## Current State

In `client/src/App.tsx`, native browser dialogs are currently used in:
1. `addCollection` — `window.prompt('Collection name')`
2. `renameCollection` — `window.prompt('Collection name', current.name)`
3. `deleteSaved` — `window.confirm('Delete this saved request?')`
4. `deleteCollection` — `window.confirm('Delete this collection? Its saved requests will remain under Uncategorized.')`
5. `deleteHistory` — `window.confirm('Delete this history entry?')`
6. `clearHistory` — `window.confirm('Delete all saved request history on this computer?')`
7. `UsersDialog` delete user — `window.confirm('Delete ${user.username} and their saved data?')`

## Proposed Changes

### Frontend (`client/`)
- Create **`client/src/components/Modal.tsx`** (or keep small helpers in `client/src/`):
  - **`ConfirmModal`**
    - Props: `open`, `title`, `description`, `confirmLabel` (default `'Confirm'`), `cancelLabel` (default `'Cancel'`), `tone?: 'danger' | 'default'`, `busy?`, `onConfirm`, `onCancel`.
    - Compact layout (`max-w-sm`), centered over backdrop (`bg-black/65`), fits completely in view on 360×640 through 1440×900 with zero scrolling.
    - Uses `role="alertdialog"` for destructive actions (`tone="danger"`) or `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-describedby`.
    - Focus management: focuses Cancel (or Confirm for non-destructive) on open, closes on `Escape` and backdrop click, restores focus to the trigger element on close.
  - **`PromptModal`**
    - Props: `open`, `title`, `label`, `initialValue?`, `placeholder?`, `maxLength?`, `submitLabel`, `onSubmit`, `onCancel`.
    - Used to replace `window.prompt` for creating and renaming collections.
    - Validates trimmed non-empty value inline before submitting; supports `Enter` to submit and `Escape` to cancel.
- **`client/src/App.tsx`**
  - Add centralized modal state (`confirmDialog` and `promptDialog`) or promise-based hook so call sites stay concise.
  - Replace all 7 `window.confirm` / `window.prompt` usages listed above.
  - Make destructive button styles clearly distinct (rose styling matching existing delete controls).
  - Ensure `Escape` closes the topmost modal without closing an underlying dialog (e.g., deleting a user inside `UsersDialog` should only close the confirm modal, not `UsersDialog`).

## Accessibility & UX Checklist

- Non-scrolling on `360×640` mobile viewport.
- Clear heading, concise one-to-two sentence description, and explicit action verb on the confirm button (`Delete request`, `Clear history`, `Delete collection`, `Delete user`).
- Keyboard trap or focus restoration works cleanly with `Tab`, `Shift+Tab`, `Enter`, and `Escape`.
- Backdrop click cancels without side effects.

## Verification

- Search `client/src/` to verify zero remaining calls to `window.confirm`, `window.prompt`, or `window.alert`.
- **UI tests (`test/ui/`) / manual check:**
  - Trigger each confirmation/prompt action (create/rename/delete collection, delete saved request, delete/clear history, delete user inside Users modal).
  - Verify Cancel, backdrop click, and `Escape` leave data untouched and restore focus.
  - Verify `Escape` on nested user-delete modal does not close `UsersDialog`.
  - Check layout at `360×640` to confirm zero modal or document scrolling.
