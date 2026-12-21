# API Proxy & Auth Smoke Test Plan

**Target:** `apiman` Hono Backend (`server/`)  
**Runner:** Playwright Test (`APIRequestContext` via `npx playwright test`)  
**Spec File:** `../backend/api-smoke.spec.ts`

---

## 1. Environment & Preconditions

- Server is built (`npm --prefix server run build`) and started on an isolated local test port (`127.0.0.1:3097`).
- Users are stored in SQLite. The optional one-time `users.json` importer is migration support only; the API suite bootstraps its isolated admin with `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` and creates a user through the admin API for the regular-user login check.
- `PROXY_TOKEN_SECRET` and `PROXY_TOKEN_TTL_SECONDS=3600` are provided to the isolated test server.
- No browser launch is required; tests execute directly against HTTP endpoints using Playwright's `request` fixture.

---

## 2. Core Required Scenarios

| ID | Scenario | Request | Expected Result |
| :--- | :--- | :--- | :--- |
| **AUTH-01** | Execute proxy without token | `POST /api/execute` (no `Authorization` header) | `401 Unauthorized`, `{ error }` |
| **AUTH-02** | Generate token with wrong password | `POST /api/auth/token` (`{ username, password: "wrong" }`) | `401 Unauthorized`, `{ error }` |
| **AUTH-03** | Generate token with valid credentials | `POST /api/auth/token` (valid `username` & `password`) | `200 OK`, `{ token, tokenType: "Bearer", expiresIn: 3600 }` |
| **PROXY-01** | Execute proxy with valid Bearer token | `POST /api/execute` (`Authorization: Bearer <token>`, `GET` `/api/health`, `allowPrivateNetwork: true`) | `200 OK`, `{ status: 200, body: '{"ok":true}', timeMs >= 0, sizeBytes: 11 }` |

---

## 3. Additional Relevant API & Security Smoke Tests

### Health & Authentication Edge Cases
| ID | Scenario | Request | Expected Result |
| :--- | :--- | :--- | :--- |
| **HEALTH-01** | Public health check | `GET /api/health` (no auth) | `200 OK`, `{ ok: true }` |
| **AUTH-04** | Execute proxy with malformed/tampered token | `POST /api/execute` (`Authorization: Bearer invalid.token`) | `401 Unauthorized`, `{ error }` |
| **AUTH-05** | Generate token with missing credentials | `POST /api/auth/token` (`{ username: "" }`) | `400 Bad Request`, `{ error }` |
| **AUTH-06** | Local UI session lifecycle | `POST /api/auth/session`, session-backed `POST /api/execute`, then `POST /api/auth/logout` | HttpOnly cookie created without returning the bearer token; proxy access works until logout and is rejected afterward |
| **AUTH-07** | Login from non-local origin | `POST /api/auth/session` with an untrusted `Origin` | `403 Forbidden`, no session cookie |
| **AUTH-08** | Login with an SQLite regular user | Create a regular user through `POST /api/admin/users`, then login through `POST /api/auth/session` | `200 OK`, user role, authenticated session cookie; test removes created user |

### Supported HTTP Methods and Validation

The backend allowlist and client method selector support `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS`. `METHOD-01` currently exercises successful body/header forwarding for `POST`, `PUT`, and `DELETE`; GET is exercised by the proxy health test. PATCH, HEAD, and OPTIONS are in the supported contract but do not yet have successful forwarding cases in this smoke plan.

| ID | Scenario | Request | Expected Result |
| :--- | :--- | :--- | :--- |
| **METHOD-01** | Proxy `POST`, `PUT`, `DELETE` requests | `POST /api/execute` with `method: "POST" | "PUT" | "DELETE"` against local test target (`allowPrivateNetwork: true`) | `200 OK` from proxy; upstream status/body returned accurately |
| **VAL-01** | Unsupported HTTP method | `POST /api/execute` (`method: "TRACE"`) | `400 Bad Request`, `{ error }` |
| **VAL-02** | Disallowed URL protocol | `POST /api/execute` (`url: "file:///etc/passwd"`) | `400 Bad Request`, `{ error }` |

### Security & SSRF Protections
| ID | Scenario | Request | Expected Result |
| :--- | :--- | :--- | :--- |
| **SEC-01** | Cloud metadata SSRF (IPv4) | `POST /api/execute` (`url: "http://169.254.169.254/latest/meta-data"`, `allowPrivateNetwork: true`) | `403 Forbidden`, `{ error }` |
| **SEC-02** | Cloud metadata SSRF (IPv4-mapped IPv6) | `POST /api/execute` (`url: "http://[::ffff:169.254.169.254]/"`, `allowPrivateNetwork: true`) | `403 Forbidden`, `{ error }` |
| **SEC-03** | Private network blocked by default | `POST /api/execute` (`url: "http://127.0.0.1:3097/api/health"`, no `allowPrivateNetwork`) | `403 Forbidden`, `{ error }` |
| **SEC-04** | Private IPv6-mapped loopback blocked by default | `POST /api/execute` (`url: "http://[::ffff:127.0.0.1]:3097/api/health"`, no `allowPrivateNetwork`) | `403 Forbidden`, `{ error }` |
| **SEC-05** | CRLF header injection blocked | `POST /api/execute` (`headers: { "X-Test": "bad\r\nvalue" }`) | `400 Bad Request`, `{ error }` |

---

## 4. Execution Command

```bash
npm run test:api
```
