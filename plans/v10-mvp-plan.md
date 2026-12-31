# apiman v10 MVP plan — Sidebar Parity, Feature Manager, User Profiles, Password Generator & Auth Requests

**Created:** 2026-12-30
**Status:** **Completed** (all 6 waves implemented & verified 2026-12-30; ready for owner `typecheck` / `build` & PR)
**Branch:** `v10-mvp` (branched from `main` `8a3dba9`, PR #12 `feat/theme-toggle` merged)
**Parent index:** [PROGRESS.md](PROGRESS.md)
**Schema migrations:** `018_soap_collections.sql`, `019_feature_settings.sql`, `020_feature_global_toggle.sql`, `021_users_contact_and_system.sql`, `022_system_tickets.sql` (schema **v22**).
**New dependencies:** None (CSPRNG password generator uses built-in `crypto.getRandomValues`).

## Completed Waves

| Wave | Scope | Schema |
|---|---|---|
| Wave 1 — Locked Sidebar | Locked desktop rail (`>= 1024px`) in Workbench & SOAP; kept narrow drawer toggle `< 1024px`. | None |
| Wave 2 — SOAP Sidebar Parity | Extracted shared `RailPrimitives.tsx`; SOAP collections/reorder/duplicate & XML-only history export (`GET /api/soap/history/export?format=xml\|txt`). | `018_soap_collections.sql` |
| Wave 3 — `Feature Manager` | Admin tab ordering (`↑`/`↓`) + global On/Off toggle for regular user profiles (`409` last-feature guard); `Off globally` badge in `FeatureAccessDialog.tsx`. | `019`–`020` |
| Wave 4 — User Contact, Edit & System User | Mandatory unique `email`, optional `phone`, admin Edit profile (`max-w-4xl`, grid-aligned actions), PII-free `user.updated` audit, hidden env-bootstrapped `is_system` superuser. | `021_users_contact_and_system.sql` |
| Wave 5 — Password Generator | CSPRNG `passwordGenerator.ts` + `PasswordGeneratorModal.tsx` (Copy / Regenerate / Apply) wired into `UsersDialog.tsx` & `TicketsDialog.tsx`. | None |
| Wave 6 — `Register` & `Forgot Password` | Dark-locked `LoginScreen.tsx` request views → rate-limited `POST /api/auth/{register-request,forgot-password}` (uniform `409`, `5/15m` IP throttle, `1` open/email) → admin-only `SYSTEM` tickets (`approve-registration`, `reset-password`). | `022_system_tickets.sql` |

## Verification Snapshot (2026-12-30)

- `npm run test:unit`: **31 passed** (11 suites, 0 warnings)
- `npm run test:api -- --workers=3`: **48/48 passed** (incl. `AUTHREQ-01` & `LIMIT-01`)
- `npm run test:ui -- --workers=3`: **52/52 passed** (incl. `auth-requests.spec.ts`)
- `npm run security:precommit`: **passed**
- Owner confirmed `npm run typecheck` and `npm run build` passed (2026-12-31).
