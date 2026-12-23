# apiman v3 MVP plan

**Created:** 2026-12-22  
**Updated:** 2026-12-23 (refined with owner decisions and owner-proposed features)  
**Status:** Completed (2026-12-23 — all 12/12 items across Waves 1–3 implemented; `32` API and `32` UI tests passing)  
**Progress index:** [PROGRESS.md](PROGRESS.md)  
**Authoring skill:** `head-of-product` (plans only, no code changes)

## Purpose

Track the approved v3 MVP scope for `apiman` after v2 MVP completion (SQLite schema v3, 9/9 v2 features shipped, `26` API and `23` UI tests passing). Combines the Head of Product repository evaluation, owner scope decisions, and the three owner-proposed features.

## Repository Evaluation Snapshot (2026-12-22)

### Strengths
- Strong proxy-first security posture (`server/src/proxy.ts`, `server/src/security.ts`): DNS-pinned `undici` Agent, SSRF/metadata blocking, CRLF rejection, bounded bodies (2 MiB req / 5 MiB res), 30 s timeout, and cross-origin `Authorization` stripping on redirects.
- Complete durable SQLite persistence (schema v3), checksummed migrations, automatic backups, `scrypt` passwords, persistent sessions, SQLite login throttling, history export with optional redaction, and read-only admin audit-log viewer.
- Well-organized backend test suite (10 focused spec files + shared `support.ts`) and isolated Chromium UI suite.

### Key Gaps Found
1. **Unused backend Auth support:** `ProxyAuthConfig` (`bearer`, `basic`, `api-key`) exists in `server/src/types.ts` and is applied by `applyAuthHeader()` in `server/src/proxy.ts`, but the UI has no Auth tab and `saved_requests`/`request_history` do not store structured auth config.
2. **Confirmed body-editor lag root cause:** `client/src/App.tsx` calls `setRequestBody('')` instead of `replaceRequestBody('')` in `startNewRequest()` (line `664`), `signOut()` (line `746`), and **Clear body** (line `1163`).
3. **Oversized frontend entry file:** `client/src/App.tsx` is **1,833 lines** (4× larger than `server/src/data-api.ts` at 455 lines).
4. **Cross-origin redirect header hardening:** `server/src/proxy.ts` strips `Authorization` on cross-origin redirects, but does **not** strip `Proxy-Authorization`, `Cookie`, or `X-API-Key`.
5. **Password-change throttling:** `POST /api/account/password` (`server/src/data-api.ts`) checks `currentPassword` without a per-user failure throttle.
6. **Missing daily-driver workbench features:** no Environments/Variables (`{{baseUrl}}`), no Saved requests search/filter, no cURL import/export, no in-flight request **Cancel** button, no Response body **Download** button, and no built-in JWT decoder.
7. **Test diagnostics & UI regression gaps:** UI failures do not capture screenshots into an ignored folder, `test-results/` mixes root folders instead of strict `api/` and `ui/` subfolders, and Saved CRUD/reordering, `UsersDialog` self-delete guard, `ChangePasswordDialog`, smart Save/Update, and mobile `360×640` workbench layout lack automated UI specs.

---

## Owner Scope Decisions (2026-12-23)

1. **Waves 1–3:** **All items approved** for v3 MVP.
2. **Auth persistence:** **Store structured and encrypted** (`auth_encrypted` column in `saved_requests` and `request_history`, migration `004`).
   - *Design note:* Use **targeted field-level AES-256-GCM encryption** (Node built-in `node:crypto`, random 12-byte IV + 16-byte auth tag per record, versioned envelope e.g. `v1:<iv>:<tag>:<ciphertext>`) keyed from a dedicated `APIMAN_DATA_KEY` env var (validated at startup). Reuse this exact same helper for `is_secret` environment variables!
   - *Backup/rotation note:* Document clearly that losing `APIMAN_DATA_KEY` makes encrypted auth/secret fields unrecoverable while leaving non-encrypted URLs/history intact; provide a graceful decrypt error state in the API/UI rather than crashing.
3. **Environments:** **Support `is_secret` flag** (masked in UI with reveal toggle, encrypted in SQLite via the shared AES-256-GCM helper, excluded/redacted from plain exports by default).
4. **Out of v3:** Multiple workspaces per user, shared/team workspaces, **full-database** encryption at rest, and cloud sync remain **out of scope**.

---

## Evaluation of Owner-Proposed Features (2026-12-23)

| Feature | Product Evaluation | Effort | Risk | Schema | Refinements / Security Notes |
|---|---|---|---|---|---|
| **UI failure screenshots & `test-results/{api,ui}` subfolders** | **Strong approve (Wave 1):** Speeds up debugging flaky or broken UI specs immediately and keeps test outputs cleanly organized. | S | Low | None | Add `screenshots/` to `.gitignore` (and consider `scripts/check-staged-sensitive-files.mjs`) since screenshots can contain usernames or response bodies. In `playwright.config.ts`, set `screenshot: 'only-on-failure'` on the `ui` project and separate `test-results/api/{artifacts,html-report}` and `test-results/ui/{artifacts,html-report}` (keeping `test-results/combined-html-report` for `test:all`). Note: Playwright writes failure artifacts to `outputDir` unless copied/moved; configure a clean hook or reporter helper if screenshots must land strictly in root `screenshots/`. |
| **Response body Download button** | **Strong approve (Wave 1):** Tiny, high-utility daily improvement right beside **Copy** and **Compare** in the Response panel. | S | Low | None | Default to pretty-printed `.json` when valid JSON or `content-type` includes `json`; fall back gracefully to `.txt` (or `.xml`/`.html` based on `content-type`) when non-JSON so invalid text isn't saved with a misleading `.json` extension. Reuse the `Blob` + `URL.createObjectURL` + immediate `revokeObjectURL` pattern from `ExportHistoryModal.tsx`. |
| **Web Token (JWT Decoder) page** | **Strong approve (Wave 2):** Very handy companion to **Compare** for inspecting API bearer tokens without leaving `apiman` or pasting tokens into third-party websites! | S | Low | None | Add `Web Token` button after `Compare` (`Workbench` / `Compare` / `Web Token`). Purely client-side (never sent to backend, never stored in `localStorage`/`sessionStorage`/history). Use Base64URL + `TextDecoder` decoding into two read-only CodeMirror JSON panes (**Decoded Header** and **Decoded Payload**). **Security requirement:** display a clear badge `"Decoded only — signature NOT verified"`. Also decode `exp`, `iat`, `nbf` claims to human-readable timestamps with an **Expired / Valid / Not yet valid** badge. Ensure header nav stays usable at `360px` (compact labels or horizontal scroll). |

---

## Approved v3 Execution Plan

### Wave 1 — Quick Wins, Diagnostics, Security & Reliability (Zero DB schema changes)

**Detailed plan:** [v3-wave-1-plan.md](v3-wave-1-plan.md)

| Order | Item | Key Files | Acceptance Summary |
|---|---|---|---|
| 1 | **Test diagnostics: failure screenshots & `test-results/{api,ui}`** | `playwright.config.ts`, `.gitignore`, `scripts/check-staged-sensitive-files.mjs` | `screenshots/` ignored; API & UI reports/artifacts cleanly separated under `test-results/api/` and `test-results/ui/`; UI failure screenshots saved automatically. |
| 2 | **Fix CodeMirror body-editor lag** | `client/src/App.tsx` | Replace `setRequestBody('')` with `replaceRequestBody('')` at lines `664`, `746`, and `1163`. |
| 3 | **Cross-origin redirect stripping & password-change throttle** | `server/src/proxy.ts`, `server/src/data-api.ts`, `test/backend/` | Strip `Proxy-Authorization`, `Cookie`, and `X-API-Key` on cross-origin redirects; add per-user throttle for wrong `currentPassword` attempts on `POST /api/account/password`; add API tests. |
| 4 | **Response body Download button** | `client/src/App.tsx` (or extracted `ResponsePane`), `test/ui/` | Download button beside **Copy**/**Compare**; saves `.json` for JSON responses (pretty-printed) and `.txt` fallback otherwise; UI spec verifies download. |
| 5 | **Saved search/filter & Cancel in-flight request** | `client/src/App.tsx`, `test/ui/` | Filter box in `SavedPanel` (matching `HistoryPanel`); `AbortController` **Cancel** button during slow requests with clean error state. |

### Wave 2 — Maintainability & Client Tools (Zero DB schema changes)

**Detailed plan:** [v3-wave-2-plan.md](v3-wave-2-plan.md)

| Order | Item | Key Files | Acceptance Summary |
|---|---|---|---|
| 6 | **Refactor `client/src/App.tsx`** | `client/src/components/*`, `client/src/hooks/*` | Split the 1,833-line file into focused components (`RequestBar`, `RequestPane`, `ResponsePane`, `Sidebar`/`HistoryPanel`/`SavedPanel`, `UsersDialog`, `LoginScreen`) with zero behavior change. |
| 7 | **Expand Playwright UI regression specs** | `test/ui/` | Add specs for Saved CRUD/reordering, `UsersDialog` self-delete guard, `ChangePasswordDialog`, smart Save/Update states, and `360×640` mobile workbench. |
| 8 | **Web Token (JWT Decoder) page** | `client/src/components/WebTokenView.tsx`, `client/src/utils/jwt.ts`, header nav, `test/ui/` | `Workbench` / `Compare` / `Web Token` switcher; client-side Base64URL decode into **Decoded Header** & **Decoded Payload**; `"signature NOT verified"` badge; `exp`/`iat`/`nbf` formatting; Clear/Paste/Copy controls; mobile-safe header. |

### Wave 3 — Encrypted Auth, cURL & Environments (Schema migrations `004`–`005`)

**Detailed plan:** [v3-wave-3-plan.md](v3-wave-3-plan.md)

| Order | Item | Key Files | Acceptance Summary |
|---|---|---|---|
| 9 | **Shared field-level encryption helper (`AES-256-GCM`)** | `server/src/crypto.ts`, `.env.example`, `README.md`, `test/backend/` | Versioned `v1:<iv>:<tag>:<ciphertext>` helper using `APIMAN_DATA_KEY` (Node `node:crypto`, zero new deps); unit/API tests for round-trip, tamper rejection, and missing/wrong key handling. |
| 10 | **Request Auth tab UI & encrypted persistence (`004`)** | `db/config/migrations/004_encrypted_auth.sql`, `server/src/data-api.ts`, `server/src/index.ts`, `RequestPane`, `test/backend/`, `test/ui/` | Add `auth_encrypted TEXT` to `saved_requests` and `request_history`; Auth tab supporting `None`, `Bearer`, `Basic`, `API Key`; wired to existing `ProxyAuthConfig` on `/api/execute`; never return raw encrypted blobs or leak secrets in audit logs; redact/exclude in exports by default. |
| 11 | **cURL Import & Copy as cURL** | `client/src/utils/curl.ts`, `RequestBar`/modal, `test/ui/` | Safely parse pasted `curl` (no shell execution — pure string tokenizer!) into method/URL/headers/body/auth; copy current request as `curl` with optional secret redaction. |
| 12 | **Environments & Variables (`005`)** | `db/config/migrations/005_environments.sql`, `server/src/data-api.ts`, `client/src/components/EnvironmentsDialog.tsx`, `test/backend/`, `test/ui/` | Per-user `environments` & `environment_variables` tables (`is_secret` flag encrypted with shared `crypto.ts` helper); active environment selector in header/request bar; `{{var}}` substitution in URL, headers, body, and auth (with safe handling of unresolved vars); masked secret inputs with reveal toggle. |

---

## Explicitly Out of v3

- Multiple workspaces per user
- Shared / team workspaces
- Full-database encryption at rest (only targeted field-level encryption for Auth & `is_secret` env vars is in scope)
- Cloud sync

## Verification Expectations

- Create a focused `plans/v3-<topic>.md` file for each item (or tight batch) as execution begins.
- Backend changes require `npm run test:api` (with new specs under `test/backend/`).
- UI changes get focused Playwright specs under `test/ui/` (and benefit from Wave 1 failure screenshots!).
- Items **#3, #8, #9, #10, #11, and #12** must satisfy `security-gate` review (no shell exec for cURL, no XSS sinks, no plaintext secret persistence for Auth/`is_secret`, no cross-user data leakage, parameterized SQL only, no secrets in audit logs).
- Run `npm run typecheck` and `npm run build` before merging PRs to `main`.
