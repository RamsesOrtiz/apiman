---
name: security-gate
description: >-
  Security audit and blocking gate for the apiman repository. Use before
  accepting, committing, or finishing changes to check for secrets, SSRF/proxy
  vulnerabilities, XSS sinks, unsafe dependencies, and non-secure code, and
  block any code that violates these specifications.
---

# Security Gate (`apiman`)

Run this security check before finalizing code changes or accepting PRs. **Block** completion if any critical or high-severity rule below fails.

## 1. Secrets & Repository Hygiene (BLOCKING)

- **No committed secrets:** Scan modified files for API keys, tokens, passwords, connection strings, or private keys (`-----BEGIN .* PRIVATE KEY-----`, `ghp_`, `AIza`, `sk-`, `Bearer ` with real tokens).
- **No tracked sensitive files:** Confirm `.env`, `.env.*` (except `.env.example`), `*.db`, `*.sqlite*`, `.gemini/`, `*.tmp`, `tmp/*` (except `tmp/.gitkeep`), and `*.local` remain ignored in `.gitignore` and untracked in Git.
- **No leftover temporary files:** Ensure no `.tmp` or diagnostic log files remain in the repository root, `client/`, `server/`, or `tmp/` after checks complete.
- **Dependency audit:** Run `npm audit --audit-level=high` at root, `server/`, and `client/` whenever `package.json` or `package-lock.json` changes. Block on unmitigated `high` or `critical` vulnerabilities.

## 2. Backend Proxy Security (`server/src/`) (BLOCKING)

Because `server/` executes arbitrary HTTP requests on behalf of the UI, every proxy endpoint must enforce:

1. **Strict Protocol Allowlist:** Parse target URLs with `new URL(url)` and allow **only** `http:` and `https:`. Block `file:`, `ftp:`, `data:`, `javascript:`, etc.
2. **Metadata & SSRF Protection:**
   - **Always block** cloud metadata endpoints (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`).
   - Flag/gate private-network targets (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `::1`, `fc00::/7`) so they are only allowed when explicitly intended for local API development.
3. **Header Sanitization:**
   - Reject header names or values containing `\r` or `\n` (CRLF injection).
   - Strip hop-by-hop headers (`host`, `connection`, `content-length`, `transfer-encoding`, `keep-alive`, `upgrade`).
4. **Timeouts & Payload Limits:**
   - Enforce an upstream timeout (e.g., `AbortSignal.timeout(30_000)`).
   - Enforce a maximum request/response body size limit so large payloads cannot exhaust server memory.
5. **Local-Only Binding & Safe CORS:**
   - Bind Hono to `127.0.0.1` / `localhost` by default (never expose an unauthenticated proxy on `0.0.0.0`).
   - Restrict CORS origin to the local frontend (`http://localhost:5173`) rather than `*` in hardened/production configs.
6. **No Information Leakage:** Catch upstream errors and return sanitized JSON messages—never return stack traces, internal file paths, or `process.env` values to the client.

## 3. Frontend Security (`client/src/`) (BLOCKING)

1. **No XSS Sinks:** Block any use of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval()`, or `new Function()`. Render all API response bodies and headers as plain text or inside CodeMirror.
2. **Proxy-First Enforcement:** Never call `fetch()` directly against user-configured target URLs from the browser; route all target requests through `/api/*`.
3. **TypeScript Strictness:** No `@ts-ignore` or `any` to bypass input validation.

## 4. Verification Commands

Run from the repository root (`apiman/`):

```bash
npm run typecheck
npm run build
npx playwright test test/backend/api-smoke.spec.ts
npm audit --audit-level=high
npm --prefix server audit --audit-level=high
npm --prefix client audit --audit-level=high
```

Run `npx playwright test test/backend/api-smoke.spec.ts` ([api-smoke.spec.ts](../../test/backend/api-smoke.spec.ts)) whenever `server/src/`, auth, or proxy security rules are modified to verify auth enforcement (`401`), SSRF/metadata blocking (`403`), and CRLF header rejection (`400`).

## Blocking Policy

If any check in Sections 1–3 fails:
- **Do not** approve or mark the task complete.
- Report the exact file, line number, violated rule, and required fix.
- Re-run the checks after remediation until all rules pass.
