---
name: proxy-endpoint
description: >-
  Guide for building and extending Hono backend proxy endpoints in apiman/server.
  Use when adding or modifying HTTP request execution, timing measurement,
  header forwarding, error handling, Feature Access guards, or response formatting.
---

# Hono Proxy Endpoint Guide

Use this skill when working on `server/src/` (especially `proxy.ts`, `index.ts`, `data-api.ts`, and `server/src/routes/`).

## Guidelines

1. **Reuse `executeProxyRequest` (`server/src/proxy.ts`):** Do not call raw `fetch` directly for user-configured URLs. Always route through `executeProxyRequest(payload, c.req.raw.signal)` so SSRF blocking, DNS pinning, redirect header stripping, CRLF sanitization, timeouts, byte caps, and client abort propagation remain enforced.
2. **Request & Response Shape:**
   - Accept `{ method, url, headers, body, auth, allowPrivateNetwork }`; validate `method` against `ALLOWED_METHODS` and `url` as `http://` or `https://` (`400` on invalid input).
   - Return `{ status, statusText, timeMs, sizeBytes, headers, body }` as JSON; capture `timeMs` with `performance.now()` and `sizeBytes` with `Buffer.byteLength(bodyText, 'utf8')`.
3. **Headers & Auth Separation:**
   - Strip hop-by-hop headers (`host`, `content-length`, `transfer-encoding`, `connection`) and reject `\r`/`\n`.
   - Never expose decrypted `auth` credentials, `is_secret` env values, `password_hash`, raw session IDs, or SQLite errors in responses.
   - Authenticated/CSRF-protected APIs live inside `createDataApi()` (`server/src/data-api.ts`) behind `requireFeature(...)` (`server/src/features.ts`). Public/local responder routes (e.g., future `/api/mock/:name`) must be mounted on `app` **before** `app.route('/api', createDataApi())`.
4. **Error Handling:** Map validation errors to `400`/`403`, cross-user ownership failures to `404`, conflicts to `409`, upstream failures to `502`/`504`, and aborted requests cleanly via `ProxyAbortedError`.
5. **Database Access:** Keep SQL parameterized behind `server/src/db.ts`; wrap multi-row writes in transactions; add new numbered files under `db/config/migrations/`.

## Verification

Run `npm run test:api -- --workers=3` (builds `server/` and runs all isolated API specs). Remind the user to run `npm run typecheck` and `npm run build` locally (per `AGENTS.md`).
