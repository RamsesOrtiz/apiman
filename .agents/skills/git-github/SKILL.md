---
name: git-github
description: >-
  Safe Git and GitHub CLI (gh) workflow skill for apiman. Use when staging,
  committing, branching, pushing, opening pull requests, managing issues, or
  checking repository hygiene and CI status.
---

# Git & GitHub CLI (`gh`) Workflow Guide

Follow these rules for all Git and GitHub operations in `apiman` to keep the repository clean, secure, and history-safe.

## 1. Pre-Stage & Pre-Commit Safety Gate (BLOCKING)

1. **Inspect before staging:** Always run `git status --short` and `git diff` first. Never run `git add -A` or `git add .` blindly.
2. **Sensitive & Temporary File Check:** Confirm none of the following are staged:
   - `.env`, `.env.*` (except `.env.example`)
   - `*.db`, `*.sqlite*`
   - `*.tmp`, `tmp/*` (except `tmp/.gitkeep`)
   - `.gemini/*` (except `.gemini/settings.json`)
   - `node_modules/`, `dist/`, `test-results/`, `playwright-report/`
3. **Run Verification & Security Gate before committing:**
   If `server/src/`, auth, or proxy security code changed, run:
   ```bash
   npm run test:api -- --workers=3
   ```
   If `client/src/` or `test/ui/` changed, run:
   ```bash
   npm run test:ui -- --workers=3
   ```
   Run `npm run security:precommit`, ensure all checks in [security-gate](../security-gate/SKILL.md) pass, and remind the owner to run `npm run typecheck` and `npm run build` locally.

## 2. Branching & Commit Conventions

- **Branch naming:** Use descriptive prefixes:
  - `feat/<short-topic>` — new features
  - `fix/<short-topic>` — bug or security fixes
  - `chore/<short-topic>` — tooling, deps, configs
  - `docs/<short-topic>` — documentation updates
  - `test/<short-topic>` — test plans and specs
- **Conventional Commits:** Use concise, imperative commit messages (`<= 72` chars):
  - `feat(proxy): add HMAC-SHA256 bearer token auth`
  - `fix(security): block IPv4-mapped IPv6 metadata SSRF`
  - `test(api): add Playwright smoke tests for auth and proxy`

## 3. Destructive Command Guardrails (BLOCKING)

- **Never** run `git push --force`, `git reset --hard`, `git clean -fd`, `git checkout -- .`, or `git branch -D` without explicit user approval.
- Never rewrite or `git commit --amend` commits that have already been pushed to a shared branch unless explicitly requested; if rewriting a personal feature branch is approved, use `--force-with-lease`.

## 4. GitHub CLI (`gh`) Operations

Before running `gh` commands, verify installation and authentication:

```bash
gh --version
gh auth status
```

If `gh` is not installed, ask the user to install GitHub CLI (`https://cli.github.com/`) and run `gh auth login`.

### Common `gh` Workflows

- **Create repository / push first branch:**
  ```bash
  gh repo create <owner>/apiman --private --source=. --remote=origin --push
  ```
- **Open a Pull Request:**
  ```bash
  gh pr create --base main --title "<type>: <summary>" --body "## Summary
  - ...

  ## Verification
  - [x] npm run security:precommit
  - [x] npm run test:api -- --workers=3
  - [x] npm run test:ui -- --workers=3
  - [ ] npm run typecheck (owner check)
  - [ ] npm run build (owner check)"
  ```
- **Check PRs, CI runs, and issues:**
  - `gh pr status` / `gh pr view` / `gh pr checks`
  - `gh run list --limit 5`
  - `gh issue list`
