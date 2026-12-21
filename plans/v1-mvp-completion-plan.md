# v1 MVP completion plan

**Created:** 2026-12-20  
**Status:** Implementation updated 2026-12-21. Durable SQLite persistence is implemented and API-verified. Developer account cutover, client typecheck/build, browser UI smoke, and manual accessibility/release checks remain open. Session-only decisions below are historical and superseded.  
**Related plans:** [v1 MVP status and roadmap](v1-mvp-status-and-roadmap.md) · [SQLite persistence implementation plan](sqlite-persistence-plan.md)

> [!IMPORTANT]
> **Scope change (2026-12-21):** v1 now includes persistent history (100 entries per user), full history restore, saved requests and collections in a default Personal workspace, SQLite users and sessions with `scrypt` hashes, and admin-only user management. Implementation follows [sqlite-persistence-plan.md](sqlite-persistence-plan.md), which applies the section **"If durable persistence is selected for v1 instead"** below. The database lives in `db/apiman.db` instead of `local-data/`. `AGENTS.md` was updated on 2026-12-21 to reflect this v1 scope.

## Purpose

Resolve the open v1 MVP items with a small, local-first scope, and provide an ordered implementation and release checklist. This is a plan; it does not mean the proposed product decisions or implementation are already complete.

## Recommended v1 decisions

| Question | Proposed v1 decision | Reason |
|---|---|---|
| History persistence | Keep history in client memory for the signed-in page session. Do not persist it through a reload in v1. | It meets the current lightweight history behavior without adding storage of potentially sensitive API URLs, headers, bodies, or responses. It aligns with the project rule to defer collection/history databases until needed for v2. |
| History restoration | Store the complete request configuration with each in-memory entry and restore method, URL, headers, body, and private-network option. Re-derive Params from the restored URL because the URL query string is the source of truth. Keep the prior response available when an entry is selected. | The current history selection restores only method, URL, and response, which is insufficient to rerun the original request. Full in-session restoration is useful without requiring persistence. |
| Saved requests and collections | Defer to v2. Keep no save/collection UI or implied save behavior in v1. | There is no current saved-request UI or product decision requiring it. Deferring avoids choosing a durable data format before the feature is needed. |
| Authentication | Keep the existing local sign-in/session workflow for v1. Document that the ignored local `local-data/users.json` store takes precedence when present; environment credentials are fallback only when the user file is absent. Keep user management out of the v1 UI. | This matches the server implementation and avoids expanding scope into account administration. Fresh-install configuration still needs explicit documentation. |
| HTTP methods | Include all seven currently supported methods in v1: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS`. | The client selector and backend allowlist both expose these methods. This replaces the stale four-method scaffold list. |
| UI readiness | Keep the completed responsive workbench. Finish the outstanding real-device, enlarged-text, screen-reader, and measured-contrast checks before calling v1 release-ready. | Headless viewport checks are useful but do not cover all input methods or assistive technology. |

These were the original recommended baseline. **Superseded rows (2026-12-21):** *History persistence*, *Saved requests and collections*, and *Authentication* are replaced by the SQLite plan. The *History restoration*, *HTTP methods*, and *UI readiness* decisions still hold; history restoration is now implemented through the persistent history API instead of in-memory entries.

## Storage evaluation

### Current in-memory state

**Use for the proposed v1 history.** It is naturally session-only and does not add a browser-storage or database dependency. It is cleared on reload/sign-out, which must be stated clearly. Keep the existing 30-entry cap. Store complete request configuration in each entry, but do not store the apiman login token or any server session credential.

### `sessionStorage`

`sessionStorage` survives reloads in one tab but is cleared when that page session ends and is scoped to the tab/origin. That changes the current behavior while still being browser-side storage. It also makes request headers, bodies, and responses accessible to client JavaScript for the tab lifetime. It is a reasonable option only if the product specifically wants restore-after-reload but not cross-session durability. It is not recommended for the proposed v1.

### `localStorage`

`localStorage` survives browser restarts and is shared by same-origin tabs. It would be the quickest way to persist a small request list, but it stores the data in the browser rather than apiman's local server, has no transactional/query model, and exposes saved data to any JavaScript running in the origin. API request headers and bodies can contain secrets. It is not recommended for persistent request history or collections.

### JSON file under `local-data/`

This matches the current local user-store location and is easy to inspect and back up. The existing `users.json` is a configuration store read at authentication time, not an application data repository. A mutable history/collection JSON file would require whole-file writes, atomic replacement, schema/version handling, and protection against overlapping writes. It is suitable for a tiny static configuration file, not the preferred store for evolving collections and history.

### SQLite

**Recommended if durable history or saved collections become an agreed requirement.** A single local SQLite file gives the Hono server transactions, indexed lookup, atomic updates, and a simple backup unit without a separate database service. Store it in ignored `local-data/`, apply explicit file permissions where supported, and never commit the database. Add schema versioning, migrations, size/retention limits, and deletion/export behavior.

For the current Node support floor (`Node 22+`), prefer a maintained SQLite package such as `better-sqlite3` if/when the database is introduced, after a dependency and install audit. Node's built-in `node:sqlite` is available from Node 22.5, but it is still marked experimental/active development in the Node 24 documentation, while the project permits Node 22 and currently develops on 24.4.1. Reassess the built-in module when the supported Node floor and its stability level change. Avoid a network database such as PostgreSQL for this single-user local app.

The storage recommendation is therefore **no durable store for v1; SQLite for a later durable collections/history feature**. It avoids implementing storage solely to resolve a product question while giving the project a clear direction if the product needs to grow.

## Implementation work required by the proposal

> [!NOTE]
> Steps 1–2 below described the session-only path and are **superseded** by Phases 3–4 of the [SQLite plan](sqlite-persistence-plan.md). The restore requirements (all request fields, Params re-derived from the URL, prior response) carry over unchanged; the 30-entry, memory-only, "This session" wording does not. Steps 3–5 still apply, with the auth documentation updated to describe SQLite users and bootstrap.

### 1. Make in-session history restoration complete (superseded)

- Extend the history item model to capture `method`, `url`, `headers`, `body`, `allowPrivateNetwork`, response metadata, and response body.
- When selecting an item, restore those request fields and re-derive enabled Params from the URL.
- Ensure history selection is still capped at 30 and remains memory-only.
- Verify that clear history and sign-out clear all entries; do not persist request data in browser storage.
- Keep history copy and status/time display behavior.

### 2. Clarify history in the UI and docs (superseded: copy becomes "saved on this computer, last 100 requests")

- Label history as **This session** or equivalent where visible.
- Say that choosing an entry restores its full request and last response, and that a reload/sign-out clears history.
- Avoid language such as “saved request” or “collection” for the history feature.

### 3. Align method and authentication documentation

- List `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS` anywhere the project describes supported request methods.
- Explain that `local-data/users.json` is ignored local configuration and is authoritative when present; `PROXY_AUTH_USER`/`PROXY_AUTH_PASSWORD` are a fallback when the file is absent.
- Explain `PROXY_TOKEN_SECRET`, its minimum configured length, and token/session lifetime in practical setup terms. Never place working secrets in tracked documentation.
- Keep the `.env.example` Playwright note aligned with the current config: a `PLAYWRIGHT_BASE_URL` value from `.env` does not override the isolated default; set it in the invoking process to intentionally reuse an external local server.

### 4. Finish manual readiness checks

- Verify phone on-screen keyboard behavior and safe-area insets on real hardware.
- Check enlarged browser text, screen-reader names/order, and measured contrast.
- Record the results in the frontend plan and progress index; fix specific failures before release.

### 5. Release verification

- Per the current `AGENTS.md` verification policy, do not run `npm run typecheck` or `npm run build` routinely (`npm run test:api` already builds the server).
- Run `npm run test:api` against the isolated server. Run the grouped security test repeatedly if its report indicates instability.
- Add successful API forwarding cases for `PATCH`, `HEAD`, and `OPTIONS` to complete coverage of all seven advertised methods, keeping the existing POST/PUT/DELETE body/header echo checks and GET health coverage. This is scheduled as **Phase 0** of the SQLite plan because it does not depend on the database.
- Perform a UI smoke pass: sign-in; each of the seven methods; URL/Params sync; headers/body; successful and rejected proxy responses; complete history restore; clear history; sign-out; and desktop/tablet/phone views.
- Run the required security gate and root/server/client dependency audits. Record the actual results rather than assuming a pass.
- Confirm servers started for verification have stopped.

## Acceptance criteria

- [ ] The history entry restores method, URL, headers, body, private-network setting, and the prior response.
- [ ] ~~History is memory-only, capped at 30 entries, and clearly described as session-only.~~ Superseded: history is persisted in SQLite, capped at 100 entries per user, and supports delete-one and clear-all.
- [ ] ~~No saved-request/collection controls or durable request storage are implied in v1.~~ Superseded: saved requests and collections work in the Personal workspace.
- [ ] Users and sessions are stored in SQLite with hashed passwords, the developer’s `local-data/users.json` has been imported and verified, and admin-only user management is enforced server-side. The owner must then delete `local-data/`.
- [ ] All seven methods are named consistently in code-facing/product documentation.
- [ ] Authentication setup (DB users, one-time `users.json` import, env bootstrap admin) is documented without secrets.
- [ ] Browser UI smoke and outstanding device/accessibility checks are completed and recorded. Chromium was unavailable during the current UI review.
- [x] API suite (including PATCH/HEAD/OPTIONS and persistence/RBAC tests) passed 19 tests with one optional skip; npm audits report 0 vulnerabilities. UI smoke remains open.
- [ ] The v1 status roadmap and progress handoff agree with actual behavior and verification.

## If durable persistence is selected for v1 instead

**Selected on 2026-12-21.** See [sqlite-persistence-plan.md](sqlite-persistence-plan.md); the database location changed from `local-data/` to `db/apiman.db`. Original guidance:

1. Adopt SQLite in `local-data/`; do not use `localStorage` for secrets or a whole-file JSON repository for frequently updated collections/history.
2. Choose and audit the SQLite binding for the minimum supported Node version. Define migrations and backup/restore behavior.
3. Define saved request and history schemas, retention, delete/export behavior, and which secrets are excluded or protected.
4. Add server endpoints and UI only after the data contract is accepted, with auth, file permission, size, and security tests.
5. Update this plan, the MVP roadmap, README, and progress file to describe the persistent v1 contract.

## References

- [MDN: `sessionStorage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) — per-tab page-session lifetime.
- [MDN: `localStorage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) — storage persists across browser sessions for an origin.
- [Node.js v24 SQLite documentation](https://nodejs.org/download/release/v24.12.0/docs/api/sqlite.html) — `node:sqlite` availability and current stability classification.
- [better-sqlite3 project](https://github.com/WiseLibs/better-sqlite3) — synchronous SQLite API and transaction support; evaluate current releases/audit at implementation time.
