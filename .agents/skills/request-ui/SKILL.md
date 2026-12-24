---
name: request-ui
description: >-
  Guide for building and updating the Postman-style React, Tailwind CSS, and
  CodeMirror 6 UI in apiman/client. Use when creating request builders, key-value
  header/param editors, or response status/time/body viewers.
---

# Request & Response UI Guide

Use this skill when working on `client/src/` to build or refine the `apiman` web interface.

## Guidelines

1. **Layout Structure:**
   - Request bar: Method selector (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`), URL input, and **Send** button (with loading state).
   - Request pane: Tabs for **Params** (key-value rows), **Auth** (structured `none`/`bearer`/`basic`/`api-key`), **Headers** (key-value rows), and **Body** (CodeMirror 6 JSON editor with Find/Replace and Wrap).
   - Response pane: Metadata bar showing **Status** (color-coded badge: 2xx green, 4xx amber, 5xx red), **Time** (`ms`), and **Size** (`B` / `KB`), plus tabs for **Body** (read-only CodeMirror via `editorSearchExtension` + `.cm-readonly` for Find, Wrap, Raw/Pretty, Compare, Download, Copy) and **Headers**.
2. **Proxy Integration:** Send requests to `/api/execute` (proxied by Vite to `http://localhost:3001`), never directly to the target URL from the browser.
3. **CodeMirror Usage:** Use `@uiw/react-codemirror` with `@codemirror/lang-json` and a dark theme matching the `bg-slate-950` UI. Pretty-print valid JSON responses with `JSON.stringify(parsed, null, 2)` when possible, falling back to raw text.
4. **State, Action Buttons & UX:**
   - Keep key-value rows toggleable (enabled/disabled checkbox) and support pressing `Enter` in the URL bar to trigger the request.
   - **Disable empty/no-op action buttons:** Any action button such as **Send**, **Copy**, **cURL**, **Download**, **Format**, **Save/Update**, **Save variables**, or **Import** must be `disabled` whenever there is nothing to send, copy, download, save, or import (or when state is unchanged). Provide a concise `title` tooltip explaining why when helpful.
5. **Modal & `Escape` Close Behavior:**
   - Always build new modals and dialogs with `ModalFrame` from `client/src/components/Modal.tsx` so they inherit `data-apiman-modal="true"`, focus trapping, focus restoration, and topmost-only `Escape`-to-close behavior (closing nested dialogs one at a time without dismissing parent dialogs).
   - Never add a custom dialog wrapper carrying `data-apiman-modal="true"` without its own `Escape` handler—doing so suppresses `App.tsx`'s global `Escape` listener and breaks keyboard dismissal.
6. **Modular Architecture (Keep `App.tsx` Thin):**
   - Treat `client/src/App.tsx` strictly as the top-level orchestrator (app state, keyboard shortcuts, layout, header navigation, and modal wiring).
   - Never inline large new views, dialogs, or utility functions into `App.tsx`. Put them in focused modules:
     - Shared frontend types → `client/src/types.ts`
     - Pure helpers/parsers/formatters → `client/src/utils/` (e.g., `http.ts`, `diff.ts`, `jwt.ts`, `curl.ts`, `editorSearch.ts`, `templateHighlight.ts`)
     - Reusable UI primitives → `client/src/components/ui.tsx` or `client/src/components/Modal.tsx`
     - Feature views, panes, and dialogs → `client/src/components/` (e.g., `Sidebar.tsx`, `ResponsePane.tsx`, `RunnerView.tsx`, `CompareView.tsx`, `WebTokenView.tsx`, `UsersDialog.tsx`, `FeatureAccessDialog.tsx`, `EnvironmentsDialog.tsx`, `CollectionsTransferModal.tsx`, `AuditLogDialog.tsx`, `ChangePasswordDialog.tsx`, `ExportHistoryModal.tsx`)

## Verification

Run `npm run test:ui` for UI changes. Remember not to run `npm run typecheck` or `npm run build` as routine verification unless explicitly requested (remind the user instead).
