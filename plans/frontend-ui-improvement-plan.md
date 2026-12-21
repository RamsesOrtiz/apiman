# apiman frontend improvement plan

**Created:** 2026-12-20  
**Status:** Implemented 2026-12-20 (phases 1–4); real-device mobile and assistive-technology checks pending  
**Scope:** `client/` frontend presentation, interaction, and responsive behavior

## Goal

Make apiman feel like a focused, polished API workbench: the request URL and Send action are immediately obvious, request editing and response inspection are easy to scan, and the user can work without scrolling the whole page on a normal desktop viewport.

Keep the existing dark visual direction, React/Tailwind stack, CodeMirror editors, and proxy-first request behavior. Improve hierarchy and density before adding new product features. Use real functionality only: remove or clearly disable decorative controls that do not have an action.

## Current UI observations

- `App.tsx` already has a recognizable dark API workbench, method selector, URL field, Send button, request tabs, response panel, and session history.
- The main workspace has a vertical page scroll (`overflow-y-auto`) and stacks a large heading, request bar, request/response panels, activity summary, and quick view. That makes the first useful request/response area compete with lower-priority content.
- At `xl`, request and response panels are side by side; below that they stack, which can push the response below the fold. The request editor has a fixed 220 px height.
- The header and activity/quick-view area include elements that take space without helping the central send/inspect loop. Some workspace, settings, help, notifications, and profile controls are placeholders.
- There are two controls for allowing private network access (sidebar and request bar). Repeated controls can create uncertainty about the active security setting.
- Lucide icons are used consistently, but some icon meanings are weak: `ArrowDown` for Params, `SlidersHorizontal` for Headers and Settings, `Code2` for Body, and `Link2` beside the URL. Several decorative icons and preview widgets add noise.
- Small text sizes and low contrast are used for frequently read labels, especially in key/value editing and response metadata.

## Design direction

### Make the primary workflow dominant

1. Put method, URL, and Send in one strong request bar at the top of the work area.
2. Keep request configuration and response inspection visible together on desktop. Use a balanced two-column layout, with request editor around 45% and response around 55%; allow the divider to be resized only if that can be done simply and accessibly.
3. Move request name and secondary actions into a compact toolbar. Use one clearly labeled “New request” action; make request naming editable only if save behavior exists.
4. Remove the decorative activity graph and quick-view card from the main viewport. Prefer response status, duration, and size in a compact metadata row directly above the response body.
5. Keep history useful but quiet: a collapsible desktop sidebar with a clear selected state and a mobile drawer. Show method, host/path, status, and time without redundant labels.
6. Use one consistent accent color for primary actions and focus. Reserve green/amber/red for response and security states. Reduce gradients, glows, and nested panel borders so the content reads cleanly.

### First-sight, no-page-scroll requirement

The complete primary workbench must fit in the first viewport on a typical desktop: top bar, request bar, request editor tabs/content, and response status/body area should all be visible without scrolling the document. Build the workbench as a viewport-height shell (`100dvh`) with explicit header and content rows. Keep `min-height: 0` on nested grid/flex children so they can shrink correctly. Use internal scrolling only inside long key/value lists, history, and editor/response bodies; do not make the overall page scroll on desktop.

Do not satisfy this by shrinking text or controls below comfortable sizes. Instead:

- Reduce or remove nonessential vertical sections and margins.
- Give request and response panes the remaining viewport height after the compact header and request bar.
- Let CodeMirror and response content fill the available pane height; cap long content with pane-local scrolling.
- Keep response metadata and tabs pinned above the scrollable body.
- Test at 1366×768 and 1440×900, plus a short-height laptop viewport such as 1280×720. Account for browser chrome by using the viewport CSS size rather than assuming a fixed pixel height.
- If a very short viewport makes all content impossible to display comfortably, preserve usable controls and allow a clearly local pane to scroll. Avoid a hidden document-level overflow trap.

### Responsive behavior

Use responsive layouts deliberately instead of only collapsing the desktop grid:

- **Wide desktop (≥1280 px):** compact app header, optional 220–240 px history rail, request and response panes side by side, with independent content scrolling.
- **Laptop/tablet (768–1279 px):** hide or collapse history into a drawer; retain request and response side by side when both can remain readable. At cramped widths, use a segmented Request/Response view while preserving the latest response state.
- **Phone (<768 px):** single-column app with a compact header; method + URL + Send remain at the top and are easy to reach. Switch between Request and Response using a clear two-option segmented control. Keep the request tabs inside Request. Use full-width inputs and minimum 44 px touch targets. Avoid horizontal scrolling and keep key/value rows editable by wrapping controls into labeled stacked rows when needed.
- Keep `100dvh` behavior on mobile, including safe-area padding where relevant. Verify that the on-screen keyboard does not hide the active input or Send action; allow the mobile content pane to scroll when keyboard space is reduced.
- On every breakpoint, keep keyboard focus visible, labels available to assistive technology, and icon-only controls labeled.

## Icon and control recommendations

Continue using the existing `lucide-react` dependency. Use one icon style and consistent 16 px icons for compact controls, 18 px for primary toolbar actions. Icons should reinforce visible labels; avoid relying on icon recognition alone.

| Current use | Recommendation | Reason |
|---|---|---|
| `ArrowDown` for Params | `ListFilter` or `SlidersHorizontal` for query configuration | Down arrow does not communicate URL parameters. Prefer a text label “Params” with a `ListFilter` icon. |
| `SlidersHorizontal` for Headers | `Rows3` or `List` | Distinguishes header rows from settings/filters. Keep the “Headers” label. |
| `Code2` for Body | `Braces` for JSON body | Makes JSON content more recognizable; keep “Body” text and JSON format label. |
| `Link2` inside URL field | Remove it or use `Globe2` for target host | A link glyph does not add useful input meaning and reduces URL space. If kept, use it only as a subtle leading target indicator. |
| `Send` on request action | Keep `Send` with the visible “Send” label | Clear, familiar primary action. Remove decorative keyboard glyph if it misrepresents a real shortcut; otherwise document and implement the shortcut. |
| `History` for clear-history action | Use `Trash2` with accessible label “Clear history” | Trash communicates destructive clearing better than history itself. Keep a confirmation only if history persistence is introduced. |
| `Activity` in workspace section | Remove if the section is only a label; use `PanelsTopLeft` for workspace navigation if it becomes interactive | Avoid decoration that implies another view. |
| `ShieldCheck` for proxy/session status | Keep, but pair with visible, accurate text and a tooltip | Communicates verified security state better than a color-only dot. |
| `Settings2` and `CircleHelp` | Keep only when they open working destinations or help; otherwise remove | Placeholder navigation makes the app feel unfinished. |
| `Bell` notifications | Remove until notifications exist | No current notification workflow is described. |
| `Sparkles` for API workspace/quick view | Remove from ordinary product labels; use a plain title or actual response-summary icon such as `Braces` | Sparkles suggests AI or an automated feature that is not present. |
| `Plus` for add row | Keep, with nearby text or an accessible name such as “Add parameter” / “Add header” | Familiar add action; context must be explicit. |
| `Copy` for response copy | Keep and expose “Copy response” as an accessible label; show “Copied” feedback | Direct mapping to the action. |
| `ChevronDown` / `ChevronRight` | Keep only for actual disclosure/navigation controls | Avoid decorative chevrons on static labels. |

Use icons from the installed package only. Before adding a new symbol, search Lucide for the closest semantically accurate existing icon; do not add another icon library. Remove unused imports as part of the UI pass.

## Accessibility and interaction requirements

- Maintain at least WCAG AA contrast for body text, controls, focus rings, and status labels. Increase low-emphasis text contrast before adding visual decoration.
- Use a visible focus ring on every interactive control; do not remove native keyboard focus without a replacement.
- Ensure all tab controls expose selected state and work with keyboard navigation.
- Give all icon-only buttons `aria-label` and a visible tooltip on hover/focus.
- Pair response status colors with status text/numbers. Pair private-network status colors with explicit wording and a discoverable explanation.
- Keep request method colors distinct, but do not rely on color alone to identify the method.
- Preserve user content when switching request/response views or viewport sizes.
- Respect reduced-motion settings; keep transitions short and avoid motion that conveys no state change.

## Implementation sequence

### Phase 1 — Simplify and establish hierarchy

- Remove or demote the decorative activity bars, quick-view card, notifications, and other nonfunctional controls.
- Consolidate private-network access into one clearly explained control.
- Refine the compact top bar and request bar; make Send the sole primary action.
- Replace weakly mapped icons according to the table and ensure icon-only actions have accessible labels.
- Improve type scale, text contrast, borders, and spacing using a small consistent set of UI tokens.

### Phase 2 — Fit the workbench to the viewport

- Restructure the authenticated shell into a viewport-height grid/flex layout.
- Remove document-level vertical scrolling at desktop sizes; move overflow to history and request/response content panes.
- Make request and response panels fill the available height and keep metadata/tabs visible.
- Replace fixed editor heights with pane-aware sizing while preserving a useful minimum.
- Make the history rail collapsible so the main task remains wide enough.

### Phase 3 — Responsive request/response experience

- Add the tablet and phone layouts described above, including a mobile Request/Response segmented switch or equivalent compact presentation.
- Adapt key/value rows to narrow widths with clear labels and no horizontal overflow.
- Ensure mobile keyboard behavior and safe-area spacing do not hide essential actions.
- Test at the target desktop and phone viewport sizes, including short height and enlarged browser text.

### Phase 4 — Interaction and visual QA

- Check sign-in, request construction, send/loading/error/success, response tabs/copy, history restore, and sign-out.
- Check empty states and long URLs, many parameters/headers, large response text, and narrow viewport wrapping.
- Check keyboard-only interaction, focus order, labels, contrast, reduced motion, and screen-reader names for icon-only actions.
- Remove unused CSS and icons after layout decisions settle.

## Implementation decisions (2026-12-20)

- **Split:** fixed 45/55 request/response split at ≥1024 px; no resizable divider.
- **Shortcut:** Ctrl/⌘+Enter sends from anywhere, including the body editor. It is handled in the capture phase, so CodeMirror does not also insert a line. Enter in the URL field still sends. The Send button shows the shortcut (`kbd`) and exposes `aria-keyshortcuts`.
- **Breakpoints:** history is an inline, collapsible rail at ≥1280 px and a modal drawer below that. Panes sit side by side at ≥1024 px; below that a Request/Response segmented switch is used. Below 640 px, key/value rows stack into labeled rows with 44 px targets.
- **Removed:** the page heading, activity bars, quick-view card, notifications/help buttons, workspace and request-name breadcrumbs, the disabled Settings/Profile menu items, the duplicate private-network control, and the Metric cards.
- **Private network:** one `role="switch"` control in the request toolbar. It has explicit Allowed/Blocked text, amber state colour, and an info tooltip linked through `aria-describedby`.
- **Response:** pinned tabs, then a metadata row (status text + colour, time, size, content type), then a body that fills the pane. Empty, sending, and error states appear inside the pane. Copy shows "Copied" feedback and announces it in a live region.
- **New request:** resets method/URL/params/headers/body and also clears the visible response and history selection.
- **CSS:** custom classes live in `@layer components`, so Tailwind utilities (e.g. `lg:hidden`) can override them. Tokens are CSS variables in `:root`, with a single blue accent (`--accent`) for primary actions and focus.

## Acceptance checklist

Verified 2026-12-20 with headless Microsoft Edge (Playwright) against an isolated server at 1440×900, 1366×768, 1280×720, 1024×768, 820×1180, 390×844, and 360×640. The run measured document scroll, horizontal overflow, and pane bounds, and the screenshots were reviewed.

- [x] On 1366×768 and 1440×900, the primary request controls and response panel are visible without page-level vertical scrolling. (Also 1280×720: document scroll 0, response pane ends 16 px above the viewport bottom.)
- [x] Long history, key/value tables, and response bodies scroll inside their own panes without moving the entire desktop workbench. (Tested with 15 header rows.)
- [x] Tablet and phone layouts keep URL and Send discoverable and avoid horizontal scrolling. (Horizontal overflow is 0 at every size. At 360×640 the main pane scrolls 4 px locally; the document does not scroll.)
- [x] On phone, users can switch between Request and Response without losing request state or the latest response.
- [x] Essential controls remain comfortably sized and legible; layout does not rely on tiny text to fit. (Minimum text is 12 px for secondary text, 13–14 px for controls, and 16 px for phone inputs.)
- [x] All icon choices communicate their action, all icon-only controls have accessible names, and placeholders with no behavior are removed or clearly disabled.
- [x] Keyboard focus, tab state, contrast, and reduced-motion behavior remain usable. (Checked: arrow/Home/End tab navigation, visible focus ring and tooltip on keyboard focus. Contrast relies on token choices such as `#94a3b8` on `#111a28` and was not measured with a tool. Reduced motion is implemented in CSS but was not emulated.)
- [x] The request workflow remains proxy-first and existing request/response behavior is preserved. (All requests still go through `/api/execute`; a send through the proxy was checked at each viewport.)
- [x] The final implementation passes the project UI typecheck/build checks.
- [ ] Manually reviewed on real phone/tablet hardware (on-screen keyboard, safe-area insets), with enlarged browser text, and with a screen reader.

## Files likely to change during implementation

- `client/src/App.tsx` — app shell, pane composition, controls, labels, icons, and responsive view state.
- `client/src/index.css` — app shell sizing, tokens, typography, focus states, overflow, and CodeMirror sizing.
- `client/src/main.tsx` or `client/index.html` only if the viewport/safe-area setup needs adjustment.

This plan was implemented on 2026-12-20 in `client/src/App.tsx`, `client/src/index.css`, and `client/index.html` (viewport-fit, interactive-widget, theme-color). See the implementation decisions and acceptance checklist above for what was verified.
