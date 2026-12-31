# Final Security & Quality Audit

**Audit date:** 2026-12-31  
**Status:** Complete; one accepted residual disclosure risk  
**Scope:** Current working tree after the v10 and review follow-up changes. Static review plus unit, API, and UI test runs.

## Final Assessment

The prior unbounded authenticated-body gap is closed by a 256 KiB default limit on mutating authenticated data routes, with explicit higher limits on large request/import/SOAP/mock endpoints. The new API regression spec exercises representative small-cap routes and expects `413` JSON responses. `test:all` now includes unit, API, and UI suites. Unit coverage now includes URL/private-IP classification, auth config validation, and URL/Params synchronization.

The project remains well separated into React client, Hono server, and SQLite storage. The route/component organization is sensible for the current feature set. `client/src/App.tsx` still carries substantial orchestration and mutation state; future changes can move feature-specific mutation flows into hooks without requiring a structural rewrite.

The registration and password-reset request flows still return `409` for duplicate or existing account state. This reveals whether a username/email is already registered or has an open request. The owner has explicitly chosen to retain these responses. Treat this as an accepted P2 information-disclosure risk, not as a remediated finding. The tests currently encode that decision.

## Test Evaluation & Results

- **Unit:** `npm run test:unit` — **31 passed, 0 failed** across 7 files. It also compiled the server successfully. Node emitted `MODULE_TYPELESS_PACKAGE_JSON` warnings for test files because the root package does not declare ESM; this did not affect results.
- **API:** `npm run test:api -- --workers=3` — **48 passed**. Includes the new authenticated request-body-limit checks.
- **UI:** `npm run test:ui -- --workers=3` — **52 passed**.
- **Aggregate command:** `test:all` now runs unit, API, then UI.
- **Staged-file safety:** `npm run security:precommit` — passed.
- `npm run typecheck`, client `npm run build`, and dependency audits were not run. Follow the project rule to have the owner run typecheck/build before merging; no dependency manifests/lockfiles were changed for this review follow-up.

## Security Review

- **Proxy/SSRF:** HTTP(S) protocol checks, metadata/private-address controls, DNS validation/pinning, redirect revalidation, cross-origin credential stripping, timeouts, and bounded request/response bodies remain in place.
- **Frontend:** Static scan found no `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `new Function`, or `eval` sinks. Inspected browser `fetch` calls target same-origin `/api/*` routes.
- **Data access:** Reviewed routes use prepared SQL statements; ownership/Feature Access checks remain server-side. The additional authenticated-body limit middleware executes after auth and before route handlers.
- **Registration:** Accepted P2 account/pending-request enumeration risk described above.
- **Secrets/dependencies:** The staged-file safety check passed. No dependency audit was run.

## Remaining Improvements

1. Reconsider uniform responses for registration and forgot-password requests if the owner decides to remove account enumeration. Preserve duplicate suppression while returning one response for all valid inputs.
2. ~~Consider setting an ESM package scope for `test/unit/` to remove Node's module-type warnings without changing runtime behavior.~~ **Done (2026-12-31):** added `test/unit/package.json` (`{ "type": "module" }`); `npm run test:unit` now passes `31/31` with zero warnings.
3. Continue extracting cohesive feature state/actions from `App.tsx` as it changes.
4. Keep `ARCHITECTURE.md` counts in sync with tracked files after the v10 working tree is committed.

## Verification Record

Checks run for this audit:

```text
npm run test:unit                 31 passed
npm run test:api -- --workers=3   48 passed
npm run test:ui -- --workers=3    52 passed
npm run security:precommit        passed
```

The first sandboxed unit and precommit attempts failed before checks could start because Node could not spawn child processes (`EPERM`). Both commands were rerun with elevated execution and passed. API/UI suites ran in isolated Playwright configurations and passed. Port inspection found no listeners left on the project test/dev ports.
