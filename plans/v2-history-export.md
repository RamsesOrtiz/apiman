# v2 Plan: History Export

**Status:** Completed (2026-12-22 — `npm run test:api`: `24 passed`, `npm run test:ui`: `21 passed`)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (`request_history` already contains all exported fields)

## Goal

Allow signed-in users to export **their own** request history as **JSON** or **TXT**, with size/validation checks, explicit warnings about potentially sensitive data (tokens, cookies, API keys), and zero cross-user data leakage.

## Current State

- `server/src/data-api.ts` exposes:
  - `GET /api/history?limit=...` (summary list, capped at `historyLimit()`, default 100)
  - `GET /api/history/:id` (full entry including headers, body, and response)
  - `DELETE /api/history` and `DELETE /api/history/:id`
- `HistoryPanel` in `client/src/App.tsx` currently has a **Clear history** icon button and search filter.

## Proposed Changes

### Backend (`server/`)
- **`server/src/data-api.ts`**
  - Add `GET /api/history/export?format=json|txt` (placed **before** `GET /api/history/:id` so `export` is not treated as an `:id`!).
  - Authenticated via existing `createDataApi` middleware; strictly scoped to `WHERE user_id = ?` (`c.get('userId')`).
  - Validate `format`: allow only `'json'` or `'txt'` (default `'json'`); return `400` for any other value.
  - Size / safety caps:
    - Respect `historyLimit()` for max rows (up to 1000, default 100).
    - Enforce a maximum total export payload size (e.g., `10 MB` cap, configurable via env if desired); return `413` with a clear message if exceeded (never truncate silently without flagging).
  - Response headers:
    - `Cache-Control: no-store`
    - `X-Content-Type-Options: nosniff`
    - `Content-Type: application/json; charset=utf-8` (or `text/plain; charset=utf-8`)
    - `Content-Disposition: attachment; filename="apiman-history-YYYY-MM-DD.json"` (or `.txt`)
  - Format details:
    - **JSON:** structured envelope `{ exportedAt, version: 1, count, entries: [...] }` with method, url, headers, body, allowPrivateNetwork, response status/statusText/timeMs/sizeBytes/headers/body, responseBodyTruncated, createdAt.
    - **TXT:** clean human-readable sections separated by horizontal rules (`===`), showing timestamp, method, URL, status, timing, request headers/body, and response headers/body (noting when truncated).
  - Audit event: call `writeAudit('history.exported', userId, userId, { format, count })` (never log request bodies or headers).
  - Optional future safeguard: keep an explicit `redactSecrets` query option (`?redact=true`) as a stretch checkbox that masks `Authorization`, `Cookie`, `Set-Cookie`, and `X-API-Key` header values.

### Frontend (`client/`)
- **`client/src/App.tsx`** (`HistoryPanel`)
  - Add an **Export history** button (`Download` icon from `lucide-react`) next to **Clear history**, disabled when `total === 0`.
  - Clicking opens a compact confirmation modal (`ExportHistoryModal`, reusing the modal styling from [v2-confirmation-modals.md](v2-confirmation-modals.md)):
    - **Explicit secret warning banner** (`role="note"` / amber warning box): exported history may contain bearer tokens, API keys, cookies, or personal response data. Store the downloaded file safely and avoid committing or sharing it.
    - Format radio choice: **JSON** (structured, re-readable) or **TXT** (human-readable).
    - Optional checkbox (if implemented): `Redact sensitive headers (Authorization, Cookie, API keys)`.
    - **Export** button triggers `fetch('/api/history/export?format=...', { headers: { 'X-Apiman-Client': 'local-ui' } })`, creates a temporary object URL from the `Blob`, clicks a hidden download link, and immediately revokes the URL.
    - Show inline error message if export fails (e.g., `413` too large or network error).

## Security Considerations

- Strictly per-user (`WHERE user_id = ?`). Never expose another user's history.
- Explicit warning before download so users know headers/bodies are not encrypted in the exported file.
- `X-Content-Type-Options: nosniff` + `Content-Disposition: attachment` + `Cache-Control: no-store`.
- Audit log records only `{ format, count }`, never payload contents.

## Verification

- **API tests (`test/backend/`):**
  - Unauthenticated request returns `401`.
  - Invalid `?format=xml` returns `400`.
  - Valid `?format=json` and `?format=txt` return `200`, proper `Content-Type`, `Content-Disposition`, `Cache-Control: no-store`, and `X-Content-Type-Options: nosniff`.
  - User A's export contains only User A's history entries and none of User B's.
  - Route ordering test: `/api/history/export` is not swallowed by `/api/history/:id`.
  - Verify `audit_events` records `history.exported`.
- **UI tests / manual check:**
  - Button disabled when history is empty.
  - Modal displays the secret warning and format selector, fits without scrolling on mobile (`360×640`).
  - Both JSON and TXT downloads succeed and open cleanly.
