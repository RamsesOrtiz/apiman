# UI Login Test Plan

## Application Overview

The `apiman` login flow gates the local API workbench behind a persistent SQLite-backed session cookie (`apiman_session`, `HttpOnly; SameSite=Strict; Path=/api`). On initial load, the React client checks `GET /api/auth/session`; unauthenticated users see the `LoginScreen` (`Sign in to continue`), which submits credentials to `POST /api/auth/session` with `X-Apiman-Client: local-ui`, confirms the session via a follow-up `GET /api/auth/session`, and reloads into the workbench. Authenticated users see the account menu for their role (`admin` sees **Users**; `user` does not) and can sign out via **Log out** (`POST /api/auth/logout`). No credentials, tokens, or request data are stored in `localStorage` or `sessionStorage`.

**Runner:** Playwright Test + `playwright-cli` (`plan → generate → heal`)  
**Scope:** UI-level login, validation, error handling, session persistence, logout, role visibility, and basic security/accessibility checks.  
**Runner setup:** From the repository root, run `npm run test:ui`. This selects the `ui` project in the root Playwright config, starts the isolated backend and Vite client with a temporary SQLite database under `tmp/playwright/ui/`, and cleans the database before and after the run. Use `npm run test:api` for the API project or `npm run test:all` to run both suites sequentially with separate reports. To inspect the seed interactively, run `npx playwright test --project=ui test/ui/seed.spec.ts --debug=cli`, attach using the printed `playwright-cli attach <session>` command, then step over the navigation before taking a snapshot.

**Implementation status (2026-12-22):** Added the isolated UI project in `test/ui/`, Chromium seed test, and one Playwright spec for each of the 19 scenarios below. The root Playwright config has separate `api` and `ui` projects; the UI project starts its backend on `127.0.0.1:3098` and Vite client on `127.0.0.1:5173`, with its SQLite database under `tmp/playwright/ui/`. The seed was inspected using `playwright-cli`. Run reports are written to `api-html-report` and `ui-html-report`; the combined command runs both suites sequentially. `npm run test:ui`: 20 passed, 0 failed.

---

## Test Scenarios

### 1. Login Page Rendering & Initial State

**Seed:** `test/ui/seed.spec.ts`

#### 1.1. should-render-login-screen-when-unauthenticated

**File:** `test/ui/login/should-render-login-screen-when-unauthenticated.spec.ts`

**Steps:**
  1. Open the app URL without an active session cookie.
    - expect: The heading `Sign in to continue` is visible.
    - expect: The `APIman logo` image and `Private workspace` label are visible.
    - expect: The `Username` textbox (placeholder `Proxy username`) is visible and focused.
    - expect: The `Password` textbox (placeholder `Proxy password`) is visible and masked (`type="password"`).
    - expect: The `Sign in` submit button is visible and enabled.
    - expect: The security note `Your sign-in uses a secure session cookie stored by the local server.` is visible.
    - expect: No error alert (`role="alert"`) is displayed.
    - expect: The workbench header, request URL input, and history sidebar are not rendered.

#### 1.2. should-show-session-check-loading-state

**File:** `test/ui/login/should-show-session-check-loading-state.spec.ts`

**Steps:**
  1. Intercept `GET /api/auth/session` with a delayed response (using `page.route` or `playwright-cli route`).
  2. Navigate to the app URL.
    - expect: The text `Checking sign-in session…` is visible while the session check is pending.
  3. Release the mocked `GET /api/auth/session` response with `{ authenticated: false }`.
    - expect: The loading text disappears and the `Sign in to continue` heading becomes visible.

---

### 2. Successful Authentication & Roles

**Seed:** `test/ui/seed.spec.ts`

#### 2.1. should-sign-in-with-valid-admin-credentials

**File:** `test/ui/login/should-sign-in-with-valid-admin-credentials.spec.ts`

**Steps:**
  1. Fill the `Username` textbox with the seeded admin username.
  2. Fill the `Password` textbox with the seeded admin password.
  3. Click the `Sign in` button.
    - expect: The button switches to a disabled `Signing in…` state while the request is in flight (if observed).
    - expect: The page reloads into the workbench (request URL input and `Send` button are visible).
    - expect: The account menu button for the admin display name is visible in the top bar.
  4. Open the account menu button.
    - expect: The menu displays `Signed in as` and the admin display name.
    - expect: The `Users` menu item is visible (admin-only).
    - expect: The `Log out` menu item is visible.

#### 2.2. should-sign-in-with-valid-regular-user-without-admin-menu

**File:** `test/ui/login/should-sign-in-with-valid-regular-user-without-admin-menu.spec.ts`

**Steps:**
  1. Fill the `Username` textbox with a seeded regular (`role: "user"`) account username.
  2. Fill the `Password` textbox with the regular account password.
  3. Click the `Sign in` button.
    - expect: The workbench loads and the account menu button shows the regular user's display name.
  4. Open the account menu button.
    - expect: The `Log out` menu item is visible.
    - expect: The `Users` menu item is not rendered.

#### 2.3. should-sign-in-with-case-insensitive-username-and-enter-key

**File:** `test/ui/login/should-sign-in-with-case-insensitive-username-and-enter-key.spec.ts`

**Steps:**
  1. Fill the `Username` textbox with the seeded username in different casing (e.g. uppercase).
  2. Fill the `Password` textbox with the valid password.
  3. Press `Enter` while focused in the `Password` textbox.
    - expect: The form submits and authenticates successfully.
    - expect: The workbench loads and the account menu button is visible.

---

### 3. Form Validation & Error Handling

**Seed:** `test/ui/seed.spec.ts`

#### 3.1. should-require-username-and-password-before-submit

**File:** `test/ui/login/should-require-username-and-password-before-submit.spec.ts`

**Steps:**
  1. Leave both `Username` and `Password` empty and click `Sign in`.
    - expect: Browser native validation prevents submission (no `POST /api/auth/session` request is sent).
    - expect: The user remains on the `Sign in to continue` screen.
  2. Fill only `Username`, leave `Password` empty, and click `Sign in`.
    - expect: Browser native validation prevents submission (no `POST /api/auth/session` request is sent).
    - expect: The user remains on the `Sign in to continue` screen.

#### 3.2. should-show-error-for-invalid-credentials

**File:** `test/ui/login/should-show-error-for-invalid-credentials.spec.ts`

**Steps:**
  1. Fill `Username` with the seeded username and `Password` with an incorrect password.
  2. Click `Sign in`.
    - expect: An alert (`role="alert"`) appears containing `Invalid username or password.`.
    - expect: The `Sign in` button returns to its enabled `Sign in` state.
    - expect: The user remains on the login screen and no workbench elements are rendered.

#### 3.3. should-show-same-error-for-unknown-username

**File:** `test/ui/login/should-show-same-error-for-unknown-username.spec.ts`

**Steps:**
  1. Fill `Username` with a non-existent username and `Password` with any value.
  2. Click `Sign in`.
    - expect: An alert (`role="alert"`) appears containing `Invalid username or password.` (does not leak whether the account exists).
    - expect: The user remains on the login screen.

#### 3.4. should-reject-disabled-user

**File:** `test/ui/login/should-reject-disabled-user.spec.ts`

**Steps:**
  1. Using an isolated test user whose `isActive` flag is disabled via the admin API, fill their valid username and password.
  2. Click `Sign in`.
    - expect: An alert (`role="alert"`) appears containing `Invalid username or password.`.
    - expect: The user remains on the login screen.

#### 3.5. should-clear-previous-error-on-new-attempt

**File:** `test/ui/login/should-clear-previous-error-on-new-attempt.spec.ts`

**Steps:**
  1. Submit invalid credentials so the `Invalid username or password.` alert is visible.
  2. Fill the valid password and click `Sign in`.
    - expect: The previous error alert is cleared when the new submission starts.
    - expect: The workbench loads cleanly after sign-in succeeds.

#### 3.6. should-handle-rate-limit-429-response

**File:** `test/ui/login/should-handle-rate-limit-429-response.spec.ts`

**Steps:**
  1. Mock `POST /api/auth/session` to return HTTP `429` with `{ "error": "Too many sign-in attempts. Try again in 15 minutes." }` (preferred over triggering live lockout state across tests).
  2. Fill valid-format credentials and click `Sign in`.
    - expect: An alert (`role="alert"`) appears containing `Too many sign-in attempts. Try again in 15 minutes.`.
    - expect: The `Sign in` button is re-enabled after the error.

#### 3.7. should-handle-session-refresh-failure-after-login

**File:** `test/ui/login/should-handle-session-refresh-failure-after-login.spec.ts`

**Steps:**
  1. Mock `POST /api/auth/session` to return `200` with `{ "authenticated": true }`.
  2. Mock the follow-up `GET /api/auth/session` to return `{ "authenticated": false }`.
  3. Fill credentials and click `Sign in`.
    - expect: An alert (`role="alert"`) appears containing `Sign-in succeeded, but the session could not be refreshed. Please try again.`.
    - expect: The user remains on the login screen.

#### 3.8. should-handle-session-check-server-error-gracefully

**File:** `test/ui/login/should-handle-session-check-server-error-gracefully.spec.ts`

**Steps:**
  1. Mock `GET /api/auth/session` to return HTTP `500`.
  2. Navigate to the app URL.
    - expect: The app exits `Checking sign-in session…` and falls back to the `Sign in to continue` login screen without crashing.

---

### 4. Session Persistence, Logout & Security

**Seed:** `test/ui/seed.spec.ts`

#### 4.1. should-persist-session-across-page-reload

**File:** `test/ui/login/should-persist-session-across-page-reload.spec.ts`

**Steps:**
  1. Sign in with valid credentials until the workbench loads.
  2. Reload the page.
    - expect: The workbench remains visible after reload without redirecting back to the login screen.
    - expect: The account menu button still shows the signed-in user's display name.

#### 4.2. should-log-out-and-return-to-login-screen

**File:** `test/ui/login/should-log-out-and-return-to-login-screen.spec.ts`

**Steps:**
  1. Sign in with valid credentials until the workbench loads.
  2. Open the account menu and click `Log out`.
    - expect: The `Sign in to continue` login screen is displayed.
    - expect: The workbench header, history, and request builder are no longer rendered.
  3. Reload the page.
    - expect: The user remains on the `Sign in to continue` login screen (session cookie was cleared server-side).

#### 4.3. should-return-to-login-when-session-expires-on-execute

**File:** `test/ui/login/should-return-to-login-when-session-expires-on-execute.spec.ts`

**Steps:**
  1. Sign in with valid credentials until the workbench loads.
  2. Mock `POST /api/execute` to return HTTP `401` with `{ "error": "Login session expired. Please sign in again." }`.
  3. Click `Send` on the request bar.
    - expect: The app clears authentication state and returns to the `Sign in to continue` login screen.

#### 4.4. should-not-store-credentials-or-tokens-in-web-storage

**File:** `test/ui/login/should-not-store-credentials-or-tokens-in-web-storage.spec.ts`

**Steps:**
  1. Sign in with valid credentials until the workbench loads.
  2. Inspect `localStorage`, `sessionStorage`, and browser cookies (e.g. `playwright-cli localstorage-list`, `playwright-cli sessionstorage-list`, `playwright-cli cookie-list`).
    - expect: `localStorage` and `sessionStorage` contain no passwords, tokens, session IDs, or history.
    - expect: The `apiman_session` cookie is `HttpOnly` and `SameSite=Strict` with path `/api`.

---

### 5. Keyboard, Accessibility & Responsive Layout

**Seed:** `test/ui/seed.spec.ts`

#### 5.1. should-support-keyboard-navigation-and-focus-order

**File:** `test/ui/login/should-support-keyboard-navigation-and-focus-order.spec.ts`

**Steps:**
  1. Navigate to the login screen.
    - expect: Focus starts on the `Username` input.
  2. Press `Tab` once.
    - expect: Focus moves to the `Password` input.
  3. Press `Tab` once.
    - expect: Focus moves to the `Sign in` button.

#### 5.2. should-render-cleanly-on-mobile-viewport

**File:** `test/ui/login/should-render-cleanly-on-mobile-viewport.spec.ts`

**Steps:**
  1. Resize the viewport to `390x844` (mobile).
  2. Navigate to the login screen.
    - expect: The login card fits within the viewport with no horizontal overflow.
    - expect: `Username`, `Password`, and `Sign in` remain visible and tappable.

---

## Suggested `playwright-cli` Workflow (When Generating Tests)

1. **Seed:** `test/ui/seed.spec.ts` opens the isolated app URL and verifies the unauthenticated screen.
2. **Inspect with playwright-cli:**
   ```powershell
   $env:PLAYWRIGHT_HTML_OPEN = "never"
   npx playwright test --project=ui test/ui/seed.spec.ts --debug=cli
   playwright-cli attach <tw-session>
   ```
3. **Explore & record a scenario:**
   ```powershell
   playwright-cli resume
   playwright-cli snapshot
   playwright-cli fill <username-ref> "<user>"
   playwright-cli fill <password-ref> "<pass>"
   playwright-cli click <signin-ref>
   playwright-cli requests
   playwright-cli console
   playwright-cli localstorage-list
   playwright-cli sessionstorage-list
   playwright-cli cookie-list
   ```
4. **Run the suite:** `npm run test:ui` executes the seed and all scenario specs against isolated users and database state.
