# apiman v3 — Wave 3 Plan (Encrypted Auth, cURL & Environments)

**Created:** 2026-12-23  
**Status:** Completed (2026-12-23 — `npm run test:api`: `32 passed`, `npm run test:ui`: `32 passed`)  
**Parent plan:** [v3-mvp-plan.md](v3-mvp-plan.md)  
**Schema impact:** Migrations `004_encrypted_auth.sql` and `005_environments.sql`

## Goal

Ship the core v3 persistence and productivity features using a single shared **field-level AES-256-GCM** encryption helper: structured encrypted **Auth tab** credentials, safe client-side **cURL import / copy**, and per-user **Environments & Variables** (`{{var}}`) with encrypted `is_secret` values.

---

## Item 9: Shared Field-Level Encryption Helper (`AES-256-GCM`)

### Current State
- No symmetric encryption helper exists in `server/src/`.
- Secrets stored in `saved_requests`/`request_history` are currently plaintext in SQLite.
- `APIMAN_DATA_KEY` is not yet defined in `.env.example`.

### Proposed Changes
- **`server/src/crypto.ts`** (Node built-in `node:crypto`, zero new dependencies):
  - Read `APIMAN_DATA_KEY` from env (accept 32-byte hex or base64, or derive a 32-byte key via `crypto.hkdfSync` with explicit salt/info when a strong passphrase `>= 16` chars is provided).
  - Fail cleanly with an explicit `CryptoConfigError` if `APIMAN_DATA_KEY` is missing when encrypting/decrypting. (Wait: keep health/non-encrypted flows able to start or validate loudly at startup — **recommended:** log a clear warning or require `APIMAN_DATA_KEY` in `.env` when saving encrypted values; document in `.env.example` and `README.md`.)
  - `encryptSecret(plaintext: string): string` → versioned envelope `v1:<iv_b64url>:<authTag_b64url>:<ciphertext_b64url>` using random 12-byte IV and 16-byte GCM auth tag per write.
  - `decryptSecret(envelope: string): string` → validates `v1:` prefix, verifies GCM auth tag (rejecting any tampering), returns plaintext.
  - Never include raw keys, IVs, ciphertexts, or plaintexts in error messages or logs.
- **`.env.example` & `README.md`:**
  - Document `APIMAN_DATA_KEY` generation (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
  - Document backup warning: losing `APIMAN_DATA_KEY` makes encrypted Auth and `is_secret` environment variables unrecoverable (while non-encrypted URLs, headers, and history remain readable).

### Security Considerations
- AES-256-GCM authenticated encryption with unique random 96-bit IV per value.
- Tampering or wrong key fails loudly with a safe generic error (never silent garbage output).
- Zero new npm dependencies.

### Verification
- **`test/backend/crypto.spec.ts`:** Unit/API checks verifying round-trip encryption/decryption, unique ciphertexts for identical plaintexts, tamper rejection (flipped bit in ciphertext/tag/IV), wrong-key rejection, and invalid envelope rejection.

---

## Item 10: Request Auth Tab UI & Encrypted Persistence (`004`)

### Current State
- `ProxyAuthConfig` (`none`, `bearer`, `basic`, `api-key`) is already defined in `server/src/types.ts` and handled by `applyAuthHeader()` in `server/src/security.ts` / `server/src/proxy.ts`.
- `client/src/App.tsx` (or extracted `RequestPane`) has no **Auth** tab.
- `saved_requests` and `request_history` have no `auth_encrypted` column.

### Proposed Changes
- **Migration `db/config/migrations/004_encrypted_auth.sql`:**
  - Add nullable `auth_encrypted TEXT` column to `saved_requests` and `request_history`.
- **Backend (`server/src/data-api.ts`, `server/src/index.ts`):**
  - Validate incoming `auth` object (`none` | `bearer` | `basic` | `api-key`) with CRLF/length checks matching `applyAuthHeader()`.
  - On `POST/PATCH /api/workspaces/:id/requests` and `/api/requests/:id`: encrypt non-`none` `auth` via `encryptSecret(JSON.stringify(auth))` into `auth_encrypted`; store `NULL` for `none`.
  - On `POST /api/execute` history insert: encrypt `payload.auth` into `request_history.auth_encrypted`.
  - On `GET /api/requests/:id` and `GET /api/history/:id`: decrypt `auth_encrypted` into `auth` (never return raw `auth_encrypted`!). If decryption fails (e.g. rotated/missing key), return `auth: { type: 'none' }` plus `authDecryptError: true` so the request stays inspectable without crashing.
  - On `GET /api/history/export`: exclude/redact `auth` credentials by default when `redact=true` (consistent with sensitive header redaction).
- **Frontend (`RequestPane` + `App.tsx`):**
  - Add **Auth** tab (`Params` | `Auth` | `Headers` | `Body`).
  - Selector: **None**, **Bearer Token**, **Basic Auth** (`username` + `password`), **API Key** (`headerName` + `value`).
  - Mask secret inputs (`type="password"`) with a reveal toggle button.
  - Include `auth` in `buildRequestFingerprint()` (smart Save/Update dirty tracking), `/api/execute`, save/update, and history/saved restore.

### Security Considerations
- Raw `auth_encrypted` blobs are never returned from any API.
- Secrets never logged in `audit_events` and never stored in `localStorage`/`sessionStorage`.
- Cross-user ownership checks (`404`) apply identically to all saved/history auth reads and writes.

### Verification
- **`test/backend/auth-config.spec.ts`:** Save/update/restore each auth type (`bearer`, `basic`, `api-key`, `none`), verify SQLite stores ciphertext (not plaintext secret), verify `/api/execute` sends the expected header to a local echo server, verify `GET /api/history/export?redact=true` masks auth secrets, and verify cross-user `404`.
- **`test/ui/workbench/request-auth-tab.spec.ts`:** Configure Bearer/Basic/API Key auth in the **Auth** tab, send against local echo server, save & reload, verify Auth tab restores properly.

---

## Item 11: cURL Import & Copy as cURL

### Current State
- No cURL import or copy-as-cURL functionality exists.

### Proposed Changes
- **`client/src/utils/curl.ts`** (pure string tokenizer — **zero `eval` or shell execution!**):
  - `parseCurl(command: string)`: handles line continuations (`\` + newline), single/double quotes, `-X` / `--request`, URLs (positional or `--url`), `-H` / `--header`, `-d` / `--data` / `--data-raw` / `--data-binary` (defaulting method to `POST` when body present without `-X`), `-u` / `--user` (populates `basic` auth), and detects `Authorization: Bearer ...` (populates `bearer` auth). Rejects non-HTTP(S) URLs and malformed input with a clear error message.
  - `toCurl({ method, url, headers, body, auth, redactSecrets })`: generates safe, single-quote-escaped POSIX `curl` command (with optional secret redaction defaulting to **true** when copying).
- **UI (`RequestBar` + `ImportCurlModal.tsx`):**
  - Add **Import cURL** button opening a lightweight modal with textarea, validation errors, and **Import** button (replaces current request fields cleanly).
  - Add **Copy as cURL** button (or compact dropdown: `Copy as cURL (redacted)` / `Copy as cURL (include secrets)`).

### Security Considerations
- **Pure parser only:** never execute pasted cURL commands or invoke a shell.
- Single-quote escaping when generating cURL so copied commands cannot inject shell metacharacters.
- Default to redacting secrets on export/copy.

### Verification
- **`test/ui/workbench/curl-import-export.spec.ts`:** Import a multi-line `curl` with method, headers, Bearer auth, and JSON body → verify URL, method, Params, Headers, Auth, and Body populate accurately; reject invalid/non-HTTP input; verify **Copy as cURL** produces valid output.

---

## Item 12: Environments & Variables (`005`)

### Current State
- No environments or `{{variable}}` substitution exist; users must edit full URLs and tokens manually when switching Dev/Staging/Prod.

### Proposed Changes
- **Migration `db/config/migrations/005_environments.sql`:**
  ```sql
  CREATE TABLE environments (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX environments_owner_idx ON environments(owner_user_id);

  CREATE TABLE environment_variables (
    id TEXT PRIMARY KEY,
    environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_encrypted TEXT,
    value_plain TEXT,
    is_secret INTEGER NOT NULL DEFAULT 0 CHECK (is_secret IN (0, 1)),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX env_vars_unique_key_idx ON environment_variables(environment_id, key);
  ```
- **Backend (`server/src/data-api.ts`):**
  - Per-user CRUD (all cross-user access returns `404`):
    - `GET /api/environments` (returns environments + variable count)
    - `POST /api/environments` (`{ name }`)
    - `PATCH /api/environments/:id` (`{ name?, isActive? }` — setting `isActive: true` unsets others for that user inside a transaction)
    - `DELETE /api/environments/:id`
    - `GET /api/environments/:id` (returns variables; for `is_secret = 1`, decrypts for owner use or returns masked flag — **recommended:** return `hasValue: true` and `value: ''` by default with an explicit reveal endpoint or decrypt only during server-side substitution if preferred; confirm UX!)
    - `PUT /api/environments/:id/variables` (replaces variable list atomically; encrypts `is_secret = 1` rows into `value_encrypted` and leaves `value_plain = NULL`; vice versa for non-secret rows; preserves existing encrypted value when client submits unchanged masked sentinel!).
  - **Variable substitution:** Substitute `{{varName}}` on the **client** for non-secret vars or on the **server** in `/api/execute` before calling `executeProxyRequest()` (server-side substitution using the user's active environment keeps `is_secret` values completely off the wire once saved — **strongly recommended**!).
  - Return clear `400` or warning metadata if an unresolved `{{var}}` remains in the target URL.
- **Frontend:**
  - Compact active-environment selector dropdown in the Request toolbar (`No environment` | `Dev` | `Staging` | `Prod` + **Manage** button).
  - `EnvironmentsDialog.tsx` modal to create/rename/delete environments and edit variables (`enabled`, `key`, `value`, `is_secret` toggle with masked password input).

### Security Considerations
- Strict per-user ownership on every environment and variable route (`404` for cross-user IDs).
- `is_secret` variables are encrypted with `server/src/crypto.ts` (AES-256-GCM) and never stored plaintext in SQLite or `localStorage`/`sessionStorage`.
- Server-side substitution validates substituted URLs/headers through the exact same SSRF, metadata, and CRLF checks in `server/src/proxy.ts` and `server/src/security.ts`.
- Never log resolved secret values in `audit_events`.

### Verification
- **`test/backend/environments.spec.ts`:** Full CRUD, active environment switching, secret encryption verification in SQLite, cross-user `404` isolation, server-side `{{var}}` substitution into URL/headers/body/auth against a local echo server, and SSRF validation still blocking a secret/var pointing to `169.254.169.254`.
- **`test/ui/workbench/environments.spec.ts`:** Create environment, add plain & secret variables, select active environment, execute request containing `{{baseUrl}}` and `{{apiKey}}`, verify response succeeds.
- Run `npm run test:all` and `security-gate` review.
