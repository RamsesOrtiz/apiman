---
name: proxy-endpoint
description: >-
  Guide for building and extending Hono backend proxy endpoints in apiman/server.
  Use when adding or modifying HTTP request execution, timing measurement,
  header forwarding, error handling, or response payload formatting.
---

# Hono Proxy Endpoint Guide

Use this skill when working on `server/src/` to execute user-defined HTTP requests on behalf of the browser client.

## Guidelines

1. **Request Payload Shape:** Accept `{ method, url, headers, body }` as JSON, validate `method` (`GET`, `POST`, `PUT`, `DELETE`, etc.) and `url` (must be valid `http://` or `https://`), and return `400` with a clear error message if invalid.
2. **Timing & Size Measurement:**
   - Capture `const start = performance.now();` immediately before `fetch(url, init)`.
   - Compute `const timeMs = Math.round(performance.now() - start);` after reading the response body.
   - Compute `sizeBytes` using `Buffer.byteLength(bodyText, 'utf8')`.
3. **Header Handling:**
   - Forward user-supplied headers as a plain record, stripping hop-by-hop headers like `host` or `content-length` if needed.
   - Only attach `body` for methods that support a body (skip `GET` and `HEAD`).
4. **Error Handling:** Wrap upstream `fetch` calls in `try/catch` so network failures, DNS errors, or timeouts return a structured JSON error (e.g., `502` or `{ error: message }`) without crashing the server.
5. **Response Shape:** Return `{ status, statusText, timeMs, sizeBytes, headers, body }` as JSON.

## Verification

Run `npm --prefix server run typecheck` and `npm --prefix server run build`.
