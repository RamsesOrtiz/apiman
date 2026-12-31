# APIman Test Suite

Playwright runs two isolated suites against temporary SQLite databases inside `tmp/playwright/` (automatically cleaned after each run):

- **Backend API suite (`test/backend/`):** `npm run test:api` (or `npm run test:api -- --workers=3`) — covers auth, crypto, SSRF/redirects, throttling, RBAC, history export, environments, reordering, portability, Feature Access, session restart/import, and Runner. All dedicated-port specs use ephemeral port `0`.
- **UI POM suite (`test/ui/`):** `npm run test:ui -- --workers=3` — 100% migrated onto Page Objects (`test/ui/pages/`), Playwright fixtures (`test/ui/fixtures.ts`), API seeding (`test/ui/helpers/api.ts`), and `.env`-driven `test/ui/config.ts` (`PLAYWRIGHT_UI_*`). Each worker slot uses its own admin account (`uiadmin` on worker `0`, `uiadmin-w<N>` on workers `1+`).

The **unit suite** is `npm run test:unit`; it builds the server and runs Node 24's built-in test runner over `test/unit/*.test.ts`. The current unit tests cover assertions, URL/IP and auth configuration validation, URL/Params synchronization, WSDL parsing, document exports, password generation, and shared server/client utilities.

`npm run test:all` runs all three suites in sequence: `test:unit`, `test:api`, and `test:ui`.

## Test Plans & Audits

- [API Proxy Smoke Plan](plans/api-proxy-smoke.md) — baseline v1 proxy smoke scenarios.
- [UI Login Test Plan](plans/ui-login.plan.md) — 19 login/session scenarios.
- [Test Suite Review](plans/test-suite-review.md) — historical v5-era quality audit and completed improvements.
