# v2 Plan: JSON/TXT Compare View

**Status:** Completed (2026-12-22 — `npm run test:ui`: `23 passed`, including `compare-view.spec.ts`)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** None (client-side only; no server or DB persistence required)

## Goal

Add a dedicated **Compare** view accessible from a button/tab in the workbench top bar (or main view switcher) with two side-by-side editors — **Left (Reference)** and **Right (Compared)** — that visibly highlights differences between JSON or plain TXT payloads, plus **Clear**, **Copy**, **Paste**, and **Compare** controls.

## Current State

- `client/src/App.tsx` currently renders a single top-level workbench view (`Request` and `Response` panels).
- CodeMirror 6 (`@uiw/react-codemirror`, `@codemirror/lang-json`, `@codemirror/commands`) is already installed in `client/package.json`.
- No diff library or compare view exists yet.

## Proposed Changes

### Frontend (`client/`)
- **View switching (`client/src/App.tsx`):**
  - Add a compact segmented switcher or button in the header (`Workbench` | `Compare`) so the user can jump to Compare without losing their in-progress request/response state (keep Workbench state mounted or preserved in React state).
  - Optional convenience action: a **Compare response** button in the Response panel header that sends the current response body to the Left or Right editor and switches to Compare.
- **New component: `client/src/components/CompareView.tsx`:**
  - **Mode toggle:** `JSON` / `TXT` (auto-formats valid JSON with `JSON.stringify(obj, null, 2)` when **Compare** is clicked in JSON mode; shows non-blocking inline warning if either side has invalid JSON and falls back to raw text comparison).
  - **Two editors** (responsive: side-by-side `grid-cols-2` on desktop `lg+`, stacked or tabbed on narrow mobile viewports so zero horizontal overflow):
    - **Left pane — Reference**
    - **Right pane — Compared**
    - Toolbar per pane: **Paste** (`navigator.clipboard.readText()` with graceful fallback error notice if clipboard permission is denied), **Copy** (`navigator.clipboard.writeText()` with brief `Copied` feedback), and **Clear**.
  - **Primary Compare bar:**
    - **Compare** button: computes diff between Left and Right.
    - **Clear both** button: resets both editors and diff highlights.
    - Optional summary badge: e.g., `3 added · 2 removed · 1 unchanged` or `No differences found`.
  - **Diff engine & highlighting:**
    - Zero-dependency or minimal pure-TS line diff (Myers/LCS line-based diff algorithm implemented cleanly in `client/src/utils/diff.ts` — avoids adding heavy third-party packages; alternatively evaluate `diff` if needed).
    - In **JSON** mode, canonicalize before diffing: pretty-print with 2-space indent (and optional "Sort object keys" toggle so key-order noise doesn't drown real value changes).
    - Add a "Format button" to provide a JSON valid format for a good visibility (Both sides).
    - Highlight differences visibly:
      - Added lines (Right): subtle emerald/green background + `+` gutter marker.
      - Removed lines (Left): subtle rose/red background + `-` gutter marker.
      - Unchanged lines: neutral dark background.
    - Use CodeMirror 6 `Decoration` / line-highlight extension (or a clean read-only diff output view toggled upon clicking **Compare**, with an **Edit** button to return to editable inputs).
    - Never use `dangerouslySetInnerHTML` or `innerHTML` — render all diff lines as escaped React text nodes or CodeMirror decorations (per `security-gate`).

## Security & Performance Notes

- Purely client-side; payloads are never sent to the backend or stored in `localStorage`/`sessionStorage`(Show a message to the user).
- Guard against huge inputs (e.g., warn above `2 MB` or skip expensive quadratic diff if line count exceeds a safe threshold like `10,000` lines).
- Zero XSS sinks.

## Verification

- **Unit/manual checks:**
  - Compare identical JSON and TXT inputs → shows `No differences found`.
  - Compare JSON with different formatting / whitespace (and optional key order) → highlights only real content differences.
  - Compare invalid JSON in JSON mode → shows clear inline notice without crashing.
  - Test **Paste**, **Copy**, **Clear** (per pane and both), and **Compare** buttons.
  - Verify switching between **Workbench** and **Compare** preserves the current request and response.
  - Verify layout at desktop (`1280×720+`) and mobile (`390×844` / `360×640`) with zero document overflow.
