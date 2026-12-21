# APIman

APIman is a local API request workbench with a React/Vite frontend and an authenticated Hono/Node.js proxy. User-configured target requests go through the local backend; the browser does not call those targets directly.

> **Status:** The core workbench now includes SQLite-backed users and sessions, persistent history, Personal workspaces, saved requests, collections, and admin user management. The release checks and manual accessibility review are still open. See the [v1 MVP roadmap](plans/v1-mvp-status-and-roadmap.md) and [SQLite plan](plans/sqlite-persistence-plan.md).

## Features

- Build **GET**, **POST**, **PUT**, **PATCH**, **DELETE**, **HEAD**, and **OPTIONS** requests.
- Edit URLs, synchronized query parameters, headers, and JSON request bodies.
- Send through the local authenticated proxy and inspect status, timing, size, headers, and body.
- Keep up to 100 requests per user in persistent history. Selecting a history item restores its request settings and prior response; entries can be deleted individually or cleared.
- Save requests in collections in each account’s Personal workspace.
- Admins can add, disable, update roles, reset passwords, and delete accounts.
- Gate private-network access with an opt-in switch; cloud metadata targets remain blocked.

## Requirements and setup

- Node.js 22 or newer
- npm

Install dependencies from the repository root:

```bash
npm install
npm --prefix server install
npm --prefix client install
```

Create `.env` from `.env.example` and set a strong `PROXY_TOKEN_SECRET` (at least 16 characters). On first startup, APIman initializes `db/apiman.db` and chooses accounts in this order:

1. Existing installations may optionally import `local-data/users.json` once when the database has no users. This legacy migration file is not required: for a fresh install, set `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` to create the first hashed admin account. After importing a legacy file, verify sign-in for every account, reset passwords that were stored in plaintext, then delete the file manually. APIman does not remove it itself.
2. If there is no user file, `PROXY_AUTH_USER` and `PROXY_AUTH_PASSWORD` create a hashed bootstrap administrator. Those variables are used only while the database has no users; changing them later does not change saved accounts.
3. Without either source, the server starts and auth endpoints return `503` until an administrator is configured.

The optional `APIMAN_USERS_FILE` path is used only for the one-time import and resolves from the repository root. Set `APIMAN_USERS_IMPORT=off` to disable import. `PROXY_TOKEN_TTL_SECONDS` defaults to 3600 seconds (one hour); persistent sessions use the same absolute lifetime.

Start the client and server:

```bash
npm run dev
```

- Client: `http://localhost:5173`
- API: `http://localhost:3001` (`GET /api/health`)

## Local database and backups

The default database is `db/apiman.db`; `APIMAN_DB_PATH` can select another path (relative paths resolve from the repository root). Schema migrations are tracked under `db/config/migrations/`. Before an upgrade migration, APIman creates a backup in `db/backups/` and keeps the latest five.

The database and its backups may contain API keys, authorization headers, request bodies, and response data in plaintext. Do not share, sync, or commit them. Treat backups as sensitive. To make a manual copy, stop APIman cleanly first so SQLite can checkpoint its write-ahead log; restore by stopping APIman and replacing the database file with the backup. The SQLite plan has the migration and file-handling details.

## Workbench behavior

- **URL and Params:** the URL query string is the source of truth for enabled parameter rows. Editing a row updates the URL, and requests are sent without duplicate query parameters.
- **Headers and body:** enabled header rows are sent through the proxy. The JSON body editor supports formatting. A request body is sent for methods other than GET and HEAD.
- **Shortcuts:** Enter in the URL field sends; `Ctrl+Enter` (or `⌘+Enter` on macOS) sends from the workbench; `Ctrl+S` / `⌘+S` saves or updates the current request.
- **History:** summaries load at sign-in. Full requests and responses are stored on this computer, up to 100 entries per user by default. Stored response bodies are capped at 1 MiB by default; the original response size is retained and the UI shows when a history body was truncated.
- **Saved requests:** requests are stored in the account’s Personal workspace. Create collections in the Saved sidebar and move saved requests between collections.
- **Private network:** access is blocked by default. Enable the request-toolbar switch only when intentionally calling a local or private API.
- **Responsive layout:** wider screens show request and response panes side by side. Narrow screens use a Request/Response switch and a sidebar drawer.

## Proxy limits and safety

- Only HTTP and HTTPS target URLs are accepted.
- Private-network targets require explicit opt-in; cloud metadata targets remain blocked.
- Request bodies are limited to 2 MiB and response bodies to 5 MiB.
- Upstream requests time out after 30 seconds.
- The proxy binds to loopback by default and restricts browser CORS to the local frontend origins.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start client and server |
| `npm run dev:server` | Start only the server |
| `npm run dev:client` | Start only the client |
| `npm run typecheck` | Type-check server and client |
| `npm run build` | Build server and client |
| `npm run test:api` | Run the isolated Playwright API suite (required for server changes) |

Do not run typecheck or build as routine verification. Run `npm run test:api` after backend changes. The API suite uses an isolated server and temporary DB at `127.0.0.1:3097`; it removes the DB files after the run. To target another loopback server, set `PLAYWRIGHT_BASE_URL` in the environment launching Playwright. DB-mutating specs are skipped unless `PLAYWRIGHT_ALLOW_DB_MUTATION=1` is also set.

To enable the staged-file safety hook in this checkout, run `git config core.hooksPath .githooks`. It blocks staged database, backup, environment, local user credential, temporary, and generated files. You can also run `npm run security:precommit` directly.

## Project plans and progress

- [Progress and resume index](plans/PROGRESS.md)
- [SQLite persistence plan](plans/sqlite-persistence-plan.md)
- [v1 MVP status and roadmap](plans/v1-mvp-status-and-roadmap.md)
- [v1 MVP completion plan](plans/v1-mvp-completion-plan.md)
- [Frontend UI improvement plan](plans/frontend-ui-improvement-plan.md)

Contributors and coding agents should read [AGENTS.md](AGENTS.md) and `plans/PROGRESS.md` before project work.
