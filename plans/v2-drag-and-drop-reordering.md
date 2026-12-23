# v2 Plan: Drag-and-Drop Reordering with Manual Arrows

**Status:** Completed (2026-12-22 — `REORDER-01` API test and manual UI DnD/arrow check confirmed complete)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (`collections.sort_order` and `saved_requests.sort_order` already exist and are indexed)

## Goal

Let users reorder collections and saved requests within the **Saved** sidebar tab using both drag-and-drop and accessible up/down arrow buttons, persisting order changes via the existing SQLite `sort_order` columns.

## Current State

- `db/config/migrations/002_datetime_timestamps.sql` already includes `sort_order INTEGER NOT NULL DEFAULT 0` on `collections` and `saved_requests`, with indexes `collections_order_idx` and `saved_requests_order_idx`.
- `GET /api/workspaces/:id/tree` in `server/src/data-api.ts` already sorts by `ORDER BY sort_order, name` and returns `sortOrder` on both collections and requests.
- `PATCH /api/collections/:id` already accepts `sortOrder`.
- `PATCH /api/requests/:id` does **not** yet accept `sortOrder`.
- `SavedPanel` in `client/src/App.tsx` renders collections and requests with Rename/Delete/Move/Delete controls, but no reordering controls.

## Proposed Changes

### Backend (`server/`)
- **`server/src/data-api.ts`**
  - Update `PATCH /api/requests/:id` to accept optional `sortOrder` (integer) alongside existing fields.
  - Add batch reorder endpoints (atomic transactions, prevents partial states and `N` round-trips):
    - `POST /api/workspaces/:id/collections/reorder` — body `{ orderedIds: string[] }`. Verify workspace ownership, verify all IDs belong to the workspace, and assign `sort_order = index` inside a transaction.
    - `POST /api/workspaces/:id/requests/reorder` — body `{ collectionId: string | null, orderedIds: string[] }`. Verify workspace ownership, verify `collectionId` (if non-null) belongs to the workspace, verify all request IDs belong to the workspace, update `collection_id` and `sort_order = index` inside a transaction.
  - Note: Keep `sortOrder` support on individual `PATCH` endpoints for backwards compatibility.
  - Return `404` for any cross-user or missing workspace/collection/request IDs; `400` for invalid payloads or duplicate IDs.

### Frontend (`client/`)
- **`client/src/App.tsx`** (`SavedPanel` & handlers)
  - Update `SavedCollection` and `SavedSummary` types to include `sortOrder: number`.
  - Add **Move up** / **Move down** icon buttons (`ArrowUp` / `ArrowDown` or `ChevronUp` / `ChevronDown` from `lucide-react`) on:
    - Each collection header (disabled at first/last position).
    - Each saved request row within its collection (disabled at first/last position).
  - Add HTML5 Drag-and-Drop (no new dependency needed):
    - Drag handle (`GripVertical`) on collections and saved requests.
    - Reorder collections by dragging over another collection header.
    - Reorder saved requests within the same collection or move across collections (including `Uncategorized`) by dropping onto another request row or collection header.
    - Show clear visual drop indicator (`border-t` / highlight ring) during dragover.
  - Optimistically update local state order, call the batch reorder endpoint, and reload/rollback on error with a clear `requestError` message.
  - Ensure full keyboard accessibility: arrow buttons are focusable with descriptive `aria-label`s (e.g., `Move collection Auth up`, `Move request Get users down`).

## Verification

- **API tests (`test/backend/`):**
  - Reorder collections and verify `GET /api/workspaces/:id/tree` returns the new order across reloads.
  - Reorder saved requests within a collection and move a request across collections via reorder endpoint.
  - Verify cross-user workspace/collection/request IDs return `404` and invalid payloads return `400`.
- **UI tests / manual check:**
  - Test up/down arrow buttons at top, middle, and bottom boundaries (disabled state).
  - Test drag-and-drop reorder and persistence after page reload.
