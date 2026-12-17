---
type: work-return
status: done
id: WO-2026-12-17-sales-desk-local-services
milestone: S9
base_sha: "571debd6f"
result_sha: "a9c6411b3"
implementation_result: shipped
tests: "sales_template pnpm test 248/248 (28 files), lint and typecheck clean, build passes; CI run 50075884654 green (all jobs, image crm-sales); production-build smoke test on a throwaway database"
decisions_discovered:
  - "No excluded states; categories and practice states are owner settings"
  - "An address the owner typed in is trusted (email_evidence manual), website optional"
  - "Starter offers only into an account with no offers"
durable_docs_updated:
  - Current-State.md
  - project-state.yaml
  - SaaS-Decisions.md
  - Plan-Sell-Nuxxion-Through-Nuxxion.md
  - docs/8 - sales-user-guide.md
  - sales_template/AGENTS.md
---

# Return: Sales desk for local services

Closed 2026-12-17 by Claude, authorized by Scott the same day ("Follow your suggestions and begin development. Do not stop until all items are complete or a blocker is hit").

## Shipped (`a9c6411b3`)

- **D1 + D4 offers.** `ensureSeededOffers` adds starter offers only when the account has none; the starter offers are "Monthly plan" ($199/month) and "Setup" ($1,000). A renamed offer is never re-created. Test: rename both starters, list again, still two.
- **D2 retarget.** `shared/utils/prospect-categories.ts`: 14 categories, each a list of OpenStreetMap selectors used both for the Overpass query and for the in-code match (shops only where the category is shops; the martial arts filter kept for that category). Settings → Prospects: business types, states (text, "All"), "What you are selling" (opportunity label). Excluded states removed; the old 43-state default reads as all 50; saved emails identical to the old gym defaults read as the new defaults. `{{business}}` placeholder, `{{academy}}` alias. Desk wording "business(es)". Name matcher ignores trade words (landscaping, cleaning, plumbing…).
- **D3 import.** `/prospects/import` (one business or a pasted list), `POST /api/prospects/import`, `shared/utils/prospect-import.ts` (CSV or tab rows, quoted cells, header aliases, 500 rows). Rows run as a background run (`state_code IMPORT`) through `ingestCandidates`, now shared with map discovery: dedupe by domain, else name + city + state; homepage email lookup for rows with a website and no email (robots.txt respected, capped); `email_evidence = 'manual'` for typed-in addresses. Re-importing a known row with a new email fills it in.

## Release

- Pushed `working` (`5dffb40e5..a9c6411b3`), CI run `50075884654` green, image `ghcr.io/koifish95/crm-sales@sha256:31dea57a558d…`.
- `pnpm vps deploy`: Control Plane `45805678aff8 → a9c6411b3b62`.
- Strategic Insights DEV: backup `64929879-e089-46ee-93ec-19fa42a4ee3b`, upgraded `8e39e94a0acc@10aa1d0793bd → a9c6411b3b62@31dea57a558d`, schema `0011_sales_lead_job_details` (migrations 0010 and 0011 applied), health 200 over HTTPS.
- Strategic Insights PROD: backup `699fa243-e724-47f9-aa14-3e2e3cfc11a3`, upgraded with `expectedImage` pinned to the same digest, health 200 over HTTPS.
- Not touched: Top Tier (still `45805678aff8@21441519ec9b`), Acme, rehearsal (stopped).

## State of Strategic Insights PROD after the upgrade (read-only check)

- Desk on, mailbox password saved (Gmail), **postal address empty**, so nothing can send yet. 18 Texas gyms in Awaiting your OK; 0 messages ever sent.
- Saved settings are the old ones; the release reads them as: all 50 states, the local service categories, the new default emails, no opportunity label.
- Offers: #1 "Webhosting + Sales CRM" $200/month, #2 "Nuxxion Provisioning / Setup" $1,000 (Scott's renames), and the two re-created copies #3 "Martial Arts CRM", #4 "Provisioning / Setup" (left for Scott to untick Active).

## Not done (by design)

- No prospect approved, no email sent, no Settings changed in Strategic Insights.
- Gaps still open: D5 (`@nuxxion.com` mailbox via Microsoft sign-in), D7 (encrypt the saved mailbox password).
