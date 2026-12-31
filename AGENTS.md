# apiman — Project Rules

`apiman` is a local API request manager (Postman-like web application) with a React/Vite frontend and a Hono/Node.js backend proxy.

## Project Context and Resuming Work

- **Read the architecture map first:** Before planning or changing the project, read [`ARCHITECTURE.md`](ARCHITECTURE.md) alongside [`plans/PROGRESS.md`](plans/PROGRESS.md) to orient from the tracked file/module map without scanning the entire repository. Follow the `architecture-map` skill (`.agents/skills/architecture-map/SKILL.md`) to keep `ARCHITECTURE.md` updated whenever files are added, removed, renamed, or structure changes. Never include git-ignored files in `ARCHITECTURE.md`.
- **Resume from the project progress file:** Before planning or changing the project, read [`plans/PROGRESS.md`](plans/PROGRESS.md), then read the linked plan or source files relevant to the task. Treat it as the durable handoff context for previous progress and current direction.
- **Continue from recorded state:** Preserve completed work and decisions. Do not restart from the original scaffold assumptions when the progress file or plans document newer findings. If the requested task changes scope, record that change in the progress file.
- **Update context after every project change:** Before finishing a task that changes project code, tests, documentation, configuration, or plans, update `plans/PROGRESS.md` with the date, new current phase, concise outcome, important decisions, verification performed (or why it was not run), and the next concrete step. Update the linked plan's status/checklist when relevant. Do not mark unverified work complete.
- **Keep the handoff actionable:** The progress file should remain a short index and current snapshot, linking to detailed plans rather than duplicating them. Add dated entries to its progress log so a future session can see what changed and why.
- **Clean up the progress file after every update:** Follow the `clean-progress` skill (`.agents/skills/clean-progress/SKILL.md`) after adding a new log entry: rewrite **Current snapshot**, **Resume here**, and **Known issues and notes** to current state; keep log entries to 1–2 lines; merge consecutive entries on the same topic; avoid repeating `AGENTS.md` or linked plans; preserve verification results, unverified work, and active decisions (condense, never delete); and verify plan links and status match.

- **Plan location:** Keep managed project plans and handoff context in `plans/`. Use [`plans/PROGRESS.md`](plans/PROGRESS.md) as the current handoff index and [`plans/v10-mvp-plan.md`](plans/v10-mvp-plan.md) as the latest release summary. Read [`db/config/README.md`](db/config/README.md) and the numbered migrations for the current schema; the former v1 roadmap and SQLite implementation-plan files are no longer present.

## v1 Scope (decided 2026-12-21)

v1 is the local workbench (seven methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`; synchronized Params; headers/body; response inspection; responsive UI), **plus durable SQLite persistence**:

- **Users & auth:** SQLite users with `scrypt`-hashed passwords, persistent DB sessions (hashed session IDs), a one-time import from `local-data/users.json` (then `local-data/` is deleted), and a hashed env bootstrap admin (`PROXY_AUTH_USER`/`PROXY_AUTH_PASSWORD`) only when no users exist.
- **Roles:** `admin` and `user`. Only admins manage users; regular users access only their own data. Enforce every rule server-side; any cross-user record returns `404`.
- **History:** persisted per user (cap 100), restores a runnable request (method, URL, headers, body, private-network option) plus the prior response. Supports delete-one and clear-all.
- **Saved requests:** collections and saved requests in a default **Personal** workspace per user.
- **Out of v1:** multiple workspaces per user (stretch), shared/team workspaces, environments/variables, cloud sync, encryption at rest.

Follow the phase order in the SQLite plan (Phase 0 → 5) and its definition of done. Do not call v1 complete until that checklist and the manual accessibility/release checks are recorded.

## Architecture & Core Principles

- **Proxy-First HTTP Execution:** Never send user-configured API requests directly from the browser with `fetch`. All target HTTP requests (`GET`, `POST`, `PUT`, `DELETE`, etc.) must be routed through the local Hono backend (`server/`) so CORS restrictions, custom headers, and accurate response timings (`performance.now()`) work reliably.
- **Monorepo Layout:**
  - `client/` — React 19 + TypeScript + Vite + Tailwind CSS v4 + CodeMirror 6 (`http://localhost:5173`, proxies `/api/*` to `:3001`).
  - `server/` — Node.js + TypeScript (`NodeNext`) + Hono (`http://localhost:3001`).
  - `db/` — SQLite storage. `db/config/` (migrations and DB config) is **tracked**; runtime files (`db/apiman.db`, `-wal`, `-shm`, `-journal`) and `db/backups/` are **ignored** and must never be committed.
  - Root `package.json` — orchestration scripts (`dev`, `build`, `typecheck`, `test:api`).

## Coding Conventions

- **TypeScript Strictness:** Both `client/` and `server/` use `"strict": true`. Avoid `any`; define shared request/response interfaces cleanly.
- **Node ESM Imports:** In `server/`, use explicit `node:` specifiers for built-in modules (e.g., `import process from 'node:process';`) and `.js` / extensionless imports compatible with `NodeNext`.
- **UI & Styling:** Use Tailwind CSS utility classes and `lucide-react` icons. Use `@uiw/react-codemirror` with `@codemirror/lang-json` for JSON request/response bodies.
- **Modular Frontend (`client/src/`):** Keep `client/src/App.tsx` thin as the top-level state/layout orchestrator. Place shared types in `client/src/types.ts`, pure utilities/parsers in `client/src/utils/`, and new views, panes, dialogs, and reusable primitives in focused files under `client/src/components/`. See `.agents/skills/request-ui/SKILL.md`.
- **Keep Changes Focused:** SQLite (`better-sqlite3`, falling back to `node:sqlite` only if the Phase 1 go/no-go fails) is the single approved v1 data store. Do not add other databases, ORMs, or heavy client state libraries (Redux, React Query, etc.) without recording the decision in the plans first. Persist data on the server only; never store request history, saved requests, or credentials in `localStorage`/`sessionStorage`.
- **Database Access:** Keep all SQL in `server/` behind the `db.ts` wrapper and use parameterized prepared statements only (never interpolate user input). Change the schema only by adding a new numbered file under `db/config/migrations/`; never edit an applied migration. Wrap multi-row writes in transactions. Never return `password_hash`, raw session IDs, or SQLite error text from any API.
- **Paths:** Resolve repo-relative paths (`db/`, migrations, `.env`) from the repository root, not from `process.cwd()`, which differs between `npm run dev` (`server/`) and Playwright (repo root).
- **Temporary Files:** Never create `.tmp` or diagnostic output files in the repository root or source directories. Place any temporary files inside `tmp/` and always delete them (e.g., in a `finally` block) as soon as the check or diagnosis completes.

## Skills

Workspace skills live in `.agents/skills/`:
- `architecture-map` — Generating and maintaining `ARCHITECTURE.md` from tracked files (excluding ignored files).
- `proxy-endpoint` — Building/extending Hono proxy endpoints in `server/src/`.
- `request-ui` — Building/updating the React, Tailwind CSS, and CodeMirror 6 UI in `client/src/`.
- `research-explorer` — Token-efficient symbol/line lookup after orienting from `ARCHITECTURE.md`.
- `verify-apiman` — Verification workflow (Playwright API smoke tests for backend/server changes).
- `security-gate` — Security audit and blocking gate for secrets, SSRF, XSS, and dependencies.
- `git-github` — Safe Git branching, conventional commits, pre-commit safety checks, and GitHub CLI (`gh`) workflows.
- `clean-progress` — Refining and deduplicating `plans/PROGRESS.md` after updates.
- `head-of-product` — Exploring, evaluating, prioritizing, and writing improvement plans under `plans/` (plans only, no code changes).

Reusable subagent prompt definitions live under `.agents/agents/` (`apiman-backend.md`, `apiman-frontend.md`, `apiman-security-reviewer.md`, `apiman-test-runner.md`, `apiman-tester.md`, `apiman-researcher.md`). Register them with `define_subagent` only when parallel or isolated execution is helpful (invoke `apiman-researcher` with `Model: 'flash'`); otherwise prefer workspace skills directly.

## Verification

Do **not** run `npm run typecheck` or `npm run build` as routine verification. Simply remind the user to run them later.

For any change in the backend or server side (`server/`), run the Playwright API test suite from the repository root:

```bash
npm run test:api
```

API tests must never touch developer data: the isolated Playwright server uses `APIMAN_DB_PATH` pointing inside `tmp/` and `APIMAN_USERS_IMPORT=off`, and the temporary database files are deleted after the run.

For frontend-only or documentation-only changes, use the verification appropriate to the task and record what was reviewed. Do not claim checks were run unless they actually ran.

## Local Server and Port Lifecycle

- The development servers use client port `5173` and API port `3001`. API smoke tests may use port `3097` or a URL configured by `PLAYWRIGHT_BASE_URL`.
- Stop every server process started for a task after testing or manual use. For `npm run dev`, send `Ctrl+C` to the terminal running that command. For separately started client/server commands, stop each corresponding process.
- Playwright's configured `webServer` is managed by Playwright and should exit when the test run ends. Confirm no process started for the task remains listening after the run.
- Before stopping a listener, inspect which process owns the port. Do not terminate a pre-existing process that was not started for the task.

PowerShell commands to inspect the usual ports and stop a known task-owned listener:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3001,5173,3097 -ErrorAction SilentlyContinue |
  Select-Object LocalAddress, LocalPort, OwningProcess

# Inspect the process before stopping it.
Get-Process -Id <PID>
Stop-Process -Id <PID>
```

## Security Gate

All changes must satisfy the specifications in `.agents/skills/security-gate/SKILL.md`. Block and fix any code that introduces committed secrets, unsafe proxy behavior (missing URL/protocol allowlists, metadata SSRF, missing timeouts, CRLF header injection, or leaked stack traces), XSS sinks (`dangerouslySetInnerHTML`, `eval`, `innerHTML`), or unmitigated high/critical dependency vulnerabilities. For persistence work, also block committed database/backup files, non-parameterized SQL, plaintext or weakly hashed passwords, client-only authorization checks, and missing per-user ownership checks.
