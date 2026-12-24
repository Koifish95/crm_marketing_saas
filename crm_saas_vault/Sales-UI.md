---
type: reference
status: current
area: sales
updated: 2026-12-24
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

Inventory taken at `8e9b8afbae64d09aecd75fea4cae0373f1c20f6f` (the work order's `base_sha`). Updated to the as-built screens at the closeout check (`785ef6f`, issue #15); see [Closeout status](#closeout-status-ui-11-issue-15).

Rule from the work order: **preserve behavior.** Every route, redirect, guard, API call, and confirmation step listed here must still exist after a slice, unless Scott names the change.

---

## Slices

Child issues and the pull requests that merged them into `main` (tracker #1). Pages are listed once, under the slice that owns them; a PR may touch pages of more than one slice.

| Key | Slice | Pages | Other Vue files | Issues → merged PRs |
|---|---|---|---|---|
| UI-0 | Work order and route inventory (this note). Documentation only | — | — | #2 → #16; QA corrections #17 → #19, #18 → #20 |
| UI-1 | Theme foundation: Pine (default) and Charcoal (dark) tokens, theme choice, Sales-local shell and primitives, public and auth layouts | — | `app.vue`, `layouts/auth.vue`, `layouts/default.vue`, `AppAlert`, `AppBadge`, `AppButton`, `AppEmpty`, `AppField`, `AppPanel`, `assets/css/main.css`. Added in UI-1: `layouts/internal.vue` (Sales shell), `SalesThemeSwitch`, `SalesIcon`, `SalesDrawer`, `SalesRowGroup`, `SalesLoading` | #3 → #21 |
| UI-2 | Sign-in and account | `index`, `login`, `account/index` (added by #13), `account/password` | — | #13 → #47 |
| UI-3 | Dashboard | `dashboard` | — | #6 → #23 |
| UI-4 | Prospect desk | `prospects/index`, `prospects/[id]`, `prospects/import`, `settings/prospects` | — | #9 → #27; #39 → #41; settings page #12 → #46 |
| UI-5 | Companies and contacts | `companies/index`, `companies/[id]`, `contacts/index`, `contacts/[id]` | `SalesHistory` (shared with UI-6, UI-7) | #8 → #26; #37 → #44 |
| UI-6 | Leads and lead screening | `leads/index`, `leads/[id]`, `settings/screening` | — | #7 → #25; #38 → #43 (wording); settings page #12 → #46 |
| UI-7 | Opportunities and activities | `opportunities/index`, `opportunities/[id]`, `activities/index` | `SalesActivityComplete`. Added for `opportunities/index` (issue #4): `components/opportunities/StageGroup`, `DeskRow`, `Inspector`, `CreateForm`, and `utils/opportunity-desk.ts`. Added for `opportunities/[id]` (issue #5): `components/opportunities/WorkspaceLines`, `WorkspaceProposal`, and `utils/opportunity-workspace.ts` | #4 → #24; #5 → #32; activities #6 → #23; header layout #38 → #43 |
| UI-8 | Offers and proposals | `offers/index`, `offers/[id]`, `proposals/index`, `proposals/[id]/r/[revisionId]`, `settings/proposals` | `ProposalDocumentView`; added `components/offers/CatalogRow` | offers #10 → #40; proposals #11 → #45; settings page #12 → #46 |
| UI-9 | Campaigns and public intake | `campaigns/index`, `campaigns/[id]`, `inquire`, `t/[token]`, `settings/intake` | `PublicIntakeForm`; added `PublicInquiryExperience`, `components/campaigns/Outcomes` | campaigns #10 → #40; public pages #14 → #42; settings page #12 → #46 |
| UI-10 | Administration | `users`, `security`, `settings/index`, `settings/access` | added `components/settings/SaveBar` (all settings forms) | users and security #13 → #47; settings #12 → #46 |
| UI-11 | Closeout: route coverage check, both-theme desktop and mobile QA record, return, durable notes, archive | all | all | #15 (this closeout). Gap lists from #28 and #36 could not be read from the unattended run; see [Closeout status](#closeout-status-ui-11-issue-15) |

`SalesHistory` is owned by UI-5. UI-6 and UI-7 consume it and must not fork it.

Total at `8e9b8af`: 32 pages in UI-2 to UI-10, plus 13 other Vue files (`app.vue`, 2 layouts, 10 components), 45 Vue files in `sales_template`. UI-1 adds 6 (1 layout, 5 components): 51 Vue files, still 32 pages. At the closeout check (`785ef6f`): **33 pages** (UI-2 added `account/index.vue`) and **62 Vue files** (`app.vue`, 3 layouts, 25 components, 33 pages).

---

## What Sales inherits

Sales `extends: ['@crm/core']` (`sales_template/nuxt.config.ts`). The work order forbids shared core changes. A slice may override or replace these **inside `sales_template/`** only.

| Inherited from `packages/crm-core` | Used by | Notes |
|---|---|---|
| Layout `internal` (`app/layouts/internal.vue`) | every staff page | Staff shell: brand, nav from the registry, signed-in user, hard-coded **Account** `NuxtLink` to `/account`, Log out, env switcher. Below 1024 px a **Menu / Close** button opens the nav as a drawer with a backdrop and locks body scroll; at 1024 px and up the nav is a sticky rail (`app/assets/css/staff-shell.css`). Navigating closes the drawer. **Shadowed since UI-1** by `sales_template/app/layouts/internal.vue`, which keeps the same Account link, Log out and env switcher; core's file and `staff-shell.css` are unchanged but no longer render the Sales shell |
| `staff-shell.css` | every staff page | Loaded by the core layer's `css` |
| Plugin `00.core-shell` | all | Imports core shell registration |
| Components `AppPageHeader`, `AppEnvBanner`, `AppEnvSwitcher`, `AppBrandMark`, `AppRecordWorkspace` | headers on most pages; `AppEnvBanner` in all three Sales layouts (`default`, `auth`, inherited `internal`); `AppEnvSwitcher` in `auth` and inherited `internal` only (not `default`) | Sales can wrap or shadow them with Sales-local components |
| Nav registry (`shared/utils/nav`) | `sales_template/lib/register-sales-shell.ts` | Sales registers Leads (10.5), Prospects (11), Companies (12), Opportunities (16), Activities (20), Contacts (24), Campaigns (55), Offers (58), Proposals (59). Visible to ADMIN, or STAFF with `VIEW_SALES`. Prospects is also hidden unless the prospect desk is enabled. Leads sits directly after Dashboard. |
| Settings registry (`shared/utils/settings-registry`) | `settings/index` | Sales registers Access (10), Public intake (20), Lead screening (25), Proposal letterhead (30), Prospect desk (40) |
| Permission catalog | `settings/access` | Lists Sales Access Rights registered on core |

Core contributes **no pages**. Every route in the inventory table below comes from `sales_template/app/pages/`. The shell hard-codes one destination outside the nav registry: **Account** → `/account`. At `8e9b8af` it did not resolve; since #13 (PR #47) `sales_template/app/pages/account/index.vue` implements it, and it links on to `/account/password`. The closeout test `tests/ui/sales-journeys.test.ts` checks that every link and redirect in Sales resolves to a page.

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

## Route inventory (33 pages)

Layout: `internal` is the Sales staff shell (UI-1 shadows core's); `auth` and `default` are Sales layouts. "Roles" is who the page guard lets in; the server APIs check Access Rights again. All routes under `sales_template/app/pages/`. "As built" describes each screen after its slice merged, as checked at `785ef6f`; the pre-redesign description is in git history of this note (`8e9b8af`). Every screen behind an API shows loading (`SalesLoading`), an error (`AppAlert`, with **Try again** where the slice added one) and an empty state (`AppEmpty`) unless the row says otherwise. Below 640 px every two-column form collapses to one column; below 1024 px the rail becomes the drawer.

### UI-2 Sign-in and account

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/` | `index.vue` | none (redirect only) | — | all | Redirects (replace) to `/dashboard` if signed in, else `/login` | n/a | unchanged |
| `/login` | `login.vue` | auth | guest | signed-out | Email + password → `POST /api/auth/login`; both fields checked before the call (`aria-invalid`); error alert; pending state; goes to the server's `redirectTo`. Theme switch and env cue on the auth layout | Centered single column | #21, #47 |
| `/account` | `account/index.vue` | internal | auth | any signed-in | **Added by #13.** Name, email and role of the signed-in person; link to change password; "Not signed in" empty state. Resolves the shell's Account link | Single column | #47 |
| `/account/password` | `account/password.vue` | auth | auth | any signed-in | Current, new and confirm fields → `POST /api/auth/password`; empty fields and a mismatched confirmation caught before the call; required when `mustChangePassword` (auth and guest redirect here); Back to account; Sign out → `/login` | Same as login | #47 |

### UI-3 Dashboard

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/dashboard` | `dashboard.vue` | internal | auth | ADMIN, STAFF, VIEWER (API requires `VIEW_SALES`) | **New leads waiting** first for ADMIN and STAFF: up to 5 Real leads in stage New, oldest first, with Call and Text when a phone is on file; a short line when none wait. VIEWER does not see that block and the API omits it. **Work today** keeps Overdue and Due today counts (zero shown), rows link to the related record and keep queue URLs; Active opportunities. **Reporting** below: range preset / custom dates (query string, still usable when the request fails), pipeline, revenue, source performance, campaign performance, tracking link clicks. Monthly figures say "per month" and hide when neither the open pipeline nor the period has a monthly amount. Dates show no seconds. | Work panels stack; report tables become row groups | #23 |

### UI-4 Prospect desk

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/prospects` | `prospects/index.vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | Outreach status (pause, mailbox, cap, resume) first; review queue and outreach lists as `?view=`; All-prospects filters `?state=` / `?reason=`; first-email review context; the three-touch scope explained before approving; Approve one / Approve all need a second confirm click; Skip; Do not contact; Discover form and Look for emails again start background runs (polled) | Stats wrap two-up; long values wrap | #27, #41 |
| `/prospects/[id]` | `prospects/[id].vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | Status, outreach, contact and first email; Approve (second confirm), Promote (when eligible), Skip, Pause, Do not contact, Return to review → `POST /api/prospects/{id}/{action}`; result alert; links to a possible duplicate and to promoted company / opportunity | Panels stack; long URLs wrap | #27, #41 |
| `/prospects/import` | `prospects/import.vue` | internal | auth, sales, prospect-desk | ADMIN, STAFF; desk enabled | Add one business; paste or upload a list; parse warnings for skipped rows shown before submit; the large-file message shown once; import run polled; result counts | One column | #27, #41 |
| `/settings/prospects` | `settings/prospects.vue` | internal | auth, admin | ADMIN | Desk settings (states, categories, send cap, touch schedule, templates, mailbox, encrypted mailbox password kept when blank and never echoed) → `PATCH /api/settings/prospects`; field-level validation; consequential changes listed for a second confirm click; shared save bar with unsaved-edit guard | Panels stack | #46 |

### UI-5 Companies and contacts

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/companies` | `companies/index.vue` | internal | auth, sales | ADMIN, STAFF | Search and lifecycle filter (query); New company form → detail, typed values kept when the save fails; rows preview missing phone / website instead of blanks; filtered-empty and empty states | Rows wrap long names | #26, #44 |
| `/companies/[id]` | `companies/[id].vue` | internal | auth, sales | ADMIN, STAFF | Edit details (form stays open on failure, restores saved values when closed); contacts (Manage contacts → `/contacts?accountId=`), every linked deal (`/opportunities?accountId=`), activities, history; each panel retries on its own | Panels stack | #26, #44 |
| `/contacts` | `contacts/index.vue` | internal | auth, sales | ADMIN, STAFF | Company filter (`?accountId=`) and search; New contact (company required, typed values kept on failure) → detail | Rows wrap long names and emails | #26, #44 |
| `/contacts/[id]` | `contacts/[id].vue` | internal | auth, sales | ADMIN, STAFF | Email / call actions; company link; every deal naming the contact as primary, including at a previous company; edit + save (moves only to an existing company); history; panel retries | One column | #26, #44 |

### UI-6 Leads and lead screening

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/leads` | `leads/index.vue` | internal | auth, sales | ADMIN, STAFF | Search, stage, screening, Deleted leads (Hide / Show only / Include) and Mine filters round-trip in the URL (unknown values ignored; Back from a lead returns to the same results); deleted leads are hidden by default and carry a Deleted badge when shown; New lead in a drawer from the header (needs a way to reach the person before the API call); rows show stage, screening, duplicate flag, owner and contact actions | Drawer full width; rows wrap | #25, #43 |
| `/leads/[id]` | `leads/[id].vue` | internal | auth, sales | ADMIN, STAFF | Top block (issue #76): name, waiting time or last contact (past New with none saved: how long ago they came in and "No contact recorded"), what they asked for (website message with **Show all**, job details), Call / Text / Email, then one-press call results **Reached them** / **Left a message** / **No answer** (`POST /api/leads/{id}/call`, MANAGE_SALES; hidden without it); received date in browser time; Details and assignment starts collapsed below 1024 px, with the Not saved badge and save bar still shown; assignment first in the details form (Owner never blank for unassigned or deactivated owners); stage buttons blocked while edits are unsaved; screening move (Real / Suspicious / Spam); Convert → opportunity; Delete (MANAGE_SALES, no confirm; the following message offers Undo); a deleted lead says Deleted, when and by whom, offers Restore, and refuses edits until restored; a converted lead links to its records, offers no Convert or Delete, and can still correct owner, submitted company, source, campaign and source detail; original capture shown; history. Retention plan: [[Sales-Lead-Retention]] | One column | #25 |
| `/settings/screening` | `settings/screening.vue` | internal | auth, admin | ADMIN | Who gets lead emails (add, lowercased, max 10; remove asks first; test delivery per address); service area (ZIP prefixes, states validated so the saved area matches what was typed); daily Suspicious digest hour and time zone; shared save bar | Panels stack | #46 |

### UI-7 Opportunities and activities

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/opportunities` | `opportunities/index.vue` | internal | auth, sales | ADMIN, STAFF | Header search (name, debounced, 200-character cap) + New opportunity drawer (client validation, same POST, → detail); Open / Won / Lost filter buttons with counts (`?stage=`; a legacy single active stage narrows to that group); collapsible Working, Proposal / Quote, Decision groups; rows show company, one-time and recurring separately, next action and a direct link; selecting a row opens a dismissible inspector (`?selected=`) with contact email / call, services, next task, recent activity and Open full record; `?accountId=` kept with a Clear chip; a failed reload keeps the last rows under the error; focus moves to the inspector heading and returns to the row | Inspector beside the list at 1280 px and up; overlay sheet from 1024 to 1279 px; full-width modal sheet below 1024 px (list and shell `inert`, Tab trapped, scroll and focus restored) | #24, #43 |
| `/opportunities/[id]` | `opportunities/[id].vue` | internal | auth, sales | ADMIN, STAFF | Header: name, stage, company, one-time and recurring value, next action (Overdue / Due today in Denver days, in-place Complete, or Add next action; Won → handoff; Lost → reason). Stage buttons (`aria-pressed`) and Close (Mark Won; Lost… reveals reason / notes) under it; an opportunity made from a lead shows What they asked for (message and job details, read from the source lead) below the header (issue #82); open-task confirm step takes focus. Sections Summary, Commercial lines, Proposal, Activities, History with anchor nav (`#summary`, `#lines`, `#proposal`, `#activities`, `#history`, `#outcome`, `#handoff`). Lines add / edit / delete; proposal draft, revisions, save, Issue → Confirm Issue (refused until saved), signed upload, issued actions; serve handoff checklist after Won; Reopen. Unsaved detail, Lost and draft edits survive refreshes; failed activity / proposal loads show Try again | Header two columns at 1024 px and up; section nav scrolls sideways; no page overflow at 390 px | #32, #43 |
| `/activities` | `activities/index.vue` | internal | auth, sales | ADMIN, STAFF | Queue tabs (`aria-pressed`, query values kept) and Mine filter; New activity (opportunity or lead); quick completion with outcome and follow-up (`SalesActivityComplete`); rows link to the related record; a failed load does not show the empty-queue state | Rows stack | #23 |

### UI-8 Offers and proposals

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/offers` | `offers/index.vue` | internal | auth, sales | ADMIN, STAFF | Catalog grouped for comparison, filtered by type and status, sorted by price (`CatalogRow`, monthly prices labelled); New offer (blank names refused, cents kept as integers) → detail | Rows stack | #40 |
| `/offers/[id]` | `offers/[id].vue` | internal | auth, sales | ADMIN, STAFF | Pricing and status form (pricing type, default unit price, status) + save; changing a price does not rewrite existing opportunity lines; Back to offers | One column | #40 |
| `/proposals` | `proposals/index.vue` | internal | auth, sales | ADMIN, STAFF | Read-only list with status filter from the query (unknown ignored) and counts; issued / sent dates first for issued rows, updated for drafts; each row opens its current revision document | Rows stack | #45 |
| `/proposals/[id]/r/[revisionId]` | `proposals/[id]/r/[revisionId].vue` | internal | auth, sales | ADMIN, STAFF | Read-only document (`ProposalDocumentView`, light in both themes); drafts marked editable, issued states locked; downloads only for issued revisions; lifecycle dates; revisions newest first; Print opens the browser dialog once | Document full width; print without chrome | #45 |
| `/settings/proposals` | `settings/proposals.vue` | internal | auth, admin | ADMIN | Letterhead: logo (PNG or JPEG only, saved on pick; remove needs a second confirm click), business name (required), contact details, default terms; unsaved edits survive a logo upload reload; shared save bar | Panels stack | #46 |

### UI-9 Campaigns and public intake

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/campaigns` | `campaigns/index.vue` | internal | auth, sales | ADMIN, STAFF | Public intake switch (says it controls only `/inquire`); campaigns by status with attribution after tracked leads; New campaign (blank name refused, budget in dollars) → detail | Rows stack | #40 |
| `/campaigns/[id]` | `campaigns/[id].vue` | internal | auth, sales | ADMIN, STAFF | Campaign overview edit + save; status buttons; tracking links add / copy / toggle; sources add / toggle; Attribution and outcomes (`campaigns/Outcomes`); Back to campaigns | Panels stack | #40 |
| `/inquire` | `inquire.vue` | default | none (public) | anyone | `PublicInquiryExperience` + `PublicIntakeForm`: loading, unavailable (intake off by default), error, form and submitted states; required fields checked before posting; field ids and autocomplete unchanged | Single column; no staff navigation | #42 |
| `/t/[token]` | `t/[token].vue` | default | none (public) | anyone | Same form with the tracking token; unknown or inactive tokens show an invalid-link state that names neither token nor campaign | Same as `/inquire` | #42 |
| `/settings/intake` | `settings/intake.vue` | internal | auth, admin | ADMIN | Accept inquiries switch (confirm step for opening or closing the public page only); what people read (intro, help, button, thank-you, unavailable copy); form fields in form order (label, help, order, visible, required; catalog fields fixed); shared save bar | Panels stack | #46 |

### UI-10 Administration

| Route | File | Layout | Guard | Roles | As built | Narrow layout | Merged in |
|---|---|---|---|---|---|---|---|
| `/users` | `users.vue` | internal | auth, admin | ADMIN | Role summary (counts, locked accounts, password changes due); people list with filter; Create user `<dialog>`; person `<dialog>` with role change, lock / unlock (second confirm), set password and require a change as separate actions; refuses self-lock and self-password from this page | Rows stack; dialogs full width | #47 |
| `/security` | `security.vue` | internal | auth, admin | ADMIN | Read-only security activity with Result filter and count; known actions labelled, unknown codes shown as they are; no IP addresses or user agents | Each event a labelled card | #47 |
| `/settings` | `settings/index.vue` | internal | auth, admin | ADMIN | Registered sections grouped by operator task (for example Take in leads, Send proposals); unknown sections kept; empty tasks dropped. Synchronous: no loading or error state | Groups stack | #46 |
| `/settings/access` | `settings/access.vue` | internal | auth, admin | ADMIN | Read only: what each Sales Access Right allows and the starting roles that grant them; links to All settings and Users. Synchronous: no loading or error state | One column | #46 |

All settings form pages ask before leaving with unsaved edits, block closing the tab only while edits are unsaved, and show save status in `components/settings/SaveBar` (#46).

---

## Route-to-evidence matrix

Screenshots committed under `agent-screenshots/` at `785ef6f` plus this closeout, by route, theme and viewport (desktop 1440 × 900, mobile 390 × 844). Each cell names the merged PR whose screenshots cover it (**#15** is this closeout: its issue number, because its PR number is not known yet); **—** is a gap. All captures are DEV environment with synthetic fixtures. Root-level files without a theme in the name (`leads-1280.png`, `opportunities-*.png`, from #43) are Pine. Tests name the test files that cover the route's behavior.

| Route | Pine desktop | Pine mobile | Charcoal desktop | Charcoal mobile | Tests |
|---|---|---|---|---|---|
| `/` | n/a (redirect) | n/a | n/a | n/a | `sales-journeys` |
| `/login` | #21, #47 | #15 (qa2) | #21 | #47 | `account-security`, `sales-theme-shell` |
| `/account` | #47 | #15 (qa2) | #15 (qa2) | #47 | `account-security` |
| `/account/password` | #15 (qa2) | #47 | #15 | #15 (qa2) | `account-security` |
| `/dashboard` | #21, #23 | #21, #23 | #21, #23 | #21, #23 (+ menu open #21) | `daily-work` |
| `/prospects` | #27, #41 | #27 | #27 | #15 (qa2) | `prospects-review` |
| `/prospects/[id]` | #15 (qa2) | #15 (qa2) | #41 | #27 | `prospects-review` |
| `/prospects/import` | #27, #41 | #15 (qa2) | #15 (qa2) | #27 | `prospects-review` |
| `/settings/prospects` | #46 | #15 (qa2) | #15 (qa2) | #46 | `settings-pages` |
| `/companies` | #26 | #15 (qa2) | #15 (qa2) | #15 | `company-contact-workflows` |
| `/companies/[id]` | #26, #44 | #15 (qa2) | #15 (qa2) | #26, #44 | `company-contact-workflows` |
| `/contacts` | #15 | #15 (qa2) | #15 (qa2) | #26 | `company-contact-workflows` |
| `/contacts/[id]` | #44 | #26 | #26, #44 | #15 (qa2) | `company-contact-workflows` |
| `/leads` | #25, #43 | #25 | #25 | #25 | `lead-triage` |
| `/leads/[id]` | #25 | #25 | #25 | #25 | `lead-triage` |
| `/settings/screening` | #15 (qa2) | #15 | #46 | #15 (qa2) | `settings-pages` |
| `/opportunities` | #24, #43 | #24, #43 | #24 | #24 | `opportunities-desk`, `opportunities-header-layout` |
| `/opportunities/[id]` | #32 | #32 | #32 | #32 | `opportunity-workspace` |
| `/activities` | #23 | #23 | #23 | #23 | `daily-work` |
| `/offers` | #15 (qa2) | #40 | #40 | #15 (qa2) | `campaigns-offers` |
| `/offers/[id]` | #40 | #15 (qa2) | #15 (qa2) | #40 | `campaigns-offers` |
| `/proposals` | #45 | #45 | #45 | #45 | `proposal-review` |
| `/proposals/[id]/r/[revisionId]` | #45 | #45 | #45 | #45 | `proposal-review`, `proposal-footer` |
| `/settings/proposals` | #15 (qa2) | #15 | #46 | #15 (qa2) | `settings-pages` |
| `/campaigns` | #40 | #15 (qa2) | #15 (qa2) | #40 | `campaigns-offers` |
| `/campaigns/[id]` | #15 (qa2) | #40 | #40 | #15 (qa2) | `campaigns-offers` |
| `/inquire` | #42 | #42 | #42 | #42 | `public-inquiry` |
| `/t/[token]` | #42 | #42 | #42 | #42 | `public-inquiry` |
| `/settings/intake` | #15 (qa2) | #46 | #15 | #15 (qa2) | `settings-pages` |
| `/users` | #47 | #15 (qa2) | #15 (qa2) | #47 | `users-directory` |
| `/security` | #15 (qa2) | #15 | #47 | #15 (qa2) | `account-security` |
| `/settings` | #46 | #15 (qa2) | #15 (qa2) | #46 | `settings-pages` |
| `/settings/access` | #15 (qa2) | #46 | #15 | #15 (qa2) | `settings-pages` |

Every route is in `tests/ui/sales-journeys.test.ts` (layout and guards, link resolution). **#15 (qa2)** marks the 41 cells filled by the second closeout pass, in `agent-screenshots/sales-ui/UI-11/issue-15-qa2/` as `<route-slug>--<theme>--<viewport>.png`. With them, **all 128 cells (32 routes × 4) have a capture**, including Pine desktop and mobile for `/prospects/[id]` (prospect desk enabled in the lab database). Those captures grow the browser to the page's full height before capturing, so the sticky settings save bar sits at the end of the form instead of over the fields, and the dev-only Nuxt DevTools pill is hidden. No capture has horizontal overflow (checked as `scrollWidth <= innerWidth`).

The rendered journey script `sales_template/tests/e2e/sales-journey.e2e.mjs` adds step captures of the same journey in `issue-15-qa2/journey-desktop/` and `issue-15-qa2/journey-mobile/`: dashboard after sign-in, intake confirm step, issued proposal, Won with handoff.

---

## Theme conventions

Names come from the work order. The color values are a UI-1 design decision and are not fixed here.

- **Pine** is the default theme for every user and every environment. **Charcoal** is the dark theme.
- Themes are CSS custom properties on `<html data-sales-theme="pine|charcoal">`, defined in Sales-local CSS (`sales_template/app/assets/css/`). Pages and Sales components use semantic tokens (canvas, paper, ink, muted, line, brand, success, warning, danger). No hard-coded hex values in pages.
- Each person's choice is stored on their device. With no stored choice, use Pine. UI-1 decided: **do not follow the OS dark-mode setting.** Pine is the default until the person picks Charcoal.
- Set the theme before first paint so pages do not flash the wrong theme.
- `color-scheme` follows the theme (`light` for Pine, `dark` for Charcoal).
- **Keep the environment cue.** Today `html[data-app-env="dev"]` turns the header and rail red and `stage` turns them green (`main.css`, `AppEnvBanner`). Both themes must keep DEV and STAGE visibly different from PRODUCTION.
- The proposal document (`ProposalDocumentView`) and its print output stay light in both themes.
- Contrast meets WCAG AA (4.5:1 body text, 3:1 large text and controls) in both themes, including focus rings.
- Do not edit `packages/crm-core`. Shell restyling happens in Sales-local layouts, components, or CSS scoped to Sales.

## UI-1 theme foundation (as built)

- Tokens: `@theme` in `app/assets/css/main.css` holds Pine, so the page is Pine with no attribute, no storage, or no JavaScript. `html[data-sales-theme="charcoal"]` overrides them. The `navy-*` token names are kept so existing pages and core components re-theme without edits; in Sales they carry pine (Pine) or ivory text (Charcoal).
- Pine: canvas porcelain `#faf9f6`, paper `#ffffff`, ink `#16181a`, brand/primary pine `#124b32` with white text. Charcoal: canvas `#14181e`, paper `#1b2028`, ink ivory `#f3eee2`, primary gold `#ffb526` with dark text `#14181e`. Solid fills use `--sales-accent` / `--sales-on-accent`, not `bg-navy-900`.
- Type: serif headings (`--font-display`: Iowan Old Style, Palatino Linotype, Georgia), sans controls (Segoe UI / system). System fonts only. Radius `sm/md/lg` = 0.25 / 0.375 / 0.5 rem.
- Choice: `localStorage["sales-theme"]` (`pine` or `charcoal`). An inline head script (`app/utils/sales-theme.ts`, injected by `app.vue`) sets `data-sales-theme` and `color-scheme` before first paint. The server never renders `data-sales-theme`, so hydration cannot reset it. If saving fails, the choice applies until reload and the switch says so.
- Control: `SalesThemeSwitch` (a labelled group of two `aria-pressed` buttons) in the rail footer, the mobile header and the auth layout. Public pages (`default` layout) follow the stored choice without a control.
- Environment cue: the core `AppEnvBanner` stays on all three layouts. DEV (`#c62828`) and STAGE (`#2e8b57`) also draw a 3 px stripe on the rail, mobile header and auth page (`--sales-env`). PRODUCTION has neither. DEV/STAGE no longer recolor the brand tokens.
- Light surfaces: `.proposal-doc` and `.sales-light-surface` re-declare Pine tokens, so the proposal document stays light in both themes and in print.
- Shell: compact 14 rem rail with icons from the shared nav registry (role and access-right gating unchanged). Below 1024 px the rail is a drawer: the Menu button sets `aria-expanded`, focus moves to Close, Tab stays inside, Escape or the backdrop closes it and returns focus to Menu, a route change closes it, and the closed drawer is `visibility: hidden` so Tab cannot reach it.
- Shared primitives for later slices: `SalesDrawer` (native modal `<dialog>`, Escape and backdrop close, focus restored, closes on route change), `SalesRowGroup` + `.sales-row` / `.sales-row-title` / `.sales-row-meta`, `.sales-form` grid, `SalesLoading` (skeleton with `role="status"`), `AppEmpty` (with icon), `AppAlert` (error/warning/success/info), `SalesIcon`.
- The rail's **Account** link goes to `/account`. At UI-1 that had no Sales page; UI-2 (#13, PR #47) added it.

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

Verified at `8e9b8af`: 32 pages, 45 Vue files, 5 middleware, 2 plugins; core contributes `layouts/internal.vue` and 5 components and no pages.

Re-verified at the closeout (`785ef6f`, issue #15):

- `git ls-files 'sales_template/app/pages/*.vue'` → **33** files. All 33 appear in the route inventory above, each once. New since `8e9b8af`: `account/index.vue` (#13, PR #47). None removed or renamed.
- `git ls-files 'sales_template/*.vue'` → **62** files: 33 pages, `app.vue`, 3 layouts (`auth`, `default`, `internal`), 25 components.
- Middleware: still 5 (`admin`, `auth`, `guest`, `prospect-desk`, `sales`). Plugins: still 2. Every page keeps the layout and guards from the `8e9b8af` inventory.
- `sales_template/tests/ui/sales-journeys.test.ts` makes these checks permanent: page list and per-page layout and guards, this note listing each page file once, every internal link, redirect and registry destination resolving to a page, and one end-to-end journey (public intake on → inquiry → lead → convert → opportunity → lines → proposal draft → Issue → call completed with follow-up → Won → serve handoff; plus a Lost outcome).
- That vitest file drives the **services** behind the pages and reads page **source**; it cannot catch broken UI wiring. `sales_template/tests/e2e/sales-journey.e2e.mjs` (second closeout pass) drives the **rendered pages** in headless Chrome or Edge over the DevTools protocol, with no added dependency: signed-out redirect to `/login?redirect=`; empty sign-in refused (`aria-invalid`) then real sign-in → `/dashboard`; Charcoal persists across a reload (`data-sales-theme`, `color-scheme`, `localStorage`), then back to Pine; rail **Account** → `/account`; intake switched off through `/settings/intake` (toggle, save, **Yes, save these changes** confirm, then a reload must show it off) → `/inquire` unavailable; switched on the same way; empty inquiry refused, synthetic inquiry → **Inquiry received**; `/leads` search → lead detail → **Convert Lead** → `/opportunities/{id}`; **Add line**; **Create Draft Proposal** → **Issue** → **Confirm Issue**; `/activities` New activity → **Complete** with outcome and a follow-up; **Mark Won** → focused **Confirm Won** (open follow-up) → handoff, where reaching the handoff without the confirm step, or seeing it before **Confirm Won** is pressed, fails the step; converted lead offers no Convert; **Log out** → `/login` and staff pages redirect again. It checks for no horizontal overflow at each main step. It is not in `pnpm test`. Since 2026-12-24 (issue #77) run it with `pnpm test:screens [--only <screen>]`, which prepares its own server, temporary database and made-up data, adds pictures of the dashboard, leads, a website lead, Prospects, Settings and a proposal, and saves them in `sales_template/test-screens/` (see `sales_template/AGENTS.md`). Second pass result: **15 of 15 steps passed at 1440 × 900 and at 390 × 844** (mobile opens the drawer for Account and Log out). Third pass (QA on PR #62): two steps could pass without exercising their safeguard. The off step no-opped when intake was already off (as on a fresh lab database), and the Won step accepted a direct handoff. Now the off step first turns intake on as setup, then **must** flip it off through the confirm step, and both intake steps fail if the switch was already in the requested state or does not persist after a reload. The Won step requires the Confirm Won group. Third pass result on a fresh lab database: **15 of 15 at 1440 × 900**; a second run on the same database (intake already on, the re-run path) **15 of 15 at 390 × 844**. Captures of the two strict steps: `agent-screenshots/sales-ui/UI-11/issue-15-qa3/`.

**Omissions:**

- None among Sales pages. `/account`, omitted at `8e9b8af`, now resolves.
- Left out on purpose, because they are not Sales UI routes: server API routes (`sales_template/server/api/`), the Control Plane, Martial Arts, and `marketing_site`.

## Closeout status (UI-11, issue #15)

**The work order stays active.** UI-11 was asked to close it only when complete. These items are unresolved:

1. **Screenshot gaps: closed.** The second pass filled the remaining 41 cells (`agent-screenshots/sales-ui/UI-11/issue-15-qa2/`), including Pine `/prospects/[id]`. Every route now has all four theme × viewport captures. Only UI-1 has a `--menu-open` capture; the rendered journey opens the mobile drawer for Account and Log out and passes.
2. **#28 and #36 not checked.** The issue asks to fill the screenshot gaps listed in #28 and #36. The unattended runs have no GitHub access, so those lists were never read. Both passes worked from the matrix instead, and the matrix now has no empty cell. Someone still needs to confirm #28 and #36 name nothing beyond the matrix, such as a state capture like a dialog open or an error.
3. **Visual defects seen during QA** (not fixed here, no new features in a closeout):
   - `/account/password` (Charcoal desktop): **Back to account** and **Sign out** sit at different heights.
   - `/security` (Pine mobile): the **Success** result badge stretches the full width of its column instead of fitting its text.
   - `/security` (Charcoal mobile, second pass): same stretched **Success** badge.
   - Question, not necessarily a defect: the serve handoff after Won (seen in the rendered journey) always says "Add a Martial Arts product instance" (`server/services/sales.ts`, `opportunityServeHandoff`), whatever was sold. That may be intended while Martial Arts is the only product served. It is business copy, so a closeout does not change it.
4. **Capture artifact: fixed in the second pass.** The first pass's full-page captures drew the sticky save bar over the fields. The second pass grows the viewport to the page height before capturing, so the bar sits at the end of the form. The first pass's 8 files are left in `issue-15/` as they were. Lab-data note: the letterhead business name in `settings-proposals--pine--desktop` reads "Martial Arts". A first lab start had no brand variables, and that value was saved into the throwaway database. It is not a product default.
5. **Stale durable note.** `Current-State.md` still says the order has "documentation registered, no redesign code yet". The closeout rule says to update it only when the order closes, so it was not changed here.
6. **Owner acceptance.** Scott has not accepted the redesign. When it closes, record it as **code-shipped, owner acceptance pending**.

When these are resolved: update `Current-State.md` and `project-state.yaml` (`authorization.active_work_order: null`), set this note's status, write `wip/WO-2026-12-17-sales-ui-return.md` per `Work-Order-Protocol.md`, and move the order and the return to `wip/archive/`.
