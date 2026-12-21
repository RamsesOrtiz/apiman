# apiman v1 MVP status and roadmap

**Status checked:** 2026-12-21  
**Project:** apiman, local API request manager  
**Overall status:** Core request/send/inspect and SQLite persistence are implemented. API verification passes. The local account cutover, frontend typecheck/build, browser UI review, and manual accessibility/release checks remain open.

## Current status

APIman has a functional local API request workbench backed by SQLite users, hashed sessions/passwords, persistent history, Personal workspaces, saved requests, collections, and admin user management. API tests cover all seven HTTP methods, ownership checks, import, restart-safe sessions, history retention, truncation, and revocation. The latest run passed 19 tests with one optional fixture test skipped. A Vite smoke reached the login screen bundle, but seven viewport checks could not run because no Chromium/Chrome/Edge binary is installed.

The v1 persistence decision is implemented. History restores the complete request and prior response; saved requests and collections are available in the Saved sidebar. `local-data/` has been removed from the developer workspace; `users.json` remains optional legacy import support. Browser viewport and manual accessibility checks remain release gates.

## Feature status

| Area | Status | Current behavior and evidence |
|---|---|---|
| Local setup | Implemented | Root scripts orchestrate the Vite client and Hono server. README describes ports 5173 and 3001 and the health endpoint. |
| Request method and URL | Implemented | UI offers `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS`. URL validation gives a clear message if the URL is incomplete. |
| Query parameters | Implemented | Enabled Params rows are kept in sync with the URL query string. Pasted URL params populate the table; edits/toggles/removals update the URL; sending does not append a duplicate query. |
| Request headers | Implemented | Enabled key/value header rows are sent to the proxy. The backend validates and sanitizes them, strips hop-by-hop headers, and rejects CRLF/control characters. |
| Request body | Implemented | JSON body editor supports formatting/Beautify and an inline invalid-JSON message. Proxy enforces a 2 MB request-body limit. |
| Proxy-first request execution | Implemented | Target requests are issued by `/api/execute`; the browser uses `fetch` only for local app endpoints. Backend allows only HTTP(S), checks private targets and metadata addresses, pins DNS resolutions, rechecks redirects, limits request/response sizes, applies a 30-second timeout, and sanitizes upstream failures. |
| Private-network behavior | Implemented | One clearly labeled switch is off by default; metadata targets remain blocked. |
| Response inspection | Implemented | Response view displays status, time, size, and content type, with Body and Headers views and a body copy action. Response body is pretty-printed as JSON where possible and otherwise shown as text. |
| Authentication | Implemented | SQLite users use scrypt hashes, persistent hashed sessions, optional one-time `users.json` import, hashed bootstrap admin, admin/user roles, throttling, audit events, admin CRUD, and token/session revocation. |
| Request history | Implemented | Per-user SQLite history, 100 default cap, full request/response restore, delete-one/clear-all, and response-body truncation are implemented. UI history is loaded from the server. |
| Saved requests / collections | Implemented | Personal workspaces, collection create/rename/delete, saved-request create/update/move/delete, and restore are implemented with server-side ownership checks. |
| Responsive UI | Implemented; some accessibility checks pending | Viewport-height workbench, no document scrolling in checked viewport sizes, independent pane scrolling, collapsible history rail/drawer, and mobile Request/Response switch are implemented. Source handoff reports viewport checks from 1440×900 down to 360×640; real-device keyboard/safe-area, enlarged browser text, screen reader, and measured contrast have not been checked. |
| Automated verification | API complete; UI review pending | `npm run test:api` passed 19 tests and one optional skip. Root, server, and client npm audits report 0 vulnerabilities. Client typecheck/build were not run per `AGENTS.md`; browser viewport checks are blocked by the missing browser binary. |
| Product documentation | Updated | README and `.env.example` now describe the implemented SQLite setup, persistent data sensitivity, history, saved requests, and account import. |

## Current v1 boundary: decisions recorded 2026-12-21

The owner confirmed these in the [SQLite persistence plan](sqlite-persistence-plan.md), and implementation is recorded there:

1. **History:** must survive reloads and restarts. Stored in SQLite, up to 100 entries per user, with delete-one and clear-all.
2. **History restore:** must restore a runnable request (method, URL, headers, body, private-network option) and the prior response.
3. **Saved requests/collections:** in v1, inside a default **Personal** workspace per user. Multiple workspaces per user are stretch; shared workspaces and environments are out of scope.
4. **Authentication:** multi-user local sign-in with SQLite users (`scrypt` hashes), persistent DB sessions, a one-time import from `local-data/users.json`, and admin-only user management (`admin`/`user` roles).

Governance: `AGENTS.md` was updated on 2026-12-21 with this v1 scope and the SQLite rules.

The method mismatch is resolved in documentation: v1 now proposes all seven methods exposed by the client and backend. The API test plan separately identifies which methods have successful forwarding coverage today.

See the [v1 MVP completion plan](v1-mvp-completion-plan.md) for the storage comparison; its session-only proposal is now superseded by the SQLite plan.

Until the SQLite plan's definition of done is met, describe the implementation honestly as the **current core workbench**, not as a completed v1 MVP.

## Historical session-only acceptance proposal (superseded)

The proposal below predates the 2026-12-21 decision to include SQLite persistence. The active contract is in the SQLite plan.

If the owner chooses a focused local-tool MVP without durable collections, a reasonable v1 contract is:

- Configure and send the seven currently exposed methods through the local proxy.
- Edit URL, synchronized query parameters, headers, and request body; surface clear validation and proxy errors.
- Inspect the upstream status, timing, size, headers, and body.
- Keep the current in-memory history explicitly labeled as session-only and make its restore behavior explicit, or improve restore to reconstruct a runnable request.
- Keep local authentication and documented proxy security behavior.
- Retain the viewport-height responsive workbench; finish the identified manual accessibility/device checks.

If persistent requests or history are important to the owner, add that behavior to v1 acceptance criteria before implementation and choose the storage contract first. Do not introduce a database merely to resolve an undecided scope question.

## Next steps, in order

### 1. Phase 0: record scope and close the independent test gap

- ✅ v1 boundary recorded (above, in the completion plan, and in `PROGRESS.md`).
- ✅ `AGENTS.md` updated with the v1 SQLite scope (2026-12-21).
- ✅ Add successful forwarding tests for `PATCH`, `HEAD`, and `OPTIONS`; the isolated suite passes.

### 2. Implement persistence (SQLite plan Phases 1–4)

- ✅ Phases 1–3: SQLite core, auth/RBAC, saved-request/history API, and automated API coverage.
- ✅ Phase 4 implementation: persistent history, Saved tab, Save/Update, and admin Users modal.

### 3. Finish release documentation and manual UI checks

- For any future legacy import, verify imported accounts and rotate plaintext-era passwords; the developer workspace has already removed `local-data/`.
- Run the client typecheck/build when requested and repeat the seven viewport checks when a browser is available.
- Complete real-device on-screen keyboard/safe-area, enlarged-text, screen-reader, and measured-contrast checks. Record outcomes and fix concrete issues found.

### 4. Complete release verification

- Per the current `AGENTS.md` policy, do not run `npm run typecheck`/`npm run build` routinely; `npm run test:api` builds the server.
- ✅ Run `npm run test:api` against isolated DBs; 19 passed, one optional skip.
- Complete a repeatable browser UI smoke pass for sign-in, Save/Update, history restore, admin users, sign-out, and responsive layouts.
- ✅ Security scan and root/server/client dependency audits: no XSS sinks found and 0 reported vulnerabilities.
- Confirm task-started test servers have stopped.

## Completion checklist

- [x] Owner has confirmed and recorded the v1 scope, including persistence and history restoration (2026-12-21, SQLite plan).
- [ ] SQLite persistence milestone meets its [definition of done](sqlite-persistence-plan.md#definition-of-done-for-the-v1-persistence-milestone).
- [ ] Every in-scope request can be configured and sent through the local proxy.
- [ ] Response status, timing, headers, and body are visible for success and error responses.
- [ ] History behavior meets the agreed restore and persistence contract.
- [x] README lists all seven supported methods and documents current history/auth behavior.
- [x] README, `.env.example`, and visible UI copy agree with the accepted persistence behavior.
- [ ] Desktop/tablet/phone UI is manually reviewed, including the outstanding accessibility/device checks.
- [ ] Backend API suite (including PATCH/HEAD/OPTIONS), UI smoke pass, and security/dependency gate are complete for the final code.
- [ ] No known in-scope UI control or documented feature implies functionality that is absent.

## Recent verification context

- The progress handoff records `npm run typecheck` and `npm run build` passing after the frontend work, plus headless viewport checks at seven sizes. The same handoff notes the unverified real-device and assistive-technology checks above.
- The latest API run passed 19 tests, with one optional local-user fixture skip. It included isolated import, restart, RBAC, session/token revocation, rate limiting, history cap/truncation, and all-method forwarding tests.
- These are the latest recorded checks, not a claim that every future change or a complete dependency/security audit has been verified.

## Sources reviewed

Current `README.md`, `plans/PROGRESS.md`, `plans/frontend-ui-improvement-plan.md`, `client/src/App.tsx`, `server/src/`, `playwright.config.ts`, `test/backend/api-smoke.spec.ts`, and `.agents/skills/security-gate/SKILL.md`. This update reconciles source code with recorded verification; no application checks were run specifically for this documentation refresh.
