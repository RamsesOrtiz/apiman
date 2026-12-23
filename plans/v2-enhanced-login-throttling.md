# v2 Plan: Enhanced Login Throttling

**Status:** Completed (2026-12-22 — `npm run test:api`: `22 passed`, including `AUTH-THROTTLE`)  
**Parent plan:** [v2-mvp-plan.md](v2-mvp-plan.md)  
**Schema impact:** New migration `db/config/migrations/003_login_throttle.sql` (if persisted in SQLite)

## Goal

Harden login throttling beyond the current in-memory `Map<string, number[]>` keyed by `username + x-forwarded-for`, so brute-force limits survive server restarts, cannot be trivially bypassed by varying username/IP headers, and are covered by dedicated Playwright API tests.

## Current State

In `server/src/index.ts`:
- `const loginFailures = new Map<string, number[]>();`
- Keyed by `${username.toLowerCase()}|${ip?.split(',')[0]?.trim() || 'local'}`.
- Limit: `5` failures within `15 * 60_000` ms (`15 minutes`), returning `429`.
- **Gaps:**
  1. In-memory only — restarting the server resets all counters.
  2. `x-forwarded-for` is trusted blindly; a client can spoof rotating `X-Forwarded-For` headers to bypass the per-`username + IP` key on a local server.
  3. No **per-username** global cap (or progressive backoff) across IPs, and no **per-IP** cap across usernames (password spraying).
  4. Map entries for inactive keys are never pruned, which could grow unboundedly under synthetic usernames.
  5. No dedicated Playwright API test asserts `429` throttling behavior (currently only mocked in `test/ui/login/should-handle-rate-limit-429-response.spec.ts`).

## Proposed Changes

### Database (`db/config/migrations/`)
- Add **`003_login_throttle.sql`**:
  ```sql
  CREATE TABLE login_attempts (
    key TEXT PRIMARY KEY,
    fail_count INTEGER NOT NULL DEFAULT 0,
    first_failed_at INTEGER NOT NULL,
    last_failed_at INTEGER NOT NULL,
    blocked_until INTEGER
  );
  CREATE INDEX login_attempts_blocked_idx ON login_attempts(blocked_until);
  ```
  *(Note: `first_failed_at`, `last_failed_at`, `blocked_until` are epoch-ms integers like `sessions.expires_at` / `sessions.last_seen_at` for fast atomic window arithmetic, or UTC ISO `TEXT` if preferred for consistency — document the choice in the migration README.)*

### Backend (`server/`)
- **Create `server/src/rate-limit.ts`:**
  - Encapsulate all throttling checks using parameterized prepared statements on `login_attempts`:
    - Check **two keys** on every login attempt (`POST /api/auth/token` and `POST /api/auth/session`):
      1. **Username + client key** (`user-ip:<lower(username)>|<ip>`): e.g., `5` failures per `15 min` → `429`.
      2. **Username-only key** (`user:<lower(username)>`): higher threshold (e.g., `15` failures per `15 min`) so spoofing `X-Forwarded-For` cannot allow unlimited attempts against one account.
      3. **IP-only key** (`ip:<ip>`): higher threshold (e.g., `20` failures per `15 min`) to mitigate username spraying.
    - Configurable via env vars with safe defaults (`APIMAN_LOGIN_MAX_ATTEMPTS`, `APIMAN_LOGIN_WINDOW_MS`).
    - Return `{ allowed: boolean; retryAfterSeconds: number }`.
    - On successful login: clear the `user-ip` and `user` keys inside the handler.
    - On failed login: atomically increment `fail_count` in a transaction, set `blocked_until` when threshold is reached, and prune stale rows.
    - **Trust proxy safety:** Only read `x-forwarded-for` when explicitly enabled (e.g., `APIMAN_TRUST_PROXY=true`); otherwise use the socket remote address (via Hono/Node server) or `'local'`.
- **`server/src/index.ts`**
  - Replace the in-memory `loginFailures` map with `rate-limit.ts` helpers in both `POST /api/auth/token` and `POST /api/auth/session`.
  - Include `Retry-After: <seconds>` header on `429` responses.
  - Call `pruneLoginAttempts()` inside `removeExpiredSessions()` (every 15 minutes).
  - Never allow `429` responses to leak whether the username exists.
  - Optional: consider reusing a stricter per-user limiter for `POST /api/account/password` once [v2-self-service-password-change.md](v2-self-service-password-change.md) is built.

### Testing (`test/backend/`)
- Add **`test/backend/login-throttling.spec.ts`** (or add a dedicated test block in `api-smoke.spec.ts`):
  - **Note on isolation:** Use a dedicated disposable username (e.g., a freshly created temp user or unknown username like `throttle-check-<timestamp>`) so throttling tests never lock out the shared admin account used by other tests!
  - Assert first 5 invalid attempts return `401` (same generic message).
  - Assert the 6th attempt returns `429` with a `Retry-After` header and does **not** expose account existence.
  - Assert rotating `X-Forwarded-For` headers cannot bypass throttling when `APIMAN_TRUST_PROXY` is unset (and/or respects the username-only cap).
  - Verify throttling persists across a server restart (similar pattern to `test/backend/session-restart.spec.ts`) — using the isolated `APIMAN_DB_PATH`.
  - Assert successful login clears failure counters for another temp user (e.g., 4 failures → 1 valid login → subsequent single failure returns `401`, not `429`).

## Security Considerations

- Identical `401` and `429` messages for existing vs. unknown usernames (prevents username enumeration).
- Never store passwords or raw request payloads in `login_attempts`.
- Parameterized prepared statements only.
- Clean up stale rows automatically so the table stays small.

## Verification

- Run `npm run test:api` from the repo root (all existing tests + new login throttling tests pass with 0 skipped).
- Confirm no temporary DB files remain in `tmp/` after the test run.
