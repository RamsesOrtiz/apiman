# apiman v7 MVP plan — Runner Iterations, Load Test & Support Tickets

**Created:** 2026-12-26
**Status:** Completed (implemented and verified on `v7-mvp`, 2026-12-27; wave plans consolidated & removed)
**Branch:** `v7-mvp` (branched from `main` `c57f329`, tracking `origin/v7-mvp`)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema impact:**
- Migration `009_loadtest_feature.sql` — backfills `'loadtest'` in `user_feature_access`.
- Migration `010_support_tickets.sql` — new `support_tickets`, `ticket_messages`, and `ticket_reads` tables.
**New dependencies:** None (timeline charts rendered with accessible inline SVG; polling uses native `fetch`).

## Goal

Extend `apiman` v7 in three areas plus supporting modularization:
1. **Runner Iterations & Base Delay:** Run queued requests sequentially across `N` iterations with a configurable post-response delay between calls.
2. **Load Test (parallel performance testing):** Run selected requests concurrently with bounded virtual users (threads), configured duration, safe resource caps, and an SVG time-series timeline graph.
3. **Support Tickets (User ↔ Admin):** Text-only ticketing inside the profile menu with a 4,000-char limit, 10-message auto-close (`closed_unsolved`), admin status/close/delete-for-both actions, and unread notification badges over the profile menu.

## Current State (verified on `v7-mvp` `c57f329`)

- **Runner:** [server/src/routes/runner.ts](../server/src/routes/runner.ts) executes a flat `requestIds` array sequentially with `stopOnError`, missing-`{{var}}` pre-flight validation, and `APIMAN_RUNNER_MAX_REQUESTS` (default `10`). [client/src/components/RunnerView.tsx](../client/src/components/RunnerView.tsx) is 727 lines and contains both queue selection and results rendering.
- **Feature Access:** [server/src/features.ts](../server/src/features.ts) registers `workbench`, `compare`, `webtoken`, `runner`, `mocks` in `FEATURE_KEYS` and `FEATURE_CATALOG`.
- **Proxy execution:** [server/src/proxy.ts](../server/src/proxy.ts) executes outbound calls with SSRF checks, DNS pinning, 30s timeout, 5 MB body cap, and `AbortSignal` propagation. Each request currently creates a one-shot `undici.Agent`.
- **Header & Account menu:** [client/src/components/AppHeader.tsx](../client/src/components/AppHeader.tsx) renders `PAGE_TABS` filtered by `allowedViews` and the account dropdown menu (`Users`, `Feature Access`, `Audit log`, `Change password`, `Log out`).
- **Audit Log:** [client/src/components/AuditLogDialog.tsx](../client/src/components/AuditLogDialog.tsx) maintains `AUDIT_ACTIONS` for filtering `/api/admin/audit`.
- **Limits & Env:** [server/src/routes/shared.ts](../server/src/routes/shared.ts) parses bounded `.env` limits (`runnerMaxRequests`, `mocksLimitPerUser`, `mockRateLimitMax`, `mockRateLimitWindowMs`). Documented in [.env.example](../.env.example).

## Feature Naming & Resource Safety Recommendations

### Recommended name for parallel testing: **`Load Test`**
- **Recommended:** **`Load Test`** (`feature_key: 'loadtest'`, route `/api/loadtest/*`). Clearest industry-standard name alongside `Workbench`, `Runner`, `API Mock`, `Compare`, and `Web Token`.
- **Alternatives:** `Pulse` (short, sleek) or `Peaks` (matches your prompt).

### Recommended virtual-user (thread) & duration limits
Because `apiman` runs on a single local Node.js/Hono process alongside SQLite, each concurrent request consumes sockets, DNS lookups, timers, and memory. Unbounded concurrency can exhaust local ephemeral ports or freeze the app.

| Env Variable | Default | Clamped Range | Rationale |
|---|---|---|---|
| `APIMAN_LOADTEST_DEFAULT_VUS` | `2` | `1–10` | Safe starter concurrency for local dev APIs & mocks. |
| `APIMAN_LOADTEST_MAX_VUS` | `10` | `1–20` | Hard ceiling protecting Node event loop & socket pool. Recommended sweet spot: **2–5 VUs**. |
| `APIMAN_LOADTEST_DEFAULT_DURATION_SEC` | `10` | `1–60` | Quick feedback loop. |
| `APIMAN_LOADTEST_MAX_DURATION_SEC` | `60` | `5–120` | Prevents runaway background execution. |
| `APIMAN_LOADTEST_MAX_REQUESTS` | `5` | `1–20` | Keeps per-VU loop predictable and catalog small. |
| `APIMAN_LOADTEST_MIN_DELAY_MS` | `50` | `0–5000` | Prevents tight zero-delay spin loops saturating local CPU. |

**Additional resource protections:**
- **Do not buffer full response bodies** during a load test — record only metadata (`ts`, `vu`, `requestId`, `method`, `status`, `timeMs`, `sizeBytes`, `outcome`, `error?`).
- **Cap raw timeline samples** (e.g., max `1,000` samples returned + `1s` aggregated buckets) so payload size stays bounded.
- **Single active load test per user** (`409` if the same user starts a second concurrent run).
- **Abort propagation:** Clicking **Stop** cancels the HTTP stream and aborts all in-flight VU requests immediately.
- **Block API Mock targets:** Any queued request whose resolved URL targets `/api/mock/` is **blocked** in Load Test (server-side `400` pre-flight check + client-side warning banner disabling **Start**) so Load Test cannot loop back into local mocks or trigger mock rate limits (`429`).

---

## Proposed Workstreams (Prioritized Execution Order)

### Wave 1 — Runner Iterations, Base Delay & Queue Extraction (`M`)
**Value:** Delivers sequential repeat testing immediately and extracts the shared queue selector so Load Test does not duplicate 700 lines of UI.
- **Backend ([server/src/routes/runner.ts](../server/src/routes/runner.ts), [shared.ts](../server/src/routes/shared.ts)):**
  - Add env helpers: `runnerMaxIterations()` (`APIMAN_RUNNER_MAX_ITERATIONS`, default `10`, clamped `1–50`), `runnerMaxDelayMs()` (`APIMAN_RUNNER_MAX_DELAY_MS`, default `10000`, clamped `0–60000`), and `runnerMaxTotalExecutions()` (`APIMAN_RUNNER_MAX_TOTAL_EXECUTIONS`, default `50`, clamped `1–200`).
  - Extend `POST /api/runner/execute` payload with optional `iterations?: number` (default `1`) and `delayMs?: number` (default `0`).
  - Validate `1 <= iterations <= maxIterations`, `0 <= delayMs <= maxDelayMs`, and `requestIds.length * iterations <= maxTotalExecutions`.
  - Execute outer loop `iteration = 1..iterations`, inner loop over `requestIds`.
  - **Post-response delay:** After obtaining each response (and before the next request/iteration), await an `AbortSignal`-aware sleep for `delayMs` (skip sleep after the very last execution or when halted/aborted).
  - Include `iteration` (1-based), `iterations`, `delayMs`, and `totalDelayMs` in the response payload and `runner.executed` audit metadata.
- **Frontend (`client/src/components/runner/`):**
  - Extract reusable `RequestQueueSelector.tsx` (collections/requests checkboxes, indeterminate state, missing-`{{var}}` badges, reorder arrows, duplicate, remove) from [RunnerView.tsx](../client/src/components/RunnerView.tsx).
  - Add **Iterations** numeric input (default `1`) and **Base delay (ms)** input (default `0`, e.g., `100` or `1000`) to Runner toolbar.
  - Display live planned total executions (`queue.length × iterations` / `maxTotalExecutions`).
  - Group/label result rows with `Iter #` pill when `iterations > 1`.
  - Include `iterations` and `delayMs` in JSON export.
- **Risk:** Low. **Schema impact:** None.

### Wave 2 — `Load Test` Feature (Parallel Virtual Users + Timeline Graph) (`L`)
**Value:** Enables safe, local API performance testing with visual latency and throughput feedback.
- **Migration (`db/config/migrations/009_loadtest_feature.sql`):**
  - Backfill `'loadtest'` into `user_feature_access` for all existing users.
- **Backend:**
  - Register `'loadtest'` in [server/src/features.ts](../server/src/features.ts) (`label: 'Load Test'`, `defaultEnabled: true`, `enforcement: 'server+ui'`).
  - Add env helpers in [server/src/routes/shared.ts](../server/src/routes/shared.ts) (`loadtestMaxVus`, `loadtestMaxDurationSec`, `loadtestMaxRequests`, `loadtestMinDelayMs`).
  - Create `server/src/routes/loadtest.ts` (mounted in [data-api.ts](../server/src/data-api.ts) with `requireFeature('loadtest')`):
    - `GET /api/loadtest/catalog` — returns limits, collections, saved requests (with `requiredVariables`), and environments (variable keys only).
    - `POST /api/loadtest/execute` (`bodyLimit` `64 KiB`) — accepts `{ requestIds, environmentId, virtualUsers, durationSec, delayMs }`.
      - Validates ownership (`404` cross-user), caps, single-flight guard (`409`), and missing `{{var}}` pre-flight (`400`, zero requests sent).
      - Spawns `virtualUsers` async worker loops cycling through `requestIds` until `Date.now() >= deadline` or `c.req.raw.signal` aborts.
      - Sleeps `Math.max(delayMs, minDelayMs)` (cancellable) between requests per VU.
      - Streams newline-delimited JSON (`application/x-ndjson`) events (`tick` every `1s` with bucketed RPS/errors/avg latency, and final `summary` with `min`, `avg`, `p50`, `p95`, `p99`, `max`, `totalRequests`, `succeeded`, `failed`, `errorCount`, `rps`, `buckets`, and capped `samples`).
      - Does **not** write to `request_history`. Logs `loadtest.executed` audit event (counts, VUs, duration only).
- **Frontend:**
  - Add `'loadtest'` to `PageView` in [client/src/types.ts](../client/src/types.ts) and `PAGE_TABS` in [AppHeader.tsx](../client/src/components/AppHeader.tsx) (e.g., `Gauge` or `Activity` icon).
  - Add `'loadtest.executed'` to `AUDIT_ACTIONS` in [AuditLogDialog.tsx](../client/src/components/AuditLogDialog.tsx).
  - Create `client/src/components/LoadTestView.tsx` (and `components/loadtest/TimelineChart.tsx`):
    - Reuses `RequestQueueSelector.tsx` from Wave 1.
    - Controls: Environment selector, **Virtual Users (threads)** (`1..maxVUs`), **Duration (s)** (`1..maxDurationSec`), **Think delay (ms)** (`minDelayMs..5000`), **Start** / **Stop**, **Reset**, **Export JSON** (summary + buckets).
    - KPI summary cards: Requests, RPS, Error %, Avg / p95 / Max latency.
    - **Inline SVG Timeline Graph** (`role="img"`, accessible title + toggleable view): Requests/sec bars + Error count + Avg/p95 latency line over elapsed seconds, updating live during the NDJSON stream.
    - Blocking error banner (disabling **Start**) when any queued request targets `/api/mock/`.
- **Risk:** Medium (concurrency, socket cleanup, abort handling). **Dependencies:** Wave 1 (`RequestQueueSelector.tsx`).

### Wave 3 — Support Tickets (User ↔ Admin) + Profile Menu Notifications (`L`)
**Value:** Built-in local issue/request communication between regular users and administrators without external tools or file-upload attack surface.
- **Migration (`db/config/migrations/010_support_tickets.sql`):**
  ```sql
  CREATE TABLE support_tickets (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open'
      CHECK (status IN ('open', 'answered', 'resolved', 'closed_unsolved', 'closed')),
    status_message TEXT,
    message_count INTEGER NOT NULL DEFAULT 1 CHECK (message_count BETWEEN 1 AND 10),
    last_actor_role TEXT NOT NULL DEFAULT 'user' CHECK (last_actor_role IN ('user', 'admin')),
    closed_at TEXT,
    closed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX support_tickets_owner_idx ON support_tickets(owner_user_id, updated_at DESC);
  CREATE INDEX support_tickets_status_idx ON support_tickets(status, updated_at DESC);

  CREATE TABLE ticket_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    author_role TEXT NOT NULL CHECK (author_role IN ('admin', 'user')),
    author_display_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX ticket_messages_ticket_idx ON ticket_messages(ticket_id, created_at ASC);

  CREATE TABLE ticket_reads (
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_at TEXT NOT NULL,
    PRIMARY KEY (ticket_id, user_id)
  );
  ```
- **Backend (`server/src/routes/tickets.ts`, mounted in [data-api.ts](../server/src/data-api.ts) for ALL authenticated users, NOT gated by `workbench`):**
  - Env cap helper: `ticketsMaxOpenPerUser()` (`APIMAN_TICKETS_MAX_OPEN_PER_USER`, default `5`, clamped `1–50`).
  - `GET /api/tickets/unread-count` — returns `{ count }`:
    - **Admin:** tickets where `last_actor_role = 'user'` AND (`ticket_reads.last_read_at IS NULL` OR `updated_at > ticket_reads.last_read_at`).
    - **User:** own tickets where `last_actor_role = 'admin'` AND (`ticket_reads.last_read_at IS NULL` OR `updated_at > ticket_reads.last_read_at`).
  - `GET /api/tickets` — lists tickets (admin: all tickets with owner username/display name + status filter; user: own tickets only) with `unread` flag.
  - `GET /api/tickets/:id` — returns ticket + ordered `messages` (ownership check: `404` for cross-user non-admin). Upserts `ticket_reads(ticket_id, user_id, now)` so notification clears on read.
  - `POST /api/tickets` (`bodyLimit` `32 KiB`) — **text only** (`title` 1–120 chars, `message` 1–4000 chars). Enforces open-ticket cap inside transaction. Creates ticket (`message_count = 1`, `last_actor_role = 'user'`) + first message + creator's `ticket_reads` row. Logs `ticket.created`.
  - `POST /api/tickets/:id/messages` (`bodyLimit` `32 KiB`) — text-only `message` (1–4000 chars). Inside `db.transaction(...).immediate()`:
    - Rejects `404` cross-user non-admin.
    - Rejects `409` if ticket status is closed (`resolved`, `closed_unsolved`, `closed`) or `message_count >= 10`.
    - Inserts message with snapshot `author_display_name` (so users always see the **administrator's name, date/time, and message** even if renamed/deleted later).
    - Increments `message_count`, sets `last_actor_role` (`'admin'` or `'user'`), sets `status = 'answered'` if admin replies to an `'open'` ticket.
    - **Auto-close rule:** If new `message_count === 10`, automatically sets `status = 'closed_unsolved'`, `status_message = 'Closed automatically: maximum of 10 messages reached without resolution.'`, `closed_at = now`.
    - Upserts sender's `ticket_reads` row. Logs `ticket.replied` (no message body).
  - `PATCH /api/tickets/:id` (**admin only**, `403` for regular users) — update `status` (`open`, `answered`, `resolved`, `closed_unsolved`, `closed`) and optional `statusMessage` (`<= 500` chars). Sets `last_actor_role = 'admin'`, `updated_at = now`, `closed_at`/`closed_by_user_id` when closing. Logs `ticket.status_updated`.
  - `DELETE /api/tickets/:id` (**admin only**, `403` for regular users) — hard-deletes ticket from `support_tickets` (`ON DELETE CASCADE` removes `ticket_messages` and `ticket_reads` from **both** profiles). Logs `ticket.deleted`.
- **Frontend:**
  - Create `client/src/components/TicketsDialog.tsx` (accessible `ModalFrame`, split cleanly if >350 lines):
    - **List pane:** filter by status (`All`, `Open`, `Answered`, `Resolved`, `Closed (Unsolved)`, `Closed`), unread dot, message counter (`X / 10`), owner name (admin view).
    - **Create form:** Title (120 max) + Message textarea (4000 max with live character counter). Explicit hint: *Text only — attachments/images are not supported.*
    - **Thread pane:** Status badge + **status message** banner (with admin name & timestamp when closed/updated), ordered messages showing author name, role pill, timestamp, and plain-text body (`whitespace-pre-wrap`, zero HTML rendering).
    - **Reply box:** disabled when closed or `10 / 10` reached, with clear message.
    - **Admin actions:** status dropdown + optional status message input + **Update status** + **Soft delete ticket** (`ConfirmModal`, explaining it disappears for the user and stays read-only with `Deleted` status for admins).
  - **Soft delete (`deleted` status):** Deleting a ticket persists the row in SQLite (`deleted_at`, `deleted_by_user_id`, `status = 'deleted'`), hides it from the ticket owner (`404` on direct access, excluded from list and unread count), and keeps it visible only to admins in a blocked/read-only state.
  - Update [client/src/components/AppHeader.tsx](../client/src/components/AppHeader.tsx):
    - Add notification dot/count badge over the **account/profile button** when `unreadTicketCount > 0`.
    - Add **`Tickets`** (or **`Support Tickets`**) menu item with unread count pill inside the account menu (visible to **both** regular users and admins).
  - Lightweight unread polling in `App.tsx` (on session load, on ticket dialog close, and every `30s` while `document.visibilityState === 'visible'`).
  - Add `'ticket.created'`, `'ticket.replied'`, `'ticket.status_updated'`, `'ticket.deleted'` to `AUDIT_ACTIONS` in [AuditLogDialog.tsx](../client/src/components/AuditLogDialog.tsx).
- **Risk:** Medium (RBAC, transactional message cap, unread calculation). **Schema impact:** Migration `010`.

### Wave 4 — Hygiene, Docs & Full Verification (`S`)
- Update `.env.example`, `README.md`, and `ARCHITECTURE.md` (via `architecture-map`).
- Confirm all new routes, dialogs, and mobile (`360×640`) layouts have no overflow and proper keyboard focus.

---

## Security Considerations

- **SSRF & outbound bounds:** Runner iterations and Load Test reuse `executeProxyRequest` (protocol allowlist, metadata SSRF block, DNS pinning, timeouts, header sanitization). No browser-direct target `fetch`.
- **Resource exhaustion:** All numeric caps clamped server-side from `.env`; Load Test enforces single-flight per user, discards full response bodies, caps timeline samples, and respects `AbortSignal`.
- **RBAC & ownership:** Cross-user access returns `404` on Runner, Load Test, and Tickets. Admin-only ticket status/delete returns `403` to regular users.
- **No file uploads / XSS:** Ticket titles, bodies, and status messages are JSON-only, length-capped (`120` / `4000` / `500`), and rendered strictly as escaped React text nodes (`whitespace-pre-wrap`). Inline SVG charts use numeric coordinates only.
- **Privacy & Audit:** Never log ticket message bodies or request/response secrets in `audit_events`. Never store ticket data or test queues in `localStorage`.
- **CSRF & auth:** All new endpoints live inside `createDataApi()` inheriting `X-Apiman-Client`, `Origin` checks, and `Cache-Control: no-store`.

---

## Verification Plan

- **Backend API (`test/backend/`):**
  - Extend `runner.spec.ts` — iterations (`1..N`), post-response delay timing, `maxTotalExecutions` clamp, abort cancels pending delay.
  - New `loadtest.spec.ts` — Feature Access `403` when revoked, VUs/duration/request caps, single-flight `409`, missing `{{var}}` `400`, `/api/mock/` URL blocked with `400` (zero requests sent, including after `{{var}}` substitution), NDJSON stream events + summary percentiles, cross-user `404`, no `request_history` rows, `loadtest.executed` audit event.
  - New `tickets.spec.ts` — create text-only ticket (`400` on `>4000` chars or empty title), open-ticket cap, unread count increments for all admins on create and for user on admin reply/status update, clears on `GET /api/tickets/:id`, 10-message transactional auto-close as `closed_unsolved` + `409` on message #11, regular user `403` on status change/delete & `404` on cross-user read/reply, admin delete removes from both profiles, audit events recorded without body text.
- **UI POM (`test/ui/`):**
  - Extend `runner-view.spec.ts` & `RunnerPage.ts` — Iterations + Base delay inputs, iteration badges, export includes config.
  - New `loadtest/loadtest-view.spec.ts` + `LoadTestPage.ts` — start/stop bounded run, SVG chart & KPI cards render, `/api/mock/` blocked message & disabled **Start**, Feature Access hides tab, mobile `360×640`.
  - New `tickets/tickets-dialog.spec.ts` + `TicketsDialog.ts` (or inside `dialogs/`) — user creates ticket → admin sees profile-menu badge → admin reads/replies with name & timestamp → user sees badge & status → 10th message closes as `closed_unsolved` → admin deletes ticket from both views, mobile `360×640`.
- **Checks:** `npm run test:api -- --workers=3`, `npm run test:ui -- --workers=3`, `npm run security:precommit`, owner runs `npm run typecheck` and `npm run build`.

---

## Finalized Owner Decisions (2026-12-26)

- **Parallel testing name:** **`Load Test`** (`feature_key: 'loadtest'`, route `/api/loadtest/*`).
- **Default Feature Access policy:** `loadtest` is enabled by default for all existing and new users. **Future-feature convention:** new features default to enabled for all users in `FEATURE_CATALOG` and migration backfills unless explicitly opted out.
- **Load Test streaming & graph states:** Use **NDJSON streaming** (`application/x-ndjson`). Display an **empty baseline graph** when idle, and **animate the SVG graph live** as ticks stream in during execution.
- **Ticket open cap:** `APIMAN_TICKETS_MAX_OPEN_PER_USER=5`.
- **Ticket deletion:** **Soft delete** (persist in SQLite with `status = 'deleted'`, `deleted_at`, `deleted_by_user_id`). Hidden from regular users (`404` on direct access, excluded from lists/unread counts). Visible only to **Admins** with a `Deleted` status badge and blocked/read-only (no replies).
- **Ticket availability:** Available to **all authenticated users** regardless of `workbench` feature access.
- **API Mock targets blocked in Load Test:** Requests targeting `/api/mock/` (raw or resolved via environment variables) are strictly disallowed in Load Test with a clear blocking error message.

## Completed Waves Summary (consolidated 2026-12-27)

| Wave | Scope | Result |
|---|---|---|
| Wave 1 | Runner iterations (`1–50`), `AbortSignal`-aware post-response `delayMs`, total execution cap, `totalElapsedMs` display, `RequestQueueSelector.tsx` extraction, `Iter #` pills, `.env.example` vars. | **Completed** |
| Wave 2 | **`Load Test`** (`009_loadtest_feature.sql`, `defaultEnabled: true`), `loadtest.ts` (NDJSON live stream, single-flight `409`, body discard, reservoir sampling, literal & env-resolved `/api/mock/*` blocking `400`, resolved `targets` in summary export), `LoadTestView.tsx` + inline SVG `TimelineChart.tsx` (empty + live animated). | **Completed** |
| Wave 3 | **Support Tickets** (`010_support_tickets.sql`), `tickets.ts` (workbench-independent, text-only 4000-char limit, open cap `APIMAN_TICKETS_MAX_OPEN_PER_USER=5`, transactional 10-msg auto-close `closed_unsolved`, soft delete `'deleted'`, metadata-only audit), `TicketsDialog.tsx`, profile-menu unread badges & 30s polling. | **Completed** |
| Wave 4 | Updated `.env.example`, `README.md` (including default-enabled future-feature convention), `ARCHITECTURE.md`, removed completed `v7-wave-{1..4}-*.md`, ran full parallel suites & security gate. | **Completed** |

## Final Verification Results (2026-12-27)

- `npm run test:api -- --workers=3`: **38 passed** (includes `server` `tsc` build, `runner.spec.ts`, `loadtest.spec.ts`, `feature-access.spec.ts`, `tickets.spec.ts`).
- `npm run test:ui -- --workers=3`: **41/42 passed** + `test/ui/runner/runner-view.spec.ts` **1 passed (9.5s)** after scoping the empty-state locator to `Collections and run queue` (strict-mode collision with hidden `LoadTestView`).
- `npm run security:precommit`: **passed**.
- Owner confirmed `npm run typecheck` and `npm run build` passed after Waves 2 and 3.
- **Note:** Zero leftover listeners on ports `3001`, `5173`, `3097`, `3098`.
