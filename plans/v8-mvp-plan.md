# apiman v8 MVP plan — Quality Review, Refactors & Feature Proposals

**Created:** 2026-12-27
**Status:** Completed (implemented and verified on `v8-mvp`, 2026-12-27; wave plans consolidated & removed)
**Branch:** `v8-mvp` (branched from `main` `b6f71d4`, PR #9 `v7-mvp` merged)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:** None for refactors/tests; depends on which feature proposal(s) the owner selects.
**New dependencies:** None recommended (all proposals reuse existing stack).

## Goal

Capture a factual audit of `apiman` after v7 (code quality, file structure, test coverage gaps), prioritize targeted refactors/tests to keep the repo maintainable, and propose **3 new v8 features** for owner selection.

---

## 1. Code Quality & Security Hygiene Review (verified on `v8-mvp` `b6f71d4`)

**Strengths:**
- **Zero XSS sinks** (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`) across `client/src/` and `server/src/`.
- **Zero `any` types** and **zero `TODO`/`FIXME`** markers in tracked source files.
- Consistent `node:` imports, parameterized SQLite statements, CSRF/Origin checks, `scrypt` passwords, AES-256-GCM field encryption, uniform `404` anti-enumeration on mocks, and metadata-only audit logging.
- Standing security bug already fixed on `v8-mvp`: **Test in Workbench** in `API Mock` is now disabled and guarded when `workbench` feature is disabled (+ UI regression test).

---

## 2. File Structure & Modularization Findings

| File | LOC | Issue | Recommended Fix | Effort |
|---|---:|---|---|---|
| [client/src/App.tsx](../client/src/App.tsx) | 970 | Mixes auth/session, keyboard shortcuts, saved/collection CRUD, history actions, unread polling, modals, and layout. Repeats `['workbench', 'compare', 'webtoken', 'runner', 'mocks', 'loadtest']` **3 times**. | Extract `ALL_FEATURES` constant + `hooks/useAuthSession.ts` and `hooks/useWorkbenchActions.ts`. Target `< 500` LOC. | `M` |
| [client/src/components/RunnerView.tsx](../client/src/components/RunnerView.tsx) | 698 | Results list and export modal live inline. | Split into `components/runner/{RunnerResultsPane,RunnerExportModal}.tsx` (matching v6 `components/mocks/*`). | `S` |
| [client/src/components/LoadTestView.tsx](../client/src/components/LoadTestView.tsx) | 659 | Mixes NDJSON stream parsing, validation, KPI strip, and toolbar. | Extract `components/loadtest/{LoadTestMetrics,useLoadTestStream}.tsx`. | `S` |
| [client/src/components/TicketsDialog.tsx](../client/src/components/TicketsDialog.tsx) | 623 | List pane, create form, thread, and admin controls in one file. | Split into `components/tickets/{TicketListPane,TicketCreateForm,TicketThreadPane}.tsx`. | `S` |
| [server/src/routes/runner.ts](../server/src/routes/runner.ts) & [loadtest.ts](../server/src/routes/loadtest.ts) | 460 + 564 | Duplicates catalog loading, `parseHeaders`, `collectRequestStrings`, `headersRecordFromKv`, and `sleepWithSignal`. | Extract `server/src/routes/execution-shared.ts` (~180 lines deduplicated). | `S` |
| [server/src/routes/tickets.ts](../server/src/routes/tickets.ts) | 545 | Repeats ticket `SELECT` + `JOIN` SQL in `GET /tickets` and `GET /tickets/:id`. | Extract `TICKET_SELECT_SQL` constant + `getTicketRow(uid, id)` helper. | `S` |
| [server/src/routes/mocks.ts](../server/src/routes/mocks.ts) | 549 | Combines CRUD routes and live public responder. | Optional split into `mocks.ts` + `mocks-validation.ts`. | `S` |

---

## 3. Test Coverage Gaps

| Area | Missing Coverage | Recommended Test | Effort |
|---|---|---|---|
| **Runner** (`runner.spec.ts`) | Aborting during post-response `delayMs`. | Send request with `delayMs: 5000`, abort after `~100ms`, assert fast exit and no leaked timer. | `S` |
| **Load Test** (`loadtest.spec.ts`, `loadtest-view.spec.ts`) | Mid-run cancel (`AbortController`), upstream 500/error bucket counts, **Stop** / **Reset** / **Export JSON** UI flows, Feature Access hiding **Load Test** tab. | Extend `loadtest.spec.ts` + `loadtest-view.spec.ts`. | `S` |
| **Tickets** (`tickets.spec.ts`, `tickets-dialog.spec.ts`) | Manual `PATCH` status change (`resolved`/`closed`) incrementing owner unread count; `?status=deleted` filter (empty for user, visible for admin); 10-msg UI auto-close banner & disabled composer. | Extend `tickets.spec.ts` + `tickets-dialog.spec.ts`. | `S` |
| **Cross-view Feature Access** | No single test checks a user with `workbench` disabled across `Runner`, `Load Test`, `API Mock`, and `Tickets` together. | Add `test/ui/admin/workbench-disabled-isolation.spec.ts` verifying no leaking Workbench shortcuts/buttons. | `S` |
| **Pure client utils** (`curl.ts`, `diff.ts`, `http.ts`, `jwt.ts`) | Indirect UI coverage only. | Optional: add lightweight unit tests (requires decision on adding `node:test` or `vitest`). | `M` |

---

## 4. Three New Feature Proposals for `v8`

### Proposal 1 — Declarative Request Assertions (Zero-`eval` Testing)
- **Problem / Opportunity:** `Runner` and `Load Test` currently treat any HTTP `< 400` response as "passed", even if the API returns `{ "ok": false }` or exceeds an SLA latency target.
- **User Value:** Attach safe, structured checks to saved requests (e.g., `status == 200`, `timeMs < 500`, `header content-type contains json`, `jsonPath $.ok == true`) evaluated server-side in **Workbench**, **Runner**, and **Load Test**.
- **Security:** Strictly declarative JSON rules — **zero JS `eval` or dynamic code execution**, completely eliminating sandbox/RCE risks.
- **Effort:** `M–L` | **Risk:** Low–Medium | **Schema impact:** New `request_assertions` table (migration `011`).

### Proposal 2 — Response Snapshots & Baseline Diffing
- **Problem / Opportunity:** `Compare` exists as a standalone tool, but users must manually copy/paste responses to check for regressions against an expected payload.
- **User Value:** Save a named baseline snapshot from any Workbench response, then click **Diff vs Baseline** from Workbench or a Runner result (reusing `canonicalizeJson` and `computeLineDiff` from `client/src/utils/diff.ts`). Sensitive headers redacted by default.
- **Effort:** `M` | **Risk:** Low | **Schema impact:** New `response_snapshots` table (capped per request/user).

### Proposal 3 — Local Health Monitors (Session-Gated Watchlist)
- **Problem / Opportunity:** Checking whether local or staging endpoints stay healthy requires keeping `Runner` open and clicking Run manually.
- **User Value:** A dedicated **`Monitors`** view (default-enabled per standing v7 policy) where users schedule lightweight periodic pings (min interval `60s`, max `5` monitors per user, active **only while the owner has an active DB session** — reusing the `API Mock` security model). Stores compact status/latency history (`last 100` checks) and shows a failure badge on the tab or profile menu.
- **Effort:** `L` | **Risk:** Medium (background timer lifecycle, cancellation on logout/shutdown) | **Schema impact:** New `monitors` + `monitor_runs` tables.

---

## Finalized Owner Decisions (2026-12-27)

- **All 3 proposals approved** — each separated into its own wave plan (Waves 2–4).
- **Start with Wave 1** (module splits, `execution-shared.ts`, `ALL_FEATURES`, Playwright test-gap fills).
- **Pure-utility unit tests approved:** use Node 22 built-in `node:test` (`npm run test:unit`, zero new deps) + add a lightweight `.agents/skills/unit-test-gate/SKILL.md` skill (preferred over a heavy new agent) to check whether new/modified utilities need unit tests.
- **New feature added — `SOAP / XML` (Wave 5):** Workbench-like view for XML/SOAP `GET`/`POST` requests with proxy-first, SSRF-safe, XXE-safe **WSDL URL checker & importer** (default-enabled feature key `'soap'`).

## Completed Waves Summary (consolidated 2026-12-27)

| Wave | Scope | Result |
|---|---|---|
| Wave 1 | `execution-shared.ts`, `TICKET_SELECT_SQL`, `ALL_FEATURES`, view splits (`RunnerView`, `LoadTestView`, `TicketsDialog`), Playwright gaps, `npm run test:unit` (`node:test`), `unit-test-gate` skill, `tsconfig` declaration fixes. | **Completed** |
| Wave 2 | **Declarative Request Assertions** (`011_request_assertions.sql`, zero-`eval` `assertions.ts`, Workbench `/api/execute` + collapsible `X/Y assert` dropdown, Runner & Load Test integration, `AssertionsDialog` dirty guard). | **Completed** |
| Wave 3 | **Response Snapshots & Baseline Diffing** (`012_response_snapshots.sql`, redacted headers, cap `10`/req, `SnapshotsModal`, `CompareView` `incomingRight`, `38fr/62fr` Response layout). | **Completed** |
| Wave 4 | **Local Health Monitors** (`013_monitors.sql`, session-gated scheduler, `/api/mock/*` blocked, create/edit + dirty guard, 10s visible-tab polling, SVG sparkline). | **Completed** |
| Wave 5 | **`SOAP / XML` & WSDL Importer** (`@codemirror/lang-xml`, `014_soap_feature.sql`, XXE-safe `wsdl.ts`, proxy-first `routes/soap.ts`, `SoapXmlView.tsx`, `initialFocusRef` fix). | **Completed** |
| Wave 6 | Updated `.env.example`, `README.md`, `ARCHITECTURE.md`, removed `v8-wave-{1..6}-*.md`, ran full unit/API/UI suites & security gate. | **Completed** |

## Final Verification Results (2026-12-27)

- `npm run test:unit`: **18 passed (674ms)**.
- `npm run test:api -- --workers=3`: **42 passed**.
- `npm run test:ui -- --workers=3`: **48 passed (1.4m)**.
- `npm run security:precommit`: **passed**.
- `npm run build` (owner): **passed (4.61s)** (soft chunk notice at `510.94 kB`).

## Finalized Wave 4–5 Defaults (2026-12-27)

- **Wave 5 (`SOAP / XML`) dependency:** Approved adding **`@codemirror/lang-xml`** for XML syntax highlighting in CodeMirror 6 (keeping our custom XXE-safe WSDL parser with zero XML-runtime deps).
- **Wave 5 (`SOAP / XML`) persistence:** Reuse existing `saved_requests` / `request_history` so SOAP/XML requests work seamlessly in Runner, Load Test, Assertions, and Snapshots.
- **Wave 4 (`Monitors`) limits:** `APIMAN_MONITORS_MAX_PER_USER=5`, `APIMAN_MONITORS_MIN_INTERVAL_SEC=60` (max `3600`), 100-run retention, session-gated execution.
