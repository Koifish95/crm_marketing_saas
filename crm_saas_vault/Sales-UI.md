---
type: reference
status: current
area: sales
updated: 2026-12-18
aliases:
  - Sales UI
  - Sales route inventory
tags:
  - saas
  - sales
  - ui
---

# Sales UI: route inventory and redesign map

Durable map for the Sales UI redesign authorized by [[wip/WO-2026-12-17-sales-ui]] (tracker #1). It lists every Sales page, what the page inherits, who can reach it, where it sends people, how it behaves on small screens, and what it does today. Each row is assigned to one redesign slice.

This note maps the work. It does not authorize anything beyond the work order. Code is implementation truth: if this note and `sales_template/` disagree, check the code, then fix this note.

Inventory taken at `8e9b8afbae64d09aecd75fea4cae0373f1c20f6f` (the work order's `base_sha`).

Rule from the work order: **preserve behavior.** Every route, redirect, guard, API call, and confirmation step listed here must still exist after a slice, unless Scott names the change.

---

## Slices

The tracker's child issue numbers are not recorded in the repository. Slices below use stable keys. Each child issue should name its key, and the closeout should add the issue and PR numbers here.

| Key | Slice | Pages | Other Vue files |
|---|---|---|---|
| UI-0 | Work order and route inventory (this note). Documentation only | — | — |
| UI-1 | Theme foundation: Pine (default) and Charcoal (dark) tokens, theme choice, Sales-local shell and primitives, public and auth layouts | — | `app.vue`, `layouts/auth.vue`, `layouts/default.vue`, `AppAlert`, `AppBadge`, `AppButton`, `AppEmpty`, `AppField`, `AppPanel`, `assets/css/main.css` |
| UI-2 | Sign-in and account | `index`, `login`, `account/password` | — |
| UI-3 | Dashboard | `dashboard` | — |
| UI-4 | Prospect desk | `prospects/index`, `prospects/[id]`, `prospects/import`, `settings/prospects` | — |
| UI-5 | Companies and contacts | `companies/index`, `companies/[id]`, `contacts/index`, `contacts/[id]` | `SalesHistory` (shared with UI-6, UI-7) |
| UI-6 | Leads and lead screening | `leads/index`, `leads/[id]`, `settings/screening` | — |
| UI-7 | Opportunities and activities | `opportunities/index`, `opportunities/[id]`, `activities/index` | `SalesActivityComplete` |
| UI-8 | Offers and proposals | `offers/index`, `offers/[id]`, `proposals/index`, `proposals/[id]/r/[revisionId]`, `settings/proposals` | `ProposalDocumentView` |
| UI-9 | Campaigns and public intake | `campaigns/index`, `campaigns/[id]`, `inquire`, `t/[token]`, `settings/intake` | `PublicIntakeForm` |
| UI-10 | Administration | `users`, `security`, `settings/index`, `settings/access` | — |
| UI-11 | Closeout: route coverage check, both-theme desktop and mobile QA record, return, durable notes, archive | all | all |

`SalesHistory` is owned by UI-5. UI-6 and UI-7 consume it and must not fork it.

Total: 32 pages in UI-2 to UI-10, plus 13 other Vue files (`app.vue`, 2 layouts, 10 components), 45 Vue files in `sales_template`.

---

## What Sales inherits

Sales `extends: ['@crm/core']` (`sales_template/nuxt.config.ts`). The work order forbids shared core changes. A slice may override or replace these **inside `sales_template/`** only.

| Inherited from `packages/crm-core` | Used by | Notes |
|---|---|---|
| Layout `internal` (`app/layouts/internal.vue`) | every staff page | Staff shell: brand, nav from the registry, signed-in user, hard-coded **Account** `NuxtLink` to `/account`, Log out, env switcher. Below 1024 px a **Menu / Close** button opens the nav as a drawer with a backdrop and locks body scroll; at 1024 px and up the nav is a sticky rail (`app/assets/css/staff-shell.css`). Navigating closes the drawer. A Sales restyle needs a Sales-local layout or Sales-scoped CSS, not edits here |
| `staff-shell.css` | every staff page | Loaded by the core layer's `css` |
| Plugin `00.core-shell` | all | Imports core shell registration |
| Components `AppPageHeader`, `AppEnvBanner`, `AppEnvSwitcher`, `AppBrandMark`, `AppRecordWorkspace` | headers on most pages; `AppEnvBanner` in all three Sales layouts (`default`, `auth`, inherited `internal`); `AppEnvSwitcher` in `auth` and inherited `internal` only (not `default`) | Sales can wrap or shadow them with Sales-local components |
| Nav registry (`shared/utils/nav`) | `sales_template/lib/register-sales-shell.ts` | Sales registers Prospects (11), Companies (12), Opportunities (16), Activities (20), Contacts (24), Leads (32), Campaigns (55), Offers (58), Proposals (59). Visible to ADMIN, or STAFF with `VIEW_SALES`. Prospects is also hidden unless the prospect desk is enabled |
| Settings registry (`shared/utils/settings-registry`) | `settings/index` | Sales registers Access (10), Public intake (20), Lead screening (25), Proposal letterhead (30), Prospect desk (40) |
| Permission catalog | `settings/access` | Lists Sales Access Rights registered on core |

Core contributes **no pages**. Every route in the inventory table below comes from `sales_template/app/pages/`. The inherited shell still hard-codes destinations outside the nav registry: **Account** → `/account` (see Omissions; Sales has no `account/index.vue` or `account.vue`, so this link does not resolve). That destination is separate from `/account/password`, which Sales does implement.

---

## Guards, roles, and redirects

Roles: `ADMIN`, `STAFF`, `VIEWER` (`sales_template/shared/types/auth.d.ts`). Access Rights such as `VIEW_SALES` and `MANAGE_SALES` are checked again by the server APIs; the page guard is not the only check.

| Middleware | File | Effect |
|---|---|---|
| `auth` | `app/middleware/auth.ts` | Not signed in → `/login?redirect=<original path>`. Must change password → `/account/password` (except on that page) |
| `guest` | `app/middleware/guest.ts` | Signed in → `/dashboard`, or `/account/password` if a change is required |
| `sales` | `app/middleware/sales.ts` | Not ADMIN or STAFF (that is, VIEWER) → `/dashboard` |
| `admin` | `app/middleware/admin.ts` | Not ADMIN → `/dashboard` |
| `prospect-desk` | `app/middleware/prospect-desk.ts` | `GET /api/prospects/availability` not enabled, or the call fails → `/dashboard` |

Global plugins: `00.sales-shell` (registers nav, settings, access rights) and `01.prospect-desk` (sets whether the Prospects nav item shows).

Page-level redirects: `/` → `/dashboard` or `/login` (replace). Login → the server's `redirectTo`. Password change → `redirectTo` or `/dashboard`; its Sign out → `/login`. Create forms on list pages → the new record's detail page. Lead **Convert** → the new opportunity.

Responsive breakpoints used by pages: Tailwind `sm` (640 px) and `lg` (1024 px). Below `sm`, every two-column form collapses to one column. The staff nav switches at 1024 px (see above).

---

## Route inventory (32 pages)

Layout: `internal` is the core staff shell; `auth` and `default` are Sales layouts. "Roles" is who the page guard lets in. All routes under `app/pages/`.

### UI-2 Sign-in and account

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/` | `index.vue` | none (redirect only) | — | all | Redirects to `/dashboard` if signed in, else `/login` | n/a |
| `/login` | `login.vue` | auth | guest | signed-out | Email + password form → `POST /api/auth/login`; error alert; pending state; goes to `redirectTo` | Centered single column, max-width `md`, navy background, env switcher on top |
| `/account/password` | `account/password.vue` | auth | auth | any signed-in | Change-password form → `POST /api/auth/password`; Sign out button; required when `mustChangePassword` | Same as login |

### UI-3 Dashboard

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/dashboard` | `dashboard.vue` | internal | auth | ADMIN, STAFF, VIEWER (API requires `VIEW_SALES`) | Reporting range preset / custom dates (query string) → `GET /api/dashboard`; stat groups link into lists; three data tables | Stat grid; panels `lg:grid-cols-3`; wide stat groups `sm:col-span-3`; tables are `data-table` (horizontal overflow on phones) |

### UI-4 Prospect desk

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/prospects` | `prospects/index.vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | View tabs (Needs you, Awaiting approval, Ready, Sending, All) as query; filters in query; Discover form (category + state) and Look for emails again start background runs polled with `setInterval`; Approve one / Approve all with inline confirm; Skip; Do not contact; Resume sending; blocker and status alerts | Five-tile stat grid `sm:grid-cols-5`; discover form `sm:grid-cols-2`; record list |
| `/prospects/[id]` | `prospects/[id].vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | Approve (inline confirm), Promote (when eligible), Skip, Pause, Do not contact, Return to review → `POST /api/prospects/{id}/{action}`; result alert | Panels stack; details `dl` `sm:grid-cols-2` |
| `/prospects/import` | `prospects/import.vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | Add one business form; paste or upload a list (file input); import run polled with `setInterval`; result counts | `sm:grid-cols-3` counts; `sm:grid-cols-2` form |
| `/settings/prospects` | `settings/prospects.vue` | internal | auth, admin | ADMIN | Desk settings form (states, categories, send cap, templates, mailbox, encrypted mailbox password) → `PATCH /api/settings/prospects` | Panels stack; `sm:grid-cols-2/3` field groups |

### UI-5 Companies and contacts

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/companies` | `companies/index.vue` | internal | auth, sales | ADMIN, STAFF | Search/filter query; toggle New company form → create → detail | Collapsible create form `sm:grid-cols-2`; record list |
| `/companies/[id]` | `companies/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit details toggle + save; related contacts, opportunities, activities; history | Panels `lg:grid-cols-2`, stacked below 1024 px |
| `/contacts` | `contacts/index.vue` | internal | auth, sales | ADMIN, STAFF | Filter query; create form (company select) → detail | `sm:grid-cols-2` form; record list |
| `/contacts/[id]` | `contacts/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit form + save; history | `form-measure` `sm:grid-cols-2` |

### UI-6 Leads and lead screening

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/leads` | `leads/index.vue` | internal | auth, sales | ADMIN, STAFF | Filter query (including screening tier); create form → detail | `sm:grid-cols-2` form; record list |
| `/leads/[id]` | `leads/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit form (assignee, company, source, campaign, job details); stage buttons; screening tier move (Real / Suspicious / Spam); Convert → opportunity; history | Details `dl` `sm:grid-cols-[auto_1fr]`; stacked sections |
| `/settings/screening` | `settings/screening.vue` | internal | auth, admin | ADMIN | Service area and digest time form; add / remove recipients; send test digest (one, selected, all) | Panels stack; `sm:grid-cols-2` |

### UI-7 Opportunities and activities

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/opportunities` | `opportunities/index.vue` | internal | auth, sales | ADMIN, STAFF | Filter query; create form (company) → detail; list shows value and next action | `sm:grid-cols-2` form and filters; record list |
| `/opportunities/[id]` | `opportunities/[id].vue` (1451 lines, the largest page) | internal | auth, sales | ADMIN, STAFF | Edit details + stage save; lines add / edit / delete; Won and Lost with confirm step; Reopen; activities create / complete; proposal draft, revision select, save, issue (confirm), signed upload (file input), issued actions; serve handoff checklist; history | Stacked panels; edit toggles; long single column on phones |
| `/activities` | `activities/index.vue` | internal | auth, sales | ADMIN, STAFF | Queue tabs (query); create form (opportunity or lead); complete inline with outcome + next | `sm:grid-cols-2` form; record list |

### UI-8 Offers and proposals

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/offers` | `offers/index.vue` | internal | auth, sales | ADMIN, STAFF | Create form → detail; list | `sm:grid-cols-2` form; record list |
| `/offers/[id]` | `offers/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit form + save | Single column |
| `/proposals` | `proposals/index.vue` | internal | auth, sales | ADMIN, STAFF | Read-only list of proposals → revision document | Record list |
| `/proposals/[id]/r/[revisionId]` | `proposals/[id]/r/[revisionId].vue` | internal | auth, sales | ADMIN, STAFF | Read-only proposal document (`ProposalDocumentView`) | `max-w-3xl` white document, `print:p-0` |
| `/settings/proposals` | `settings/proposals.vue` | internal | auth, admin | ADMIN | Letterhead form; logo upload (file input) and remove | Single column |

### UI-9 Campaigns and public intake

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/campaigns` | `campaigns/index.vue` | internal | auth, sales | ADMIN, STAFF | Public intake on/off toggle; create campaign → detail | `sm:grid-cols-2` form; record list |
| `/campaigns/[id]` | `campaigns/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit + save; status buttons; tracking links add / copy (clipboard) / toggle; sources add / toggle | Panels `lg:grid-cols-2` |
| `/inquire` | `inquire.vue` | default | none (public) | anyone | `PublicIntakeForm`; intake defaults off | `page-width` single column, env banner |
| `/t/[token]` | `t/[token].vue` | default | none (public) | anyone | `PublicIntakeForm` with tracking token | Same as `/inquire` |
| `/settings/intake` | `settings/intake.vue` | internal | auth, admin | ADMIN | Intake configuration form + save | Single column |

### UI-10 Administration

| Route | File | Layout | Guard | Roles | Current interactions | Responsive state |
|---|---|---|---|---|---|---|
| `/users` | `users.vue` | internal | auth, admin | ADMIN | Filter query; table of people; Create user `<dialog>`; person `<dialog>` with role change, deactivate / reactivate, password reset, require password change | Table (`data-table`); modal dialogs close on backdrop click |
| `/security` | `security.vue` | internal | auth, admin | ADMIN | Read-only security event table | `data-table` |
| `/settings` | `settings/index.vue` | internal | auth, admin | ADMIN | Links to registered settings sections | Record list |
| `/settings/access` | `settings/access.vue` | internal | auth, admin | ADMIN | Read-only list of Sales Access Rights | Record list |

For asynchronous staff views, check loading (`pending`), API errors (`AppAlert`) and empty lists (`AppEmpty`) where applicable. The settings index and access pages render registry entries synchronously and do not implement these states.

---

## Theme conventions

Names come from the work order. The color values are a UI-1 design decision and are not fixed here.

- **Pine** is the default theme for every user and every environment. **Charcoal** is the dark theme.
- Themes are CSS custom properties on `<html data-sales-theme="pine|charcoal">`, defined in Sales-local CSS (`sales_template/app/assets/css/`). Pages and Sales components use semantic tokens (canvas, paper, ink, muted, line, brand, success, warning, danger). No hard-coded hex values in pages.
- Each person's choice is stored on their device. With no stored choice, use Pine. Whether to follow the OS dark-mode setting is UI-1's call and must be written here when decided.
- Set the theme before first paint so pages do not flash the wrong theme.
- `color-scheme` follows the theme (`light` for Pine, `dark` for Charcoal).
- **Keep the environment cue.** Today `html[data-app-env="dev"]` turns the header and rail red and `stage` turns them green (`main.css`, `AppEnvBanner`). Both themes must keep DEV and STAGE visibly different from PRODUCTION.
- The proposal document (`ProposalDocumentView`) and its print output stay light in both themes.
- Contrast meets WCAG AA (4.5:1 body text, 3:1 large text and controls) in both themes, including focus rings.
- Do not edit `packages/crm-core`. Shell restyling happens in Sales-local layouts, components, or CSS scoped to Sales.

## Screenshot conventions

Every slice that changes visible UI attaches screenshots to its PR. Report the actual committed PNG paths with `required: true`. If capture fails, report the error and keep the requirement active.

For documentation-only work with no visual change or reference inputs, report `{ "required": false, "paths": [], "error": "" }`. The filename pattern below illustrates naming only. Never list a template as evidence or substitute an unrelated screenshot.

- Run the local Sales dev server (`pnpm dev`, http://localhost:5040) against a local lab database. No PROD data and no customer data. Never bind 3000, 5000, 5010, 5020, or 5030.
- Use headless Edge or Chrome already on the machine. Do not add capture dependencies.
- Viewports: **desktop 1440×900** and **mobile 390×844**.
- Each changed route: both themes × both viewports = 4 PNGs. Add one DEV-environment capture per slice to show the environment color still shows.
- Save under `agent-screenshots/sales-ui/<slice-key>/` as `<route-slug>--<pine|charcoal>--<desktop|mobile>.png`. Route slug: path with `/` replaced by `-`, dynamic segments as their name (for example `opportunities-id`, `proposals-id-r-revisionId`, `root` for `/`).
- Mobile captures of staff pages show the nav closed. Add `--menu-open` for one capture per slice with the drawer open.
- Stop the dev server when done.

---

## Coverage check

Work order validation on `396f6a0e849a2390d5f2d32f5bab82273ac8d8df` passed. PyYAML 6.0.3 `yaml.safe_load` parsed both `project-state.yaml` and the YAML front matter of `wip/WO-2026-12-17-sales-ui.md`. The state’s `authorization.active_work_order` and the order’s `id` both matched `WO-2026-12-17-sales-ui`. Repeat these checks if either file changes before merge.

Verified at `8e9b8af`:

- `git ls-files 'sales_template/app/pages/*.vue'` → **32** files. All 32 appear in the route inventory above, each once.
- `git ls-files 'sales_template/*.vue'` → **45** files: 32 pages + `app.vue` + 2 layouts (`auth`, `default`) + 10 components. All 13 non-page files are assigned in the slice table.
- Middleware: 5 files (`admin`, `auth`, `guest`, `prospect-desk`, `sales`), all listed. Plugins: 2, both listed.
- `packages/crm-core` Vue files: `layouts/internal.vue` and 5 components, listed as inherited. Core has no pages.

**Omissions:**

- `/account` — inherited shell destination (`packages/crm-core/app/layouts/internal.vue` Account link). Unresolved in Sales: no `sales_template/app/pages/account/index.vue` or `account.vue`. Distinct from `/account/password`, which is inventoried under UI-2 and does resolve.
- Left out on purpose, because they are not Sales UI routes: server API routes (`sales_template/server/api/`), the Control Plane, Martial Arts, and `marketing_site`.

Re-run before closeout. If any slice adds, removes, or renames a page, update the inventory and these counts in the same PR.
