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
   - Request pane: Tabs for **Params** (key-value rows), **Headers** (key-value rows), and **Body** (CodeMirror 6 JSON editor).
   - Response pane: Metadata bar showing **Status** (color-coded badge: 2xx green, 4xx amber, 5xx red), **Time** (`ms`), and **Size** (`B` / `KB`), plus tabs for **Body** (formatted JSON via CodeMirror read-only) and **Headers**.
2. **Proxy Integration:** Send requests to `/api/execute` (proxied by Vite to `http://localhost:3001`), never directly to the target URL from the browser.
3. **CodeMirror Usage:** Use `@uiw/react-codemirror` with `@codemirror/lang-json` and a dark theme matching the `bg-slate-950` UI. Pretty-print valid JSON responses with `JSON.stringify(parsed, null, 2)` when possible, falling back to raw text.
4. **State & UX:** Keep key-value rows toggleable (enabled/disabled checkbox) and support pressing `Enter` in the URL bar to trigger the request.

## Verification

Run `npm --prefix client run typecheck` and `npm --prefix client run build`.
