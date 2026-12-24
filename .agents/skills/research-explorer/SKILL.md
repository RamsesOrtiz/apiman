---
name: research-explorer
description: >-
  Token-efficient codebase exploration methodology for apiman. Use BEFORE
  reading source files or modifying code to locate symbols, trace dependencies,
  and inspect only relevant line ranges after orienting from ARCHITECTURE.md.
---

# Surgical Codebase Exploration Protocol (`apiman`)

Follow these rules to minimize context bloat and token usage while staying complementary to [`architecture-map`](../architecture-map/SKILL.md):

- **`architecture-map`** maintains [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) (the tracked-file structural map).
- **`research-explorer`** **reads** `ARCHITECTURE.md` first, then searches only for exact symbols/lines inside the target modules.

## 1. Orient From the Map First (Step 0)
- **Do not** run full directory scans (`Get-ChildItem -Recurse`, `find`, `ls -R`) to map the repo when [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) exists.
- Read [`ARCHITECTURE.md`](../../../ARCHITECTURE.md) and [`plans/PROGRESS.md`](../../../plans/PROGRESS.md) first to identify the exact candidate files.
- Only list files (via `git ls-files`) if `ARCHITECTURE.md` does not cover a newly added area — and flag `architecture-map` to update it afterward.

## 2. Search Before Reading
- **Never** read full large files blindly just to locate logic.
- Pinpoint exact line numbers first using available search tools (or `Select-String` / `git grep` in Windows PowerShell 5.1).
- Always exclude ignored/runtime/generated paths:
  - `node_modules/`, `dist/`, `tmp/`, `test-results/`, `playwright-report/`, `screenshots/`
  - `db/*.db*`, `db/backups/`, `.env`, `package-lock.json`

## 3. Targeted Line Reads Only
- Once a search returns a line number, read **only** a small window around it (e.g., 30–60 lines via `StartLine`/`EndLine`).
- Read a full file only when it is short (roughly `< 150` lines) or when you are about to rewrite/heavily edit it.
- Batch independent reads in parallel in a single turn.

## 4. Concise Summary Before Editing
- Summarize findings in 3–5 bullet points (`file:line` + key function/endpoint/component) before editing, instead of pasting raw code blocks.
