# v2 Plan: Smart Save/Update Button State

**Status:** Completed (2026-12-22 — manual check and UI tests passed)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (frontend only)

## Goal

Disable the **Save** and **Update** button in the request toolbar whenever there are no unsaved changes or nothing meaningful to save, and ensure `Ctrl/⌘+S` respects the same guard so accidental no-op requests are avoided.

## Current State

In `client/src/App.tsx`:
- Toolbar button:
  - Label is `Update` when `loadedSavedRequestId` is set, otherwise `Save`.
  - Already computes `requestFingerprint()` from `{ method, url, headers, body, allowPrivateNetwork }`.
  - Already shows an amber dot when `loadedSavedRequestId && loadedSavedSnapshot !== requestFingerprint()`.
  - However, the button is **never disabled** — clicking `Update` when nothing changed still sends a `PATCH`, and clicking `Save` with an empty URL still attempts to `POST`.
  - `Ctrl/⌘+S` (`saveRef.current`) calls `saveRequest()` unconditionally.
- Also note: `startNewRequest()` resets `loadedSavedRequestId`, `loadedSavedName`, and `loadedSavedSnapshot` cleanly, and restores `DEFAULT_URL` (`https://httpbin.org/get`) with `defaultHeaders()`.

## Proposed Changes

### Frontend (`client/`)
- **`client/src/App.tsx`**
  - Define a clear `canSave` derived boolean:
    - **When updating an existing saved request (`loadedSavedRequestId !== null`):**
      - Dirty check: `isDirty = loadedSavedSnapshot !== requestFingerprint()`.
      - Must have a non-empty trimmed URL (`url.trim().length > 0`).
      - `canSave = isDirty && hasUrl && !saveBusy`.
    - **When saving a new request (`loadedSavedRequestId === null`):**
      - Must have a non-empty trimmed URL (`url.trim().length > 0`).
      - Optionally track a `freshRequestSnapshot` for a pristine untouched default request? Let's decide explicitly:
        - **Recommended:** Disable `Save` only when `!url.trim()` OR when the request matches the untouched initial/new-request state (Wait: users may occasionally want to save a modified or custom URL right away, and disabling a brand-new `https://httpbin.org/get` default until edited prevents accidental saves of the placeholder template).
        - Track `baselineSnapshot` set on initial mount and on `startNewRequest()`. For an unsaved request, disable `Save` when `!url.trim()` or when `requestFingerprint() === baselineSnapshot`.
        - For a loaded history entry (`selectedHistoryId !== null && !loadedSavedRequestId`), allow `Save` as long as `url.trim().length > 0` (since a user often restores from history specifically to save it).
  - Normalize fingerprint comparison cleanly:
    - Ignore trailing/whitespace-only differences? No, preserve exact body/URL/header values so intentional whitespace edits can be saved.
    - Keep `allowPrivateNetwork`, `method`, `url`, `headers` (`key`, `value`, `enabled`), and `body` in `requestFingerprint()`.
  - Add `saveBusy` state to prevent double-submit while `POST`/`PATCH` is in flight.
  - Guard `saveRequest()` early: `if (!canSave) return;` so both button click and `Ctrl/⌘+S` skip no-op saves.
  - Visual polish:
    - Style `disabled` state on `.secondary-button` clearly (muted opacity, `cursor-not-allowed`).
    - Update `title` / tooltip dynamically:
      - When disabled on Update: `'No unsaved changes'`
      - When disabled on Save: `'Enter or modify a request to save'`
      - When enabled: `'Save request (Ctrl+S)'` / `'Update request (Ctrl+S)'` (or `⌘+S` on Mac).
    - Keep the amber unsaved dot visible whenever `loadedSavedRequestId && isDirty`.

## Verification

- **UI tests (`test/ui/`) / manual check:**
  - On initial load / after **New request**: `Save` button is disabled and `Ctrl/⌘+S` does not trigger a `POST`.
  - Editing URL, method, header, param, body, or private-network toggle enables `Save`.
  - Saving a request transitions button to `Update` and **disables** it (no amber dot).
  - Changing any field enables `Update` and shows the amber dot; reverting the field disables `Update` again and hides the dot.
  - Restoring a history entry enables `Save` so it can be promoted to a saved request directly.
  - Clicking `Update` after clearing URL keeps `Update` disabled (cannot save empty URL).
