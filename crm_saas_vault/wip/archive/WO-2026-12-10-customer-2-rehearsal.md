---
type: work-order
status: done
id: WO-2026-12-10-customer-2-rehearsal
milestone: none
decision_refs:
  - "SaaS-Decisions#2026-12-08 — Working price for website + Sales CRM"
base_sha: "4ec13a6b2"
authorized: yes
authorized_scope: |
  Authorized by Scott in chat 2026-12-10 ("Yes" to writing this work order
  and starting Part A). Rehearse onboarding customer #2 for the
  website + Nuxxion Sales package, timing every step.
  Part A (Nuxxion VPS, through the Control Plane): create the pretend
  customer "Rehearsal Landscaping" (slug rehearsal-landscaping), add a Sales
  product instance (PROD + DEV with their nuxxion.com hostnames and
  certificates), and follow docs/12 - new-customer-runbook.md steps 2-9 as
  the operator: first sign-in and password change, letterhead, offers, lead
  screening and its service area, lead-email recipients (Scott's address
  only), keyed test leads to the REHEARSAL environments only, backup check.
  Afterwards stop or decommission both environments (volumes kept).
  Part B (this PC only): turn the Top Tier site into a reusable website
  template, build "Rehearsal Landscaping" from it locally with its quote form
  pointed at the rehearsal DEV, and write down (not perform) the Pi hosting
  steps. The template's folder is agreed with Scott before Part B starts.
forbidden_scope: |
  No change to Top Tier (DEV or PROD), Acme or Strategic Insights. No test
  lead to any Top Tier environment. No email to anyone but Scott. No
  Nuxxion code changes: gaps are written down, not fixed. No Koi-Pi, nginx,
  Cloudflare or DNS changes (the *.nuxxion.com wildcard already covers the
  rehearsal hostnames). No Control Plane deploy. No hard delete of rows or
  volumes. Never docker compose down -v, never prune. No outreach.
expected_outputs:
  - operations
  - durable_docs
durable_docs:
  - docs/12 - new-customer-runbook.md
  - Current-State.md
  - project-state.yaml
---

# Customer #2 rehearsal

Drafted and authorized 2026-12-10 by Claude with Scott. Plan step 5 of the outreach plan (website + Sales for local service businesses; price $1,000 setup + $199/month).

## Why

Only half of what we sell has a procedure. The CRM has `docs/12 - new-customer-runbook.md`. The website half (build, Pi hosting, form wired to Nuxxion) was done by hand once for Top Tier. Before a real customer says yes, we want one honest end-to-end run, with times, so the first real onboarding is not a scramble and we know whether $1,000 covers the hours.

## Before Part A (checked 2026-12-10, read-only)

VPS `ubuntu-s-2vcpu-4gb-nyc1`: 2.3 GB of 3.9 GB memory available, 61 GB disk free, load 0.2. Seven containers use 13–210 MB each. A Sales PROD + DEV pair adds about 150–300 MB.

## Successful criteria

- **Done:** rehearsal PROD and DEV healthy over HTTPS; a Real test lead to the rehearsal emails Scott, a Suspicious one waits for the digest, a Spam one sends nothing; a backup of the rehearsal PROD succeeds; both environments stopped or decommissioned afterwards with volumes kept.
- **Output:** a customer #2 onboarding checklist covering both halves, each step with its real time, promoted into `docs/12 - new-customer-runbook.md`; a gap list (manual, confusing or slow steps) for Scott to rank.
- **Owner-accepted:** Scott reviews the checklist and the gap list.

## Hard stops

Top Tier stays untouched. No test leads to Top Tier. No `down -v`, no prune. No Pi changes. Stop condition: write the return, update the durable docs, do not start fixing gaps without a new work order.

## Progress

### Part A, steps 2–3 (2026-12-10, Claude through the Control Plane API over SSH)

| Step | Start (UTC) | Done | Time | Notes |
|---|---|---|---|---|
| 2. Customer account | 21:15:11 | 21:15:14 | 3 s | `rehearsal-landscaping`, customer `5ebcd92f-3848-4f07-9efe-767958d422bc`, America/Denver, admin email Scott's |
| 3. Sales product instance (PROD + DEV) | 21:15:21 | 21:15:52 | ~30 s | Instance `3ca0e129-ee01-4963-afd1-3d12fb29a91c`. PROD `1fa37a45…` port 52206, `https://rehearsal-landscaping.nuxxion.com`, certificate 21:15:36. DEV `7ca6b40b…` port 52207, `https://dev-rehearsal-landscaping.nuxxion.com`, certificate 21:15:51. Both on `crm-sales@sha256:21441519ec9b` (same as Top Tier PROD), containers healthy, `/api/health` 200 over HTTPS from outside |

### Part A, steps 4–7 (2026-12-10)

| Step | Who | Result |
|---|---|---|
| 4. First sign-in, password change (PROD) | Scott, browser | Done. Time not recorded |
| 5. Letterhead, offers, lead screening, recipients | Scott, browser | Letterhead saved; 4 offers; service area ZIP `84` saved, **state `UT` not saved**; **"Who gets lead emails" empty** (so production falls back to the admin address, Scott's) |
| DEV password | — | Not changed. DEV **stopped** at 21:53:36 instead (non-destructive) so it does not sit on `admin`/`setup` |
| Test leads to rehearsal PROD only (keyed intake, loopback) | Claude | 21:53:41. Lead 1 Utah ZIP 84041 → **Real**, log `[lead-notify] lead 1 emailed to the admin`. Lead 2 Wyoming ZIP 82001 → **Suspicious** (`U1`), waits for the 07:00 America/Denver digest. Lead 3 "AI receptionist … new customers" → **Spam** (`S1`), no email |
| 7. Backup of running PROD | Claude | `ca345af2-7a90-4c23-8f44-5b78874fbca4`, 2 s. Off-host nightly copy 02:30 UTC last ran OK (`nuxxion-dr:20261210_023001`) |

Gaps found so far:
- **G1 Default login on a public address.** Right after provisioning, PROD and DEV accept `admin` / `setup` on public HTTPS until someone signs in and changes it. Whoever signs in first sets the password. Do step 4 immediately after step 3.
- **G2 Settings that look saved but are not.** Scott believed recipients and state were set; neither was saved. Check what makes Save easy to miss on Settings → Lead screening (or save on add). Scott clicked Test and got no test email: Test only sends to saved recipients, and none were saved. Check whether the page says so plainly.
- Confirmed by Scott: the Real lead email arrived (subject line not recorded), with service, address, ZIP, timeline and message on separate lines and a working link to the lead. Footer: "You get this email because you are the admin of this Nuxxion Sales account."
- **G3 Operator handoff of the intake key.** The website half needs the environment's `LEAD_INTAKE_KEY`; today it is revealed once on the Control Plane Release tab (tunnel needed). Fine for one operator, but it belongs on the checklist.

### Part B: website template (2026-12-10, local only; folder agreed with Scott: `WebHosting/SiteTemplate/`)

Built (not committed):
- `SiteTemplate/template/`: Top Tier's site made generic. Home (compact hero, trust bar, optional Meet the Owner, service tiles, optional testimonials, CTA, contact), Our Work (only when photos are listed), Request a Quote (Top Tier's T2 form). Shared head/header/footer partials. Stylesheet: Top Tier's red (69 hard-coded uses) is now one `accent_color`.
- `SiteTemplate/template/Site/`: generic ASP.NET 8 server, Top Tier's quote logic (Nuxxion keyed intake first, SMTP fallback, else "please call" with the site's own phone and email from `appsettings.json`). Fix over Top Tier: content root and web root are the app folder, so settings and pages load wherever it is started.
- `SiteTemplate/new_site.py` (stdlib Python): settings file → complete site folder, copies only the named photos, writes `HOSTING.md` with the Pi steps filled in (DNS, origin certificate, workflow, Compose, nginx, Nuxxion key, deploy). Refuses an existing folder. HTML escaping only in HTML/XML.
- `SiteTemplate/examples/rehearsal-landscaping.json`, `SiteTemplate/README.md`.

Proof (output in the scratch folder, not in WebHosting): generated with no leftover placeholders; `dotnet build -c Release` 0 warnings 0 errors; all 3 pages, CSS, JS, image, sitemap and robots 200 locally. **End to end:** the generated server, given the rehearsal PROD key in its environment only (never written to disk or printed), accepted a test quote and Nuxxion stored lead 4 (`Real`, service `Sod Installation`, ZIP `84040`, timeline, source `website`) and logged `lead 4 emailed to the admin`. With no settings, the form answers with the site's own phone and email. Not performed by design: any Pi, Cloudflare, nginx or DNS step.

More gaps:
- **G4 The hosting half is the slow part.** Six manual steps across Cloudflare, certificates, a workflow file, `docker-compose.yml`, `nginx.conf` and `deploy-site.sh`, all on the live Pi, plus access to the customer's domain. Not timed (not performed). Likely the bulk of the $1,000 setup hours.
- **G5 No .NET 8 runtime on the workstation.** Local preview needs `DOTNET_ROLL_FORWARD=Major` (documented in the README).
- **G6 Top Tier's own server** reads settings and pages relative to the start folder; fine in its container, the reason VS Code Live Preview was the only local preview. Fixed in the template only.
- **G7 Template limits:** dark style only, one brand color, customer must supply photos.

## Closed

2026-12-17: Scott confirmed the 2026-12-11 07:00 digest arrived (one Suspicious lead; the earlier "two" was a miscount). Rehearsal PROD stopped 14:09 UTC, volumes kept. Return: [[wip/archive/WO-2026-12-10-customer-2-rehearsal-return]].
