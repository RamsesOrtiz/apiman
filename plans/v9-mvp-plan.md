# apiman v9 MVP plan — Feature Access UX, SOAP Workspace, Monitor Timeline & Docs

**Created:** 2026-12-29
**Status:** Completed (2026-12-29)
**Branch:** `v9-mvp` (branched from `main` `15a068e`, PR #10 `v8-mvp` merged)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:**
- Migration `015_soap_workspace.sql` — `soap_saved_requests` (incl. `wsdl_url`), isolated `soap_history`, and `soap_snapshots` (cascade delete, cap `10`/request).
- Migration `016_docs_feature.sql` — `docs` (allowlisted `font_size`, `text_align`, `text_color`), `doc_request_links`, and `'docs'` backfill in `user_feature_access` (default enabled).
**New dependencies:** None.

## Delivered Scope (Waves 1–5)

1. **Wave 1 — `FeatureAccessDialog` dropdown UX:** Replaced the crowded user×feature matrix with a searchable user dropdown on the left and that user's feature toggles on the right (Enable/Disable all, Reset/Save, locked admin/self protection).
2. **Wave 2 — `SOAP / XML` workspace parity (`015`):** Isolated **History / Saved** sidebar (`SoapSidebar.tsx`) separate from REST Workbench, persisting `wsdlUrl`, **Snapshots** (`SoapSnapshotsModal.tsx`, redacted headers, **Diff vs Baseline**), Workbench response toolbar parity (`Find`, `Wrap`, `Raw / Pretty`, `Compare`, `Snapshots`, `Download`, `Copy`), and **Wrap ON by default** on SOAP request bodies.
3. **Wave 3 — Expandable Monitor timeline (`MonitorTimelineChart.tsx`):** Compact `25`-check default sparkline + expandable horizontally scrollable `100`-check modal with Y/X axes, red failure bands, tooltips, readout bar, auto-scroll right, and `All checks` / `Failures only` highlight toggle.
4. **Wave 4 — New **`Docs`** feature (`016`):** Placed **last** in `PAGE_TABS`, pure React `SafeMarkdown.tsx` (headings, bold/italic/strike, code, quotes, callouts, checklists, safe `http(s)` links — zero `dangerouslySetInnerHTML`), **per-block alignment & letter size** (`:::left|center|right|justify`, `:::size-sm|base|lg|xl`) with synchronous `useLayoutEffect` selection restoration, 7 accessible color swatches, `Write`/`Split`/`Preview`, tags, pinning, duplicate, delete, `.txt`/`.md`/body-only print-PDF/Copy exports (**no import/upload**), `Ctrl/Cmd+S`, and Feature Access-gated links to REST/SOAP saved requests.
5. **Additional polish:** Default-on **Wrap** toggle in **`CompareView`**.
6. **Wave 5 — Code-splitting, Docs & QA:** `React.lazy` + `Suspense` for secondary views (`LoadTestView`, `MonitorsView`, `SoapXmlView`, `DocsView`, `CompareView`, `WebTokenView`), `.env.example` (`APIMAN_DOCS_MAX_PER_USER=100`), `README.md`, `ARCHITECTURE.md` (schema v16), and consolidated wave plans.

## Final Verification Snapshot (2026-12-29)

- `npm run test:unit` — **22 passed** (8 suites)
- `npm run test:api -- --workers=3` — **44 passed** (`18.5s`)
- `npm run test:ui -- --workers=3` — **49 passed** (`1.5m`)
- `npm run security:precommit` — **Staged file safety check passed**
- *Owner action remaining:* Run `npm run typecheck` and `npm run build` locally (confirm Vite chunk warning cleared), then commit/push and open PR `v9-mvp` → `main`.
