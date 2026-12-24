---
name: architecture-map
description: >-
  Generate and maintain ARCHITECTURE.md for apiman so agents can orient from a
  concise map of tracked files, modules, routes, migrations, and tests without
  scanning the entire repository. Always excludes git-ignored files.
---

# Architecture Map (`apiman`)

Maintain [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) as the fast, authoritative structural index of the repository so agents do **not** need to walk every directory or read the whole project to find where code lives.

## Hard Rules

1. **Tracked files only (BLOCKING):** Always discover repository files with `git ls-files` (or `git status --short` for newly created unignored files that are about to be tracked). **Never** include git-ignored, runtime, secret, build, or temp paths:
   - `.env`, `.env.*` (except `.env.example`)
   - `node_modules/`, `dist/`, `tmp/` (except `tmp/.gitkeep`)
   - `db/apiman.db`, `db/*.db-*`, `db/backups/`
   - `test-results/`, `playwright-report/`, `screenshots/`
   - `local-data/`
2. **Concise & navigable:** Group files by responsibility (`client/`, `server/`, `db/`, `test/`, `plans/`, `.agents/`). Give each file or folder a crisp 1-line responsibility — do **not** paste code dumps or repeat `AGENTS.md` / `README.md`.
3. **Never touch application code:** This skill only reads tracked files and creates/updates `ARCHITECTURE.md` (plus `plans/PROGRESS.md` when recording the update).

## Workflow

1. **Read current map:** Open [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) if it exists.
2. **Scan tracked structure:** Run:
   ```powershell
   git ls-files | Sort-Object
   ```
   (For new untracked files intended for commit, inspect `git ls-files --others --exclude-standard` and confirm none are sensitive or temporary.)
3. **Detect drift:** Compare the tracked list against `ARCHITECTURE.md` for:
   - Added/removed/renamed source files, components, hooks, utils, routes, migrations, or test specs.
   - Changed module boundaries (e.g., new top-level directories, new Feature Access keys, new route modules).
4. **Update `ARCHITECTURE.md`:**
   - Update the `Last updated` date and concise summary.
   - Keep sections ordered: **Overview**, **Directory Map**, **Backend Modules & Routes**, **Frontend Modules**, **Database Migrations**, **Test Suite**, **Scripts & Tooling**.
   - Keep descriptions factual and verified against the files actually read.
5. **Hand off:** Confirm in your summary that `ARCHITECTURE.md` excludes ignored files and matches the current tracked tree.

## When to Run

- **Before starting work:** Read `ARCHITECTURE.md` first (alongside `plans/PROGRESS.md`) to locate the exact files relevant to the task.
- **After structural changes:** Re-run this skill whenever files are added, deleted, renamed, moved, or when a new feature/route/migration/component group is introduced.
