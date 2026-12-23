# apiman v3 MVP plan

**Created:** 2026-12-22
**Completed:** 2026-12-23
**Status:** Completed (all 12/12 items across Waves 1–3 plus code-review and RBAC hardening implemented; detailed wave plan files removed)
**Progress index:** [PROGRESS.md](PROGRESS.md)

## Purpose

Track the completed v3 MVP scope for `apiman` on branch `feat/v3-mvp`. The three detailed wave plan files (`v3-wave-1-plan.md`, `v3-wave-2-plan.md`, `v3-wave-3-plan.md`) were removed on 2026-12-23 after implementation and verification, mirroring the v2 cleanup.

## Owner Scope Decisions

- **Encryption:** Targeted field-level AES-256-GCM (`server/src/crypto.ts`, `APIMAN_DATA_KEY`) for `auth_encrypted` and `is_secret` environment variables. Losing `APIMAN_DATA_KEY` makes encrypted fields unrecoverable while leaving non-encrypted data intact (graceful decrypt error state in UI).
- **Out of v3:** Multiple workspaces per user, shared/team workspaces, full-database encryption at rest, and cloud sync.

## Completed v3 Features (12/12)

### Wave 1 — Diagnostics, Reliability & Security Hardening
- [x] **Test diagnostics:** UI failure screenshots (`screenshots/` ignored and blocked in `scripts/check-staged-sensitive-files.mjs`) and separated `test-results/{api,ui}` outputs.
- [x] **CodeMirror body-editor lag fix:** Replaced `setRequestBody('')` with `replaceRequestBody('')` on clear/new/sign-out.
- [x] **Redirect & password-change hardening:** Stripped `Proxy-Authorization`, `Cookie`, `X-API-Key`, custom API-key headers, and body-describing headers on redirects (`SEC-06`); added per-user throttling on `POST /api/account/password` (`AUTH-PW-THROTTLE-01`).
- [x] **Response Download button:** Pretty-printed `.json` download with `.txt`/content-type fallback beside Copy/Compare.
- [x] **Saved search & in-flight Cancel:** Filter box in `SavedPanel`; `AbortController` **Cancel** button wired to server-side upstream abort propagation (`ProxyAbortedError`).

### Wave 2 — Maintainability & Client Tools
- [x] **Modular `App.tsx` refactor:** Split into focused components (`AppHeader`, `RequestToolbar`, `RequestEditorPane`, `ResponsePane`, `Sidebar`, `UsersDialog`, `LoginScreen`, `ui`) and hooks (`useEnvironments`, `useHistory`, `useSavedRequests`, `useRequestRunner`, `useMediaQuery`).
- [x] **Expanded Playwright UI regression specs:** Added specs for Saved CRUD/reordering, `UsersDialog` self-management guard, `ChangePasswordDialog`, smart Save/Update states, mobile `360×640` workbench, and `{{var}}` highlighting.
- [x] **Web Token (JWT Decoder) view:** Client-side Base64URL decoder (`utils/jwt.ts`, `WebTokenView.tsx`) with `"Decoded only — signature NOT verified"` badge and `exp`/`iat`/`nbf` timing status.

### Wave 3 — Encrypted Auth, cURL & Environments (SQLite schema v5)
- [x] **AES-256-GCM helper:** `server/src/crypto.ts` (`v1:<iv>:<tag>:<ciphertext>`, hex/base64/base64url/HKDF key support) + `CRYPTO-01`/`CRYPTO-02` specs.
- [x] **Structured encrypted Auth tab (`004_encrypted_auth.sql`):** `auth_encrypted` on `saved_requests` and `request_history`; `Bearer`, `Basic`, `API Key` support (`AuthEditor.tsx`, `auth-config.ts`, `AUTH-CFG-01`).
- [x] **cURL import & export:** Pure-string tokenizer `parseCurl`/`toCurl` (`utils/curl.ts`, `ImportCurlModal.tsx`) supporting `{{var}}` URLs, POSIX double-quote escapes, `Basic` auth extraction, and redacted export.
- [x] **Environments & Variables (`005_environments.sql`):** Per-user `environments` & `environment_variables` tables with encrypted `is_secret` values (preserved across key renames by `id`), server-side `{{var}}` substitution (including templated `api-key` header names), `EnvironmentsDialog.tsx`, and URL/Body `{{var}}` highlighting.

## Post-Wave Hardening & Review Fixes (2026-12-23)

- [x] **Admin Users self-management guard:** Blocked `PATCH /api/admin/users/:id` and `POST /api/admin/users/:id/password` for `actorId === targetId` (`409`); disabled self-management controls on the signed-in admin's row in `UsersDialog`.
- [x] **Backend modularization & security fixes:** Split `server/src/data-api.ts` into `server/src/routes/{admin,saved,history,environments,shared}.ts`; centralized sessions (`session.ts`); added `PUT` to CSRF `Origin` check; env-configurable `APIMAN_ALLOWED_ORIGINS` and documented `APIMAN_TRUST_PROXY`; incremental byte-limit guard in `GET /api/history/export`; `auth` & custom API-key header redaction in TXT exports; safe UTF-8 history truncation and `rowid DESC` tie-breaker; `bodyLimit` on `PATCH /api/admin/users/:id`; deduplicated `rate-limit.ts` and `historyLimit`.
- [x] **UI consistency & build optimization:** Migrated all remaining dialogs (`AuditLogDialog`, `ChangePasswordDialog`, `ExportHistoryModal`, `UsersDialog`) onto `ModalFrame`; added `environment.*` actions to `AuditLogDialog`; disabled empty/no-op action buttons (`Send`, `cURL`, `Import`, `Clear both`, `Compare`); hoisted CodeMirror `extensions` constants in `CompareView`; added Vite `manualChunks` (`react`, `codemirror`) and `.editorconfig`.

## Final Verification Snapshot

- `npm run security:precommit`: **passed**.
- `npm audit --audit-level=high` (root, `server/`, `client/`): **0 vulnerabilities**.
- Static XSS / type-escape scan (`client/src/`, `server/src/`): **0 hits**.
- `npm run test:api`: **32 passed** (commit `f3b363c`).
- `npm run test:ui`: **33 passed** (commit `f3b363c`).
- Pre-merge owner check: run monorepo `npm run typecheck` and `npm run build` before merging `feat/v3-mvp` → `main`.
