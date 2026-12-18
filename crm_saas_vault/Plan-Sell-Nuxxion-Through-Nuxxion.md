---
type: plan
status: proposed
area: commercial
updated: 2026-12-17
tags:
  - saas
  - sales
  - dogfooding
  - prospects
---

# Plan: sell Nuxxion through Nuxxion

Scott, 2026-12-11: retarget the prospect tool from martial arts gyms to local service businesses (the customers for the Sales + website package), run it inside **Strategic Insights' own Nuxxion Sales environment**, and sell the SaaS through the SaaS.

This is a **plan for discussion, not authorization.** Code changes need a work order ([[Work-Order-Protocol]]). It serves milestone **S9** ([[SaaS-Milestones#S9 — Dogfood / Pilot Readiness]]) and the sales direction in [[Customer-1-Commercial]] / [[SaaS-Decisions]] (2026-12-08 working price).

---

## What already exists (checked 2026-12-11)

| Piece | State |
|---|---|
| **Strategic Insights Sales PROD** | Live at `https://strategic-insights.nuxxion.com` (VPS port 52204). Healthy, release `8e39e94a0acc@10aa1d0793bd`, schema `0009_sales_reader_role`. |
| **Strategic Insights Sales DEV** | Live at `https://dev-strategic-insights.nuxxion.com` (52205), same release. |
| **The prospect tool** | It is not a separate app. It is the **prospect desk inside Nuxxion Sales** (`/prospects`, `/settings/prospects`; `sales_template/server/services/prospect-*.ts`, about 1,500 lines). It is already in Strategic Insights' environment, so "integrating it" is mostly retargeting it, not moving it. |
| What the desk does | Discover businesses from OpenStreetMap, one state at a time → keep only rows with name, city, state, own website and a public email from that site → **Awaiting your OK** → owner approves → 3-touch email sequence from the environment's own mailbox (SMTP + IMAP), Denver weekday window, cap 5/day → a reply, bounce or unsubscribe stops it; real replies land in **Needs you** → **Promote** makes Company + contact + Working opportunity. |
| Old data | Strategic Insights PROD holds the 18 Texas martial arts prospects from October (Awaiting your OK). |
| Offers | Seeded offers are still Martial Arts CRM $250/month + Setup $500. |

## What is martial-arts-specific today

1. **Discovery query:** the OpenStreetMap search only looks for martial arts tags and names (`prospect-discovery.ts`), and a filter drops anything that doesn't look like a gym.
2. **Words:** "academy" throughout the desk pages, the errors and the email placeholder `{{academy}}`. Promoted opportunities are named "… — Martial Arts CRM" (`prospects.ts`). The name matcher ignores words like "dojo" and "academy" but not "landscaping" or "cleaning" (`prospect-enrichment.ts`).
3. **Geography is inverted:** Utah and its bordering states are kept *out* of Ready and Sending, because the gym CRM was sold remotely. The website package is local (Utah first), so local has to become the target, not the exclusion.
4. **Offers and email copy** are about the gym CRM.

## Biggest risk: where prospects come from

A quick OpenStreetMap count (2026-12-11) found only **107** tagged service businesses in all of Utah (carpenters, HVAC, plumbers, cleaners, roofers, electricians, gardeners, painters), **57** with a website and **17** with an email tag. At 5 a day that runs out in a few weeks, and the email rule will reject many. Home-based trades (hauling, cleaning, lawn care) are often not mapped at all.

Options, to decide before any code:

- **A. OpenStreetMap only (free, already built).** Fine for testing the retargeted desk, too thin to depend on.
- **B. Add businesses by hand or from a pasted list.** Google Maps searches, chamber of commerce lists, BBB, Facebook groups. Keeps the desk's approve → send flow. Needs a simple add/import screen.
- **C. A paid or Google Places source.** Today's map lists Google Places and paid lead data as *out of scope* ([[Current-State]], "not shipped" list). Choosing this means a new decision.
- **D. Referrals and local networking first.** Top Tier as the reference, the email desk as follow-up. No discovery code needed.

Recommendation: **B plus A** for now (import, plus OpenStreetMap as one source among several). Revisit C only if B turns out to be the bottleneck.

## Steps to get there

| # | Step | Code? | Notes |
|---|---|---|---|
| 1 | **Make Strategic Insights PROD the real company CRM.** Sign in, set the offers to the website + Sales package ($200/month; $1,000 setup, waived for the first 3 who sign for 12 months), skip the 18 Texas gyms (Skip, not delete). | No | Settings only. Upgrade to the current release first, after a backup. |
| 2 | **Outreach mailbox.** Connect a Strategic Insights mailbox (SMTP + IMAP) with SPF, DKIM and DMARC set on its domain. Think about a separate sending domain so cold email can't hurt the main one. | No (DNS + settings) | Customer-facing DNS needs Scott's go-ahead. |
| 3 | **Retarget the desk** (work order): a "target trades" setting in place of the hard-coded gym search; neutral words ("business", `{{business}}`, keeping `{{academy}}` as an alias); opportunity name from the offer; geography as **target** areas (Utah, a city list or a radius) instead of excluded states. | Yes | Keeps the approve-first rule, the cap, the send window and stop-on-reply. |
| 4 | **Prospect source** (decision above): an import/add screen, with OpenStreetMap as one source. | Yes | Same dedupe rules (domain, then name + city + state). |
| 5 | **Email copy.** Three touches written for local service owners: missed leads, spam sorting, a better site. Top Tier as a reference *if Scott approves naming them*. | No | Copy lives in `/settings/prospects`. |
| 6 | **Inbound.** The Nuxxion marketing site (`marketing_site/`) form → Strategic Insights' lead intake, with a tracking link per campaign. That is the S9 test: tracking link → form → Lead → follow-up. | Small | Same keyed intake as Top Tier. |
| 7 | **Run it.** Approve about 5 a day, work Needs you, promote replies to opportunities, and on Won provision the customer with the new-customer runbook (from the customer #2 rehearsal). | No | |

Steps 1, 2 and 5 can start without code. Steps 3 and 4 are one work order.

## Development list (collect here; one work order when we reach the code steps)

| # | Item | Found | Notes |
|---|---|---|---|
| D1 | **Renaming a starter offer makes a copy.** `ensureSeededOffers` (`sales_template/server/services/commercial.ts`) runs on every offer list load and re-inserts "Martial Arts CRM" / "Provisioning / Setup" when no offer has that exact name, so a rename brings the old one back. Fix: seed only when the account has no offers at all; add a test. | 2026-12-12, Scott in Strategic Insights PROD | Workaround: untick Active on the re-created copies. Top Tier also carries the two gym offers (harmless until renamed). Ships with the next release; Strategic Insights upgrade after a backup. |
| D2 | **Retarget the prospect desk; its defaults are all martial arts** (Scott, 2026-12-17). In `shared/utils/prospect-desk.ts` and around it: (a) the three default emails are about "martial arts academies" and "intro follow-up"; (b) `EXCLUDED_OUTREACH_STATES` (UT, ID, WY, CO, NM, AZ, NV) is enforced even when saving settings, so **Utah cannot be chosen at all**; it becomes a list of target areas the owner sets, Utah allowed; (c) the OpenStreetMap search (`prospect-discovery.ts`) and the gym-only filter become target trades/categories as a setting; (d) wording: "academy" in the pages, errors, run label (`openstreetmap martial arts`) and the `{{academy}}` placeholder → "business" / `{{business}}` (keep `{{academy}}` working as an alias); the name matcher's skip-words (`prospect-enrichment.ts`); (e) promoted opportunities are named "… — Martial Arts CRM" (`prospects.ts`): name them from the offer; (f) settings page copy ("Utah and the states around it stay out…"). | 2026-12-11 plan; defaults flagged 2026-12-17 | Step 3 above. Existing environments keep their saved settings; only the defaults and the rules change. |
| D3 | Prospect import/add screen, OpenStreetMap kept as one source. | 2026-12-11 plan | Step 4 above. |
| D5 | **Microsoft 365 mailbox for the desk.** The desk only does password login (SMTP `AUTH LOGIN`, IMAP `LOGIN`), which Microsoft 365 blocks. Add Microsoft sign-in (OAuth / XOAUTH2) so the desk can send from and read a `@nuxxion.com` mailbox. GoDaddy-managed Microsoft 365 may make the app registration harder. | 2026-12-12 | Only if Scott wants outreach from `@nuxxion.com` rather than a free Gmail. |
| D6 | ~~**The VPS cannot send mail by SMTP.**~~ **Resolved 2026-12-17: DigitalOcean lifted the block (ticket #13104089).** Was: DigitalOcean blocks outbound 25, 465 and 587 (checked 2026-12-16 from the VPS: all time out; 993 is open). The desk's IMAP login to Gmail works; its SMTP send cannot connect. First try: ask DigitalOcean support to lift the block for authenticated low-volume submission to `smtp.gmail.com:465`. If refused: send over HTTPS instead (Gmail API with OAuth, which also covers D5). | 2026-12-16, mailbox test | Blocks all prospect outreach from any VPS environment, Top Tier's included. Resend is not an option: outreach must not use the transactional sender (2026-10-17 decision). |
| D7 | ~~**Done 2026-12-18** (`b59e7454c`): sealed with AES-256-GCM, key from the environment's session secret.~~ Was: Mailbox password is stored in plain text in the environment's `app_settings` (`sales.prospect_desk`), so it is in every backup, including the off-site copy. Consider encrypting it with a per-environment key. | 2026-12-16 | Gmail app password: revocable at myaccount.google.com/apppasswords. |
| D4 | Starter offers are gym-specific for every Sales account. Consider no seeded offers, or neutral ones. | 2026-12-12 | Fold into D1. |

**Done 2026-12-17: D1, D2, D3, D4** shipped in `a9c6411b3` and live on Strategic Insights DEV and PROD ([[wip/archive/WO-2026-12-17-sales-desk-local-services-return]]). Was: recommended next work order ("Sales desk for local services"): D1 + D4, D2, D3, in that order. All are Sales code with tests, one release, then upgrade Strategic Insights DEV, then PROD (backups first). Top Tier is not upgraded by it unless Scott approves. Later, only if needed: D5 (`@nuxxion.com` mailbox), D7 (encrypt the saved mailbox password).

## Answers so far

- **2026-12-12, who to target:** "Anything the Sales Environment can work for." Sales fits any business that sells one-time jobs, subscriptions or both (offers and opportunity lines carry one-time and monthly amounts). So the desk's targets must be a **setting, not code**: a list of trades/categories and areas the owner can change. Start with home and local services (closest to the Top Tier proof) and widen from there.
- **2026-12-12, prospect source:** Scott is not attached to OpenStreetMap; the recommendation (B + A: import/add screen plus OpenStreetMap as one source) stands until something better is shown.
- **2026-12-12, brand:** prospects hear from **Nuxxion**, not Strategic Insights (Strategic Insights is the company behind it). Outreach goes from a **separate Nuxxion-style domain** (recommended, so cold-email complaints never touch `nuxxion.com`, which sends customers' lead emails). Candidates with no DNS on 2026-12-12 (likely unregistered; confirm at the registrar): `getnuxxion.com`, `trynuxxion.com`, `usenuxxion.com`, `nuxxionhq.com`.
- **2026-12-12, no new domain:** Scott does not want to buy another email domain. `nuxxion.com` mail is Microsoft 365 through GoDaddy (MX `nuxxion-com.mail.protection.outlook.com`, SPF `include:secureserver.net`, DMARC `p=quarantine`). The prospect desk logs in with a plain username and password (SMTP `AUTH LOGIN`, IMAP `LOGIN`), which Microsoft 365 no longer accepts, so a `@nuxxion.com` mailbox needs Microsoft sign-in (OAuth) in the desk: **D5**. Without code: a free Gmail account with an app password works with the desk as it is.
- **2026-12-16, mailbox:** Scott created the outreach Gmail account `nuxxion.sales@gmail.com` and saved its app password in Strategic Insights PROD's prospect settings (SMTP `smtp.gmail.com:465` implicit TLS, IMAP `imap.gmail.com:993`). Test from inside the PROD container (no mail sent, password never printed): **IMAP login OK; SMTP cannot connect** (D6). The desk is switched on there; the only prospects are the 18 Texas gyms in `review` (none approved), so nothing can send.
- **2026-12-16, DigitalOcean:** Scott opened support ticket **#13104089** asking to enable outbound SMTP (465/587) for the droplet; reply promised within 24 hours. **Approved 2026-12-17** (SMTP restrictions removed). Rerun from the PROD container the same day: ports 465 and 587 open, **SMTP login OK, IMAP login OK** (no mail sent). D6 is resolved without code.
- **Strategic Insights environment:** it already exists (PROD and DEV, above). Use it; do not provision a second one.

## Draft outreach emails (2026-12-16, for Scott's review)

The desk accepts only `{{academy}}` (business name), `{{city}}`, `{{address}}` and `{{unsubscribe}}` today. No price and no customer name in cold email: Top Tier is mentioned only as "a hauling company here in Utah" until Scott confirms they can be named.

**Touch 1. Subject:** Quote requests at {{academy}}

> Hi,
>
> Quick question for whoever handles new customers at {{academy}}: when someone fills out your website's quote form, how fast does it get to you, and how much of it is spam?
>
> I build websites and a simple lead system for local service businesses. Real quote requests land on your phone within a minute, sorted from spam and sales pitches, and nothing falls through the cracks. A hauling company here in Utah went from wading through junk to seeing only the real leads.
>
> Worth a 15-minute call to see if it fits {{academy}}?
>
> Scott
> Nuxxion · nuxxion.com
>
> {{unsubscribe}}

**Touch 2. Subject:** Re: Quote requests at {{academy}}

> Hi,
>
> Following up on my note last week. If your website isn't bringing in jobs the way it should, I can take a look at it for free and tell you what I'd change, whether or not you work with me.
>
> Just reply "sure" and I'll send it over.
>
> Scott
> Nuxxion · nuxxion.com
>
> {{unsubscribe}}

**Touch 3. Subject:** Closing the loop

> Hi,
>
> I won't keep filling your inbox. If better leads from your website ever becomes a priority for {{academy}}, reply to this email and I'll pick it up from there.
>
> Thanks, and good luck this season.
>
> Scott
> Nuxxion · nuxxion.com
>
> {{unsubscribe}}

The desk's "Postal address" field is required for cold email (CAN-SPAM): use a business mailing address or PO box, not a home address if avoidable.

**2026-12-17, applied to Strategic Insights PROD** (after backup `ed079d03-8255-49e5-8a81-ff9cee8ae4e6`): these three drafts installed with `{{business}}` and `{{address}}` above `{{unsubscribe}}`; all 50 states; the ten default business types; "What you are selling" = "Website + Sales CRM"; offers #3 and #4 set inactive; the 18 Texas gyms skipped. Still needed from Scott: postal address, wording review, the first Utah businesses.

**2026-12-17, map search made faster and visible** (`274a362099e6`; Strategic Insights DEV and PROD upgraded to `274a362099e6@3ce2e05047bb` after backups `bc24fdc0-70fd-40c8-884b-dcedafd1ec68` and `6bb9b33e-e4c0-4d5d-a316-42d7d0b3bd90`): the first two Utah searches timed out at 180s (27 separate Overpass statements). Now one statement per tag key (3 for the default trades), a 90s query, two backup public servers, and a progress box with step, counts and elapsed time. That evening every public Overpass server was refusing even a one-node query (429 and timeouts), so the new search could not be timed live. Import stays the dependable source.

**Same evening, second fix** (`0133bc731`, DEV and PROD on `0133bc731d5d@a2dd7b746eac` after backups `24ccbf20-c83f-40cd-a0d4-ef4007b4f754` and `f1996a64-38a4-4beb-8340-5079b446f851`): Scott's search on the new release ended "done, 0 found". Overpass answers 200 JSON with no elements and an error remark when a query runs out of time on its side; that now counts as a failed server, not "nothing found".

**How much OpenStreetMap has (measured 2026-12-17 from the Geofabrik Utah extract, 173 MB, no public server):** 250 Utah businesses match the ten default trades; **98** list a website or email (30 an email). That is the ceiling for the map search in Utah even when Overpass is healthy. The 98 were written as an import-ready CSV for Scott (name, city, state, website, email, phone, category).

**Prospect source options** (for Scott; nothing decided):

1. Paste the OpenStreetMap CSV into Add or import (free, now). The import checks each website for an email.
2. Google Maps by hand into a sheet, then import (free, slow, best fit).
3. Build the Geofabrik extract into the desk (weekly download, filter on our side, no public server). About a day of work; Utah yields only about 100.
4. Google Places API: far more businesses, paid past a free allowance, terms limit storing results. Ruled out in the 2026-12-17 decision; reopen only if lists become the bottleneck after replies come in.

## Open questions for Scott

1. ~~Who first?~~ Answered above.
2. ~~Prospect source~~ Answered above.
3. **Sending address/domain** for cold email.
4. **Can Top Tier be named** as a reference? (Still open from the one-page offer.)

## Related

- [[Current-State]] (prospect pool and desk sections)
- [[SaaS-Decisions#2026-10-02 — Sales prospect outreach desk]]
- [[SaaS-Decisions#2026-09-27 — Sales prospect pool for Martial Arts discovery]]
- [[Nuxxion-First-Outreach-Playbook]]
- [[Sales-SIC-Dogfooding-Readiness-Assessment]] (historical)
- Active work order still open: [[wip/WO-2026-12-10-customer-2-rehearsal]] (closes after today's 07:00 digest check)
