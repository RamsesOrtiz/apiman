# Dark / Light Mode Plan (`feat/theme-toggle`)

**Created:** 2026-12-29
**Status:** Completed (2026-12-29) — verified (`theme.spec.ts` `1 passed`, `theme-toggle.spec.ts` `1 passed`, `security:precommit` passed).
**Branch:** `feat/theme-toggle` (branched from `main` `6774a01`, PR #11 `v9-mvp` merged)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:** Option A (recommended): Migration `017_user_theme.sql` adding `theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system'))` to `users` (persisted server-side per user, zero `localStorage` data storage per `AGENTS.md`).
**New dependencies:** None.

## Goal

Add a crisp, accessible **Dark / Light / System** theme switcher so users can comfortably work in either dark or light mode across every view, modal, SVG chart, and CodeMirror editor — with WCAG AA contrast, zero flash of wrong theme after login, and server-side persistence per user account.

## Current State (Verified)

- **`client/src/index.css`** already defines root dark tokens (`--bg`, `--surface`, `--surface-raised`, `--surface-inset`, `--border`, `--border-strong`, `--text`, `--text-muted`, `--placeholder`, `--accent`, `--accent-hover`, `--accent-soft`, `--focus`) and `color-scheme: dark`, plus component classes (`.topbar`, `.sidebar`, `.panel`, `.menu`, `.form-input`, `.cm-readonly`).
- **9 CodeMirror instances** across 7 components hardcode `theme="dark"`:
  - `CompareView.tsx`, `RequestEditorPane.tsx`, `ResponsePane.tsx`, `SoapXmlView.tsx` (×2), `WebTokenView.tsx` (×2), `MockEditorPane.tsx`, `RunnerResultsPane.tsx`.
- **Hardcoded dark Tailwind utilities** across `client/src/`:
  - `403` occurrences of `text-slate-[1-4]00` / `text-white`
  - `172` occurrences of `bg-white/*`, `border-white/*`, `divide-white/*`, `bg-slate-[789]00`, `bg-black/*`
  - `28` occurrences of `<option className="bg-slate-900">`
- **SVG charts & Docs colors:** `TimelineChart.tsx`, `MonitorTimelineChart.tsx`, and `docStyles.ts` (`TEXT_COLOR_OPTIONS`) use dark-surface hues (e.g. `text-sky-300`, `text-slate-100`).
- **Storage constraint (`AGENTS.md`):** Persist preferences on the **server only** (never store user state in `localStorage`/`sessionStorage`).

## Recommended Architecture & Rollout (Waves)

### Wave 1 — Theme Foundation, Server Preference & Toggle UI (`S`–`M`)
- **Migration `017_user_theme.sql`:**
  - `ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system'));`
- **Backend (`server/src/session.ts` / `index.ts` / `data-api.ts`):**
  - Include `theme` in `GET /api/auth/session` response (`user.theme`).
  - Add `PATCH /api/account/theme` (authenticated, CSRF/Origin protected, strict allowlist `dark | light | system`).
  - Audit event: optional (skip to avoid noisy logs on preference toggles).
- **Frontend (`client/src/hooks/useTheme.ts` + `client/src/index.css`):**
  - Apply `data-theme="light" | "dark"` on `document.documentElement` (when `'system'`, follow `window.matchMedia('(prefers-color-scheme: light)')` live).
  - Define `[data-theme="light"]` token block in `client/src/index.css`: crisp neutral palette (`--bg: #f1f5f9`, `--surface: #ffffff`, `--surface-raised: #f8fafc`, `--surface-inset: #f8fafc`, `--text: #0f172a`, `--text-muted: #475569`, `--border: rgba(15, 23, 42, .12)`, `color-scheme: light`), plus light overrides for `.topbar`, `.sidebar`, `.drawer`, `.menu`, `.form-input`, CodeMirror `.cm-editor`, `.cm-readonly`, `.cm-search`, and scrollbars.
  - **Toggle control:** compact **Sun / Moon / Monitor** segmented button inside the **Account menu** (keeps the crowded top nav bar clean on `360px` mobile!) + optional quick icon toggle next to the account avatar.

### Wave 2 — Dynamic CodeMirror Theme & Hardcoded Light-Mode Overrides (`M`)
- Pass `editorTheme: 'dark' | 'light'` via a tiny `ThemeContext` (`useThemeContext()`) so all **9 CodeMirror instances** switch cleanly with zero prop drilling across views.
- Add scoped `[data-theme="light"]` CSS compatibility rules for dark-first utility classes (`text-slate-100..400`, `bg-slate-700..900`, `border-white/*`, `bg-white/*`, `divide-white/*`, `select option`), keeping **colored badges/buttons** (`bg-sky-500/15`, `text-white` on `.send-button` / `.bg-rose-500`) readable with verified WCAG AA contrast.
- Update **`docStyles.ts`** so light-mode `Docs` text colors use darker accessible hues (reusing the print-safe palette!).
- Update **`TimelineChart.tsx`** & **`MonitorTimelineChart.tsx`** axis ticks, gridlines, and stroke contrast for light backgrounds.

### Wave 3 — Verification, Accessibility & Docs (`S`)
- **API test (`test/backend/auth.spec.ts` or new `theme.spec.ts`):** `PATCH /api/account/theme` persists across session refresh, rejects invalid values (`400`), requires auth (`401`).
- **UI test (`test/ui/account/theme-toggle.spec.ts`):** toggle **Dark → Light → System**, verify `data-theme="light"` on `<html>`, verify reload persists from server, verify contrast/legibility spot-checks on **Workbench**, **Docs**, **SOAP / XML**, and **Monitors**, plus `360×640` mobile check.
- Update `ARCHITECTURE.md`, `README.md`, and `plans/PROGRESS.md`.
- Run `test:api -- --workers=3`, `test:ui -- --workers=3`, and `security:precommit`.

## Additional Product Proposals

| Proposal | Value | Effort | Risk |
|---|---|---|---|
| **Include `System` (OS auto) mode** | Respects OS light/dark schedules automatically (`matchMedia`) | S | Low |
| **Account Menu switcher** (vs extra topbar button) | Keeps the 9-tab header uncluttered on mobile (`360px`) | S | Low |
| **Server-side persistence (`users.theme`)** | Consistent across browsers/devices & respects `AGENTS.md` zero-`localStorage` rule | S | Low |
| **Login screen respects OS preference** | Before sign-in (no user row yet), automatically follow `prefers-color-scheme` | S | Low |

## Open Owner Decisions (Confirm Before Coding)

1. **Persistence:** Confirm **server-side per user** (`users.theme`, migration `017_user_theme.sql`) instead of `localStorage`?
2. **Modes:** Include **`Dark` / `Light` / `System`** (3 options) or only **`Dark` / `Light`** (2 options)?
3. **Toggle placement:** Place inside the **Account menu** (keeps header clean on mobile) or also as a quick **Sun/Moon icon button** in the top bar?
4. **Migration strategy for hardcoded Tailwind classes:** Prefer **Wave 2 scoped `[data-theme="light"]` CSS rules** (fast, minimal churn across 403 usages, easy to review & revert) vs rewriting every TSX file to semantic classes (large diff across ~30 files)?
5. **Login screen:** Follow the OS `prefers-color-scheme` before sign-in, or stay dark until a user signs in?
