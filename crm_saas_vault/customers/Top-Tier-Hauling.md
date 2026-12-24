---
type: note
status: current
area: operations
updated: 2026-12-04
aliases:
  - Top Tier
  - Top Tier Hauling
tags:
  - saas
  - customers
  - sales
---

# Top Tier Hauling

First committed external paying customer. Human record only. The Control Plane registry is the live inventory. Index: [[customers/_index]].

This note does not authorize provisioning, website integration, or a production change.

---

## Customer identity

| Field | Value |
|---|---|
| Customer | Top Tier Hauling |
| Status | Onboarding. Website leads have reached PROD since 2026-10-29; Top Tier is not yet working them in Nuxxion |
| Product | Sales CRM |
| Customer type | External. First committed paying customer. |
| Price | **$175 / month**, agreed by Armando, covering website hosting and the Nuxxion integration (Scott, recorded 2026-12-04; agreement date not recorded) |
| Development terms | Agreed with Armando (recorded 2026-12-04): Top Tier is Nuxxion's pilot customer, so **Nuxxion development for him is not charged**. Work specific to his business outside Nuxxion is billed hourly (T&M; rate not yet set, Scott is thinking $50–75/hr) |
| Revenue | **Collected**: two months paid ($175 × 2) as of 2026-12-04 (Scott); which months, and the payment method, not recorded |
| Production status | Sales PROD and DEV provisioned on `nuxxion-vps-1` by Scott through the Control Plane (2026-10-16 UTC). Both public over HTTPS (see Public hostname). Host ports PROD `52202`, DEV `52203` (loopback; `pnpm vps tunnel` also reaches them) |
| DEV status | Live at `https://dev-top-tier-hauling.nuxxion.com` (2026-10-16) |
| Public hostname | PROD `https://top-tier-hauling.nuxxion.com` (2026-10-16 04:32 UTC, Let's Encrypt to 2027-01-14, via the GoDaddy wildcard). DEV `https://dev-top-tier-hauling.nuxxion.com` (2026-10-16 22:40 UTC, Let's Encrypt to 2027-01-14). DEV initial password changed by Scott on first sign-in; sign-in confirmed working |
| Releases (2026-10-16 22:40 UTC) | DEV and PROD both `df1a5d3c2214@e1fdd8cbf362` (GHCR image, Designer UI cleanup 1–4). Upgraded by Scott in the Control Plane: DEV 22:37, PROD 22:40 (from `cbee2918bda0@6010e5b97402`). PROD backup `3ad5015b` taken 22:48 on the new release |
| Releases (verified 2026-12-04) | PROD `6c9ca6d80065@f5e43fcd5f26`, schema `0008_sales_prospect_discovery_quality` (`/api/health`). DEV runs the same image. When this upgrade happened was not recorded |
| Website integration | **Live since 2026-10-17** (first lead in PROD 2026-10-29). `toptierhauling.com` quote form → keyed lead intake → Lead in PROD, admin emailed. Details, field mapping and gaps: [[customers/Top-Tier-Hauling-Website-Integration]] |

Hostnames and releases above are recorded facts. No credential or intake key belongs here.

Strategic Insights remains the internal Sales dogfood user. Martial Arts Customer #1 sell-readiness is a different track ([[Martial-Arts-Customer-1-Sell-Readiness]]).

---

## Commercial success condition

Top Tier Hauling is prepared to begin paying once their website contact/request form creates the required CRM record(s) and the resulting workflow is usable.

**Update 2026-12-04:** Top Tier is already paying ($175 / month, two months paid). Payment started before the intake workflow was usable or accepted. Nuxxion now owes deliverables for money already received. Conditions 3 and 4 below are met; 1 and 2 are not.

The original condition (2026-10-06): the commercial milestone is closed only when all four are true:

1. The agreed workflow is operational.
2. Top Tier accepts it.
3. An invoice or subscription begins.
4. Money is collected.

Price: **$175 / month** for website hosting plus the Nuxxion integration (agreed by Armando; recorded 2026-12-04 from Scott). Not recorded: billing start date, invoice method, SLA, support hours, data-retention promise, or what extra functionality the price includes.

**Customer health:** Onboarding

**Satisfaction:** Unknown

Satisfaction stays Unknown until Top Tier says they accept the workflow or otherwise states how they feel about it.

---

## OPEN CUSTOMER WORKFLOW DECISION

The CRM mapping was never recorded as a decision. **In practice (since 2026-10-17): website submission → Lead** through the keyed lead intake. Scott has not recorded whether that is the final choice.

| Option | Meaning |
|---|---|
| Website submission → Lead | Matches what Sales public intake does today |
| Website submission → Company + Contact + Opportunity | A different record set. Not what public intake creates |

Do not choose either option in implementation until Scott records the choice here.

Product evidence, not a customer decision: when `sales.public_intake` is enabled, `POST /api/public/intake` creates a Lead. It requires a first name, last name, and email. Company name is optional text on the Lead. Company, Contact, and Opportunity are created later by Convert Lead. Intake defaults **off**. The same idempotency key replays without a second Lead. A matching email or phone flags a possible duplicate and still creates a new Lead. Nothing in that path emails staff. The public form field named `website` is a honeypot.

---

## Customer goals

- Website inquiries reliably enter the CRM.
- Staff can see that a new inquiry arrived and can work it.
- An inquiry does not disappear after the form is submitted.
- Follow-up can reach an appropriate sales outcome.
- The system is stable enough for normal business use.
- SIC / Nuxxion can support, back up, restore, and update this environment safely.

---

## Acceptance criteria

Proof words: [[customers/_index#Proof labels]]. Every Top Tier gate below is **not accepted**. Platform evidence is what the repo or a prior lab already showed. It does not pass the Top Tier gate.

| # | Criterion | Platform evidence | Top Tier gate |
|---|---|---|---|
| 1 | Sales PROD is healthy (container and `/api/health`) | Lab-proven for provisioned Sales environments | Healthy on the VPS 2026-10-16, schema `0006` |
| 2 | Sales DEV is healthy | Lab-proven | Healthy on the VPS 2026-10-16, schema `0006` |
| 3 | PROD and DEV are isolated | Lab-proven (separate volumes and databases) | Not created |
| 4 | Customer administrator can sign in and change the initial password | Implemented. New environments start as `admin` with their own first password and must change it ([[SaaS-Decisions#2026-12-24 — Each new environment gets its own first password]]); environments made before 2026-12-24 started with the shared one | Not exercised |
| 5 | Public production hostname works over valid HTTPS | Not owner-accepted. See hosting evidence below | Not assigned |
| 6 | Production backup succeeds | Lab-proven (S6). Not accepted on the VPS for this customer | Not run |
| 7 | Backup artifact is verified | Lab-proven (S6 integrity check). Live-proven on Acme: nightly off-host job records the path only after `rclone check` (last OK `nuxxion-dr:20261015_023001`) | Not run |
| 8 | Restore / copy-down proven on DEV | Lab-proven (PROD → DEV). DEV → PROD is forbidden | Not run for Top Tier |
| 9 | Control Plane survives expected restart | Live-proven on Acme, 2026-10-08. Top Tier has no environment yet | Not accepted |
| 10 | Website form submission reaches the intended CRM endpoint | Keyed lead intake (`/api/public/lead-intake`) | **Live-proven** 2026-12-04: Pi log 13 sent / 0 failed; 12 leads in PROD |
| 11 | Correct CRM records are created | Lead + inquiry note, source Website / Organic | Leads created. Not accepted: mapping not recorded as decided |
| 12 | Submitted customer information is preserved | Name, email, phone as fields; address, service, timeline, description only as note text; photos not sent | Not accepted |
| 13 | Duplicate and retry behavior is understood | Documented: TTH sends no Idempotency-Key and the keyed path has no duplicate flag, so a resubmit creates a second Lead | Understood, not accepted |
| 14 | Failure behavior is understood and observable | Documented in [[customers/Top-Tier-Hauling-Website-Integration]]. Email fallback on the Pi is not configured | Not accepted |
| 15 | Top Tier staff can find the new inquiry | Leads list plus new-lead email (Resend) to the admin; 12 of 12 accepted by the provider | Not accepted: not confirmed that Top Tier reads them |
| 16 | Staff can perform the intended follow-up | Lead stages, activities, Convert Lead, proposals exist | Not exercised: 0 activities on 12 leads (2026-12-04) |
| 17 | A complete test inquiry moves through the business process | — | Not run. One real lead converted 2026-10-29; its opportunity is still in `decision` |
| 18 | No customer-facing blocker remains at handoff | — | Not assessed |
| 19 | Customer acceptance is explicitly recorded | — | Not recorded |

---

## Hosting evidence (not Top Tier)

Obtaining a VPS is not an open blocker.

| Fact | Evidence | What it does not prove |
|---|---|---|
| A Nuxxion DigitalOcean VPS exists | Operator statement, 2026-10-06. [[Hosting-Node-Bootstrap-Runbook]] records the node layout | S7 Successful |
| Control Plane on that VPS has been used through an SSH tunnel | Operator statement, 2026-10-06. Tunnel procedure is in the bootstrap runbook | Operator login (S7 still requires that before the Control Plane leaves loopback) |
| Environment provisioning has been exercised there | Operator statement, 2026-10-06. Which accounts were created is not copied into this note | A Top Tier environment |
| Acme PROD hostname `acme.nuxxion.com`, A record `157.245.136.47`, Let’s Encrypt through 2026-12-24 | [[Hosting-Node-Bootstrap-Runbook#Live hostname]]. Live HTTPS check 2026-10-15 UTC: 200, certificate valid, expiry 2026-12-24 | S8 Successful, or a Top Tier hostname |
| Off-host copy is rclone remote `nuxxion-dr:` | Nightly job `2026-10-08T02:30:11Z OK nuxxion-dr:20261008_023001`. An earlier Acme DEV zip was retrieved and restored | A Top Tier backup |
| Reboot recovery | 2026-10-08 SSH reboot, boot `7b41db47`. Acme came back on image A | The DigitalOcean droplet console, which has not been opened |

Acme on this host has live-proven backup, restore, off-host recovery, upgrade, rollback, and reboot. Top Tier now has its environments, hostnames, and certificates (2026-10-16). What it still needs: the website-intake decision. Laptop S6 does not count as live evidence.

S7 is **Not started**; S8 is **In progress** (Successful once Top Tier staff sign in and use the app). Live acceptance on 2026-10-07 UTC: [[Nuxxion-Production-Acceptance]]. Gate: **READY FOR TOP TIER** as a hosting decision on 2026-10-08. Top Tier Sales PROD and DEV were provisioned on 2026-10-16 UTC; PROD went public at `top-tier-hauling.nuxxion.com` and DEV at `dev-top-tier-hauling.nuxxion.com` the same day. Scott changed both initial passwords on first sign-in. Website intake is still open.

---

## Implementation journal

| Date | Event | Environment | Reason | Validation | Result | Customer impact | Feedback | Follow-up | Related |
|---|---|---|---|---|---|---|---|---|---|
| 2026-10-06 | Commercial commitment recorded. Top Tier will pay when website intake creates the required CRM records and the workflow is usable. Revenue not collected. | None | Priority shift to the first external payer | Vault reconciled with repo. No live host check | Documented. No environment created | None yet | None | Open decisions below. Do not implement until authorized | [[SaaS-Decisions#2026-10-06 — Top Tier Hauling is the first committed external customer]] |
| 2026-10-07 03:21 UTC | Production acceptance on the existing VPS. Top Tier was not provisioned. | Acme PROD and DEV on `nuxxion-vps-1` | Prove recovery before any Top Tier data | Live checks in [[Nuxxion-Production-Acceptance]] | Gate **NOT READY FOR TOP TIER**. On-host backup and restore passed. Off-host upload is failing. Upgrade, image rollback, and reboot were not proven | None. Acme test files were removed | None | Reconnect off-host backup, then prove upgrade/rollback and an attended reboot | [[Nuxxion-Production-Acceptance]] |
| 2026-10-07 03:39 UTC | Off-host diagnosis only. No restore test. | `nuxxion-dr` on the VPS | `invalid_grant` blocks disaster recovery | rclone config metadata and `rclone about` | Refresh token is present and Google rejects it. Access-token expiry in the config is `2026-10-03T03:30:02Z`. Owner must reconnect | None | None | Scott runs `rclone config reconnect nuxxion-dr:` on the VPS | [[Nuxxion-Production-Acceptance]] |
| 2026-10-07 03:53 UTC | Off-host proof after reconnect. Top Tier not provisioned. | Acme DEV restore. Acme PROD nightly upload only | Close the off-host P0 | DEV backup `72f0069c-…` retrieved from Drive and restored. Nightly job OK `nuxxion-dr:20261007_035256` | Off-host P0 closed. Platform gate still not ready: upgrade, image rollback, and reboot remain | None. DEV test rows and files removed. PROD not restored | None | Separate authorization for upgrade/rollback, then an attended reboot | [[Nuxxion-Production-Acceptance]] |
| 2026-10-07 04:35 UTC | Upgrade and rollback proof. Top Tier not provisioned. | Acme DEV first, then Acme PROD, then rollback to the previous image | Close the upgrade P0 | PROD returned to `sha256:64897047fdf3…` and backup `891a5131-…` | Upgrade P0 closed. Gate still not ready: attended reboot remains | PROD test upload removed. DEV test row removed. Both left on image A | None | Owner-attended reboot | [[Nuxxion-Production-Acceptance]] |
| 2026-10-08 03:48 UTC | SSH-managed VPS reboot. Top Tier not provisioned. | Acme PROD and DEV on `nuxxion-vps-1` | Close the last production-acceptance P0 | New boot `7b41db47`. SSH returned. Health, digest A, and the PROD lead/upload survived | Hosting gate **READY FOR TOP TIER**. Intake and provisioning authorization remain open | None | None | A later authorization before any Top Tier environment is created | [[Nuxxion-Production-Acceptance]] |
| 2026-10-17 | Lead intake key generated; Pi `TTH_Prod/.env` given `Nuxxion__BaseUrl` and the PROD key; `toptier_hauling` recreated 00:37 EDT; WebHosting `f56191d` makes Nuxxion the primary destination | Top Tier site (Pi) → PROD | Website intake | Pi log: first send 04:38 UTC (not found in PROD or DEV now) | Integration live | None recorded | None | — | [[customers/Top-Tier-Hauling-Website-Integration]] |
| 2026-10-29 | First website lead in PROD; converted to an opportunity 28 min later | PROD | Website inquiry (real or test unknown) | PROD lead #1 | Opportunity still in `decision` on 2026-12-04 | Unknown | None | Ask whether it was a real job | — |
| 2026-12-04 | Read-only status check: 13 sent / 0 failed on the Pi, 12 leads in PROD, 11 still `new`, 0 activities, at least 3 out of area, email fallback not configured | Pi + PROD (read-only) | Document the integration and find where we are | [[customers/Top-Tier-Hauling-Website-Integration#Where it stands (verified 2026-12-04 UTC, read-only)]] | Pipe works; leads are not worked | Leads waiting without follow-up | None | Discuss lead handling with Top Tier before adding traffic | [[customers/Top-Tier-Hauling-Website-Integration]] |
| 2026-12-04 | Lead triage with Scott. #1 Scott's test; #2 Armando's own test (2026-11-03); #9 the only real customer inquiry (Syracuse, landscaping/roadbase, 2026-12-01); the other 9 are spam. Scott texted Armando about #9. Armando signed in to Nuxxion for the first time and recognized his test. The earlier new-lead email most likely went to his spam folder | PROD (read-only) | Find real leads | Lead-by-lead review of service, area and description | 1 real lead in about five weeks | Armando now knows about the real lead | Armando asked for spam filtering, a better-structured integration and a shorter home page | T1–T3 | [[#Committed to Top Tier (2026-12-04)]] |

---

## Customer feedback

Record requests, friction, praise, confusion, bugs, feature requests, and training gaps here. Note the response and whether Top Tier considers it resolved.

| Date | Kind | What they said | Response | Resolved by their standard |
|---|---|---|---|---|
| — | 2026-12-04 | Request | Via Scott: wants spam filtered out, the website details laid out properly in Nuxxion instead of dumped into one note, and a shorter at-a-glance home page | Scott committed to T1–T3 ([[#Committed to Top Tier (2026-12-04)]]) | No |

**Customer health:** Onboarding

**Satisfaction:** Unknown

---

## Discovery log

Categories: [[customers/_index#How to classify a discovery]].

For each row, say whether Top Tier needed it, and whether a later customer will probably need the same thing unchanged.

| Date | Category | Discovery | Top Tier only, or reusable? | Disposition |
|---|---|---|---|---|
| — | — | — | — | — |

---

## Committed to Top Tier (2026-12-04)

Scott told Armando on 2026-12-04 that he will do these three things. Recording them here is not permission to start: each needs Scott to name the scope in chat or a work order ([[Work-Order-Protocol]]). Integration detail: [[customers/Top-Tier-Hauling-Website-Integration]].

| # | Task | Why | Where the work lands | Status |
|---|---|---|---|---|
| T1 | **Sort website quote requests into three tiers (nothing dropped)** | 9 of 12 PROD leads were spam (sales pitches to Top Tier, out-of-state scams). The form has no spam protection | Top Tier site (`WebHosting/TopTierHauling`) and Sales lead intake / notification | **T1a live on PROD 2026-12-04** (`934fe9d19b89@40712da29264`): Real leads emailed right away, Suspicious in a 07:00 digest, Spam kept and hidden; recipient list and test buttons on Settings → Lead screening; the 9 old spam leads moved to Spam. Waiting for Armando's acceptance. T1b (website honeypot) waits for the WebHosting clean-up. Work order: `wip/WO-2026-12-04-top-tier-lead-screening.md`. Not charged (Nuxxion) |
| T2 | **Structure the site → Nuxxion integration** | Address, city, ZIP, service, timeline and description arrive as one block of text in a "Website inquiry" note. Staff need them as readable, separate details on the lead | Site `QuoteController` payload and Sales keyed lead intake (`publicLeadIntakeSchema`, `submitKeyedLead`) | **Live on PROD 2026-12-04 (Scott asked in chat: 'Do 1': shorter form, 'Brief description of service needed' plus optional fields; 'Yes to both': ship now, without waiting for Armando's reply).** Site form: required name, phone, ZIP, brief description; optional email, service type, address, timeline under 'Add more details'; city and photos removed (WebHosting `3f842d7`, deployed via `scripts/deploy-site.sh` as `tth-site:3f842d7c65dd`). Nuxxion: intake accepts optional `service`, `address`, `zip`, `timeline`, stored on the lead (migration `0011_sales_lead_job_details`); screening uses the sent ZIP; Job details box on the lead page; the email and digest list the details (`45805678a`; PROD `45805678aff8@21441519ec9b`, backup `ec5e66e5-d547-482e-a8c9-9a3c2f037aff`). Verified end to end on DEV from the CI image on koi-pi-2 (TEST leads 6 Real / 7 Suspicious for ZIP 94110); no test lead sent to PROD. The site no longer logs submissions' personal details. Waiting for Armando's reaction to the new form. Not charged (Nuxxion) |
| T3 | **Shorten and update the website home page so it reads at a glance** | Armando wants the main page shorter and easier to scan | `WebHosting/TopTierHauling/index.html` (and `assets/css/styles.css`) | **Live 2026-12-09 ~04:40 UTC** (WebHosting `9a875ce` + `e3698e5`, image `tth-site:e3698e559484`, deployed with `deploy-site.sh toptier`). Home: shorter hero, trust bar, Meet the Owner video and bio, compact service tiles, testimonials, call to action, contact. Photos moved to `our-work.html` (menu tab on every page, in the sitemap). Why Choose Us, How It Works, FAQ and the Service Area section left the home page. Stylesheet link versioned (`?v=20261208`) because Cloudflare caches `styles.css` for 4 h. Layout chosen by Scott; waiting for Armando's reaction. **Not charged: goodwill** (website work, normally hourly; Scott 2026-12-04) |

**T1 design (decided by Scott 2026-12-04):** every submission is kept in Nuxxion. Nothing is dropped, on the site or in Nuxxion.

| Tier | Meaning | Email to Armando |
|---|---|---|
| Spam | Obvious spam, or an offer of something Top Tier is not looking for (vendor pitches, AI receptionists, lead-gen services) | None. Kept in Nuxxion, out of the normal lead list |
| Suspicious | Might be real, might not (for example out of area, vague, odd contact details) | One **daily digest** email listing that day's suspicious submissions, so he can review them if he wants |
| Real lead | Looks like a genuine customer job | Immediate email, as today |

**Classification (decided 2026-12-04): rules only for now.** Candidate rules: Top Tier service-area ZIP codes, phrases that mark an offer or pitch, blocked sender domains, repeat senders, bot traps (hidden field, too-fast submit). Each lead shows which rule placed it in its tier.

**Roadmap, not committed:** rules plus an AI classifier (a small Claude model judges what the rules leave unclear and gives a one-line reason). Under $1 a month at current volume; needs an API key on the VPS and sends lead text to Anthropic.

**Staff control (decided 2026-12-04):** Armando can move a submission between tiers himself, and can hide spam submissions. Hidden means out of sight, not deleted.

**Where it runs (proposed by Claude, Scott did not object):** tiers, rules and the daily digest live in Nuxxion Sales, so the next customer gets them without site work. The site adds only bot-trap signals (hidden field, time to fill) and passes them along.

---

## Proposed execution sequence

Not started. Each phase needs its own authorization. `authorization.active_work_order` stays null until then.

**Already lab-proven or owner-proven:** S0–S6 fleet lifecycle, Martial Arts and Sales provision, health = container plus `/api/health`, named-volume isolation, VACUUM INTO backup, selectable restore, PROD → DEV copy-down, DEV-first upgrade, rollback by restore plus the previous image, `releaseId` on health, Control Plane registry backup API, QA tickets. The QA runner is Martial Arts only and refuses PROD.

**Exercised on the VPS, not accepted as S7/S8:** the node exists; SSH tunnel to the Control Plane; environment provisioning. See the hosting table.

**Live-proven on Acme on the VPS (2026-10-07/08, [[Nuxxion-Production-Acceptance]]):** generated nginx edge with Let’s Encrypt, off-host rclone backup and retrieved restore, digest upgrade and rollback, SSH-managed reboot. Not yet run for Top Tier, and not S7/S8.

**Not built for Top Tier:** hostname, website-to-CRM integration, staff notification, customer acceptance.

1. **P0 — Production platform confidence. Done as a hosting gate 2026-10-08 (READY FOR TOP TIER, [[Nuxxion-Production-Acceptance]]).** On the existing VPS, validate persistence, registry backup, restart, reboot recovery, customer isolation, edge, DNS/TLS, release identity, backup, verified restore, PROD → DEV copy-down, DEV-first upgrade, rollback, disk and backup visibility, and ticket visibility. Do not call a laptop rehearsal live-proven.
2. **P0 — Provision** Top Tier Sales PROD and DEV through the Control Plane. **Done 2026-10-16 UTC** (rebuilt from `cbee291`). PROD initial password changed by Scott on first public login, 2026-10-16; sign-in at `https://top-tier-hauling.nuxxion.com` confirmed working. DEV went public at `https://dev-top-tier-hauling.nuxxion.com` the same day; its initial password was changed by Scott on first sign-in and sign-in works. Leave the prospect desk off.
3. **P0 — Intake design before code.** Write the payload, endpoint, validation, abuse protection, record mapping, duplicate behavior, failure behavior, and observability. Then implement only what that note authorizes.
4. **P0 — End to end.** Top Tier website → form submission → Nuxxion Sales PROD → the intended record(s) → staff can find the inquiry → follow-up → a normal sales outcome.
5. **P0 — Customer acceptance.** Top Tier uses the workflow. Record what they say. Tests passing do not finish onboarding.
6. **After the first payment.** Retrospective: founder hours for acquisition and onboarding; what was built only for Top Tier; what can be reused unchanged for the next customer. Do not chase another customer until Top Tier is live, satisfied, and still paying.

Out of scope until one of those phases needs it: Beauty, a Sales redesign, a generic CRM, a Control Plane rewrite, Kubernetes or multi-region hosting, and marketing or prospecting automation.

---

## Open decisions

- Website submission → Lead, or Company + Contact + Opportunity.
- How staff learn that an inquiry arrived. **Decided 2026-12-04 (Scott): email for now, no SMS.** Since 2026-10-17 the admin's address (a Yahoo mailbox; `LEAD_NOTIFY_TO` unset) gets a Resend email per lead from `notifications@nuxxion.com`. At least one landed in spam. DNS checked 2026-12-04: Resend DKIM on `nuxxion.com` and a `send.nuxxion.com` return path, both aligned with DMARC `p=quarantine`; authentication looks right, so the likely causes are a new sending domain and spam-like lead bodies being forwarded.
- **Ask Armando:** which inbox should lead alerts go to? Options: his Yahoo mailbox (the admin login, current) or `info@toptierhauling.com` (the site's email-fallback address). **Until he answers, keep Yahoo.** Also ask him to mark a Nuxxion alert "Not spam" and add `notifications@nuxxion.com` to his contacts.
- Hostname and DNS for Top Tier: assigned 2026-10-16 (`top-tier-hauling.nuxxion.com`, `dev-top-tier-hauling.nuxxion.com`).
- Legal and privacy groundwork before live customer data (DEF-06). Owner and legal. Not invented here.
- Whether in-flight Martial Arts acquisition-funnel work continues. The freeze is on new unrelated features. This note does not discard that work.

---

## Retrospective (fill after first payment)

- Founder hours for acquisition and onboarding:
- Built only for Top Tier:
- Reusable unchanged for the next customer:

---

## Production safety

Platform rules: [[Control-Plane]], [[Current-State#Hard stops]], and `docs/10 - safety.md`.

- Never `docker compose down -v`.
- Never prune customer volumes.
- Never casually edit production SQLite.
- Never restore DEV → PROD.
- Never cross customer or product boundaries.
- Never expose the Control Plane publicly.
- Never put credentials or secrets in this note.
- Never upgrade without a backup of that environment.
- Never start an older image against a database that has already migrated forward, unless the matching pre-upgrade backup is restored first.

Once Top Tier is live, that environment’s SQLite is a customer database.
