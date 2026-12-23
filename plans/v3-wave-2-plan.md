# apiman v3 — Wave 2 Plan (Refactor, UI Regression Specs & Web Token Decoder)

**Created:** 2026-12-23  
**Status:** Completed (2026-12-23 — `npm run test:ui`: `31 passed`; fixed nested-`Escape` bug caught by new regression spec)  
**Parent plan:** [v3-mvp-plan.md](v3-mvp-plan.md)  
**Schema impact:** None (zero DB migrations)

## Goal

Break the 1,833-line `client/src/App.tsx` into maintainable, focused modules; close the automated UI regression test gaps; and ship the client-side **Web Token (JWT Decoder)** page alongside **Workbench** and **Compare**.

---

## Item 6: Refactor `client/src/App.tsx`

### Current State
- `client/src/App.tsx` is **1,833 lines** containing state, API calls, keyboard shortcuts, `LoginScreen`, `HistoryPanel`, `SavedPanel`, `UsersDialog`, `KeyValueEditor`, `RequestBar`, `RequestPane`, `ResponsePane`, and shared types/helpers.
- Adding the Auth tab, cURL import, and Environments UI directly into `App.tsx` would push it well past 2,500 lines.

### Proposed Changes (behavior-preserving refactor)
Extract cleanly into focused modules:
- **`client/src/types.ts`** — `HttpMethod`, `RequestTab`, `ResponseTab`, `WorkView`, `PageView`, `KeyValueRow`, `ProxyResponse`, `HistoryItem`, `SavedSummary`, `SavedCollection`, `AdminUser`.
- **`client/src/utils/http.ts`** — `methods`, `methodStyles`, `DEFAULT_URL`, `prettyBody`, `formatSize`, `statusMeta`, `splitUrl`, `splitQuery`, `paramsFromUrl`, `urlWithParams`, `buildRequestFingerprint`, `readProxyResponse`, `isRecord`.
- **`client/src/components/ui.tsx`** — `IconButton`, `TabList`, `PrivateNetworkControl`, `KeyValueEditor`.
- **`client/src/components/LoginScreen.tsx`** — `LoginScreen`.
- **`client/src/components/UsersDialog.tsx`** — `UsersDialog` (keeping self-delete guard and nested `ConfirmModal`).
- **`client/src/components/Sidebar.tsx`** — `RailTabs`, `HistoryPanel`, `SavedPanel`.
- **`client/src/components/ResponsePane.tsx`** — `ResponseMeta`, response tabs, Copy/Download/Compare/Clear toolbar, empty/loading/error states.
- **`client/src/App.tsx`** — orchestrates state, keyboard shortcuts, header navigation, workbench layout, and modals (~400–500 lines target).

### Verification
- Run `npm run test:ui` (all existing specs must pass unchanged).
- Run `npm run typecheck` and `npm run build` (strict TypeScript, zero `any`).

---

## Item 7: Expand Playwright UI Regression Specs

### Current State
- `test/ui/` has strong specs for `login` (19 scenarios), `history-export`, `audit-log-viewer`, and `compare-view`.
- No automated UI specs yet for: Saved CRUD/reordering, `UsersDialog` self-delete guard, `ChangePasswordDialog`, smart Save/Update states, body-editor clear lag regression, or `360×640` mobile workbench layout.

### Proposed Changes
Add focused specs under `test/ui/`:
- **`test/ui/saved/saved-requests.spec.ts`** — create collection, save request, rename collection, move request, up/down arrow reorder (persists after reload), delete request & collection via `ConfirmModal`.
- **`test/ui/workbench/smart-save-state.spec.ts`** — Save disabled on untouched default, enabled on edit, transitions to disabled Update after save, re-enables with amber dot on change, disables on revert, enables on history restore, disables on empty URL.
- **`test/ui/workbench/mobile-workbench.spec.ts`** — `360×640` viewport check asserting Request/Response switcher, sidebar drawer, and zero horizontal document overflow.
- **`test/ui/admin/users-self-delete.spec.ts`** — open **Users** dialog as admin, verify `You` badge, verify own **Delete** button is `aria-disabled="true"` with tooltip and does not open confirm modal, verify Escape inside nested delete modal for another user leaves `UsersDialog` open.
- **`test/ui/account/change-password.spec.ts`** — validation errors (mismatch, short), wrong current password (`401`), valid change succeeds and clears password fields.

### Verification
- Run `npm run test:ui` (all existing + new specs pass with zero flakiness).

---

## Item 8: Web Token (JWT Decoder) Page

### Current State
- Header nav has `Workbench` | `Compare` switcher (`pageView: 'workbench' | 'compare'`).
- No built-in JWT decoder exists; developers currently have to leave `apiman` or paste tokens into external sites.

### Proposed Changes
- **`client/src/utils/jwt.ts`** (pure client-side utility, zero dependencies):
  - `decodeJwt(raw: string)` → `{ ok: true; header: Record<string, unknown>; payload: Record<string, unknown>; signature: string; headerJson: string; payloadJson: string; claims: { exp?; iat?; nbf? } } | { ok: false; error: string }`.
  - Strips optional leading `Bearer ` prefix (case-insensitive) for paste convenience.
  - Validates 3 dot-separated Base64URL parts (`header.payload.signature`).
  - Decodes Base64URL safely (`-` → `+`, `_` → `/`, padding restored, UTF-8 decoded via `TextDecoder` so non-ASCII claims work cleanly).
  - Evaluates `exp` / `iat` / `nbf` numeric Unix-second claims into formatted local/UTC strings and status (`valid` | `expired` | `not-yet-valid` | `none`).
- **`client/src/components/WebTokenView.tsx`:**
  - Compact token input panel with **Paste**, **Copy**, and **Clear** buttons (live decode on input change + clear inline error on malformed token).
  - Prominent non-alarming amber notice badge: **`Decoded only — signature NOT verified`**.
  - Timing status badge when `exp`/`nbf` exist (e.g., `Expired`, `Valid until ...`, `Not valid before ...`).
  - Two responsive read-only CodeMirror 6 JSON panes (`grid-cols-1 lg:grid-cols-2`):
    - **Decoded Header** (with **Copy** button)
    - **Decoded Payload** (with **Copy** button)
  - Optional metadata strip displaying signature presence (truncated preview + byte length) and `alg` / `typ` badges.
- **`client/src/App.tsx`:**
  - Extend `PageView` to `'workbench' | 'compare' | 'webtoken'`.
  - Add **Web Token** button after **Compare** in the header `<nav>` (`Workbench` / `Compare` / `Web Token`), keeping Workbench mounted so active state is never lost.
  - Keep header responsive at `360px` (allow compact padding / horizontal scroll on `<nav>` so nothing clips or causes document overflow).

### Security Considerations
- **100% client-side:** never send tokens to `/api/*` and never store them in `localStorage`, `sessionStorage`, SQLite, or history.
- **Explicit non-verification warning:** always show `"Decoded only — signature NOT verified"` so users never treat decoding as trust verification.
- Render all decoded values through CodeMirror / escaped React nodes (zero XSS sinks).

### Verification
- **`test/ui/webtoken/web-token-decoder.spec.ts`:**
  - Switch to **Web Token**, paste a valid JWT (and with `Bearer ` prefix), assert **Decoded Header** and **Decoded Payload** JSON match, assert `"signature NOT verified"` warning is visible, assert `exp` badge shows `Expired` for a past timestamp.
  - Paste a malformed token → shows clear inline error without crashing.
  - Test **Clear**, verify zero network requests sent to backend, and verify Workbench URL state is preserved on returning.
  - Verify `360×640` mobile header fits cleanly without document overflow.
- Run `npm run test:ui`.
