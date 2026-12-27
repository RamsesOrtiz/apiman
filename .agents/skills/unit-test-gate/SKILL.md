---
name: unit-test-gate
description: >-
  Lightweight unit-test checklist for apiman. Use after adding or modifying pure
  utility functions, parsers, validators, or calculation helpers in server/src/
  or client/src/utils/ to decide whether focused node:test unit tests should be
  added or updated.
---

# Unit Test Gate (`apiman`)

`apiman` relies on **Playwright API & UI suites** for routes, SQLite, auth, RBAC, and browser flows. Do **not** write mocked unit tests for React components or Hono route handlers.

Use **`node:test` + `node:assert/strict`** (`npm run test:unit`) strictly for **pure, branch-heavy logic**.

## When a Unit Test IS Required

Add or update a test under `test/unit/` whenever you add or modify:
- **Parsers / serializers** (`curl.ts`, `wsdl.ts`, header/URL parsers).
- **Security / validation helpers** (`security.ts`, `mockValidation.ts`, XXE/CRLF/SSRF checks).
- **Template / assertion / diff evaluators** (`auth-config.ts`, `assertions.ts`, `diff.ts`, `jwt.ts`).
- **Math / ranking / URL-matching helpers** (`loadtest.ts` `percentile` / `isMockTargetUrl`).

## When to Skip Unit Tests

- Thin React UI components or styling changes (cover with Playwright UI POM specs instead).
- CRUD route handlers touching SQLite (cover with Playwright API specs instead).
- Trivial one-line getters or type-only changes.

## Command

```bash
npm run test:unit
```
