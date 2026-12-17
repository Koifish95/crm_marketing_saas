---
type: work-order
status: done
id: WO-2026-12-17-sales-desk-local-services
milestone: S9
decision_refs:
  - "SaaS-Decisions#2026-10-02 — Sales prospect outreach desk"
  - "SaaS-Decisions#2026-12-08 — Working price for website + Sales CRM"
base_sha: "571debd6f"
authorized: yes
authorized_scope: |
  Authorized by Scott in chat 2026-12-17: "Follow your suggestions and begin
  development. Do not stop until all items are complete or a blocker is hit",
  answering the proposal to write and run "Sales desk for local services"
  (D1-D4 in Plan-Sell-Nuxxion-Through-Nuxxion) and to commit the vault and
  the website template.
  Sales code with tests (sales_template only):
  D1+D4 starter offers are seeded only into an account with no offers, and the
  seeded offers are neutral (no Martial Arts CRM).
  D2 retarget the prospect desk: target business categories as a setting
  (OpenStreetMap search built from them; martial arts stays one choice);
  practice states editable, Utah and its neighbours no longer excluded;
  {{business}} placeholder ({{academy}} kept as an alias); neutral default
  emails; promoted opportunities named from a settable label instead of
  "Martial Arts CRM"; neutral wording on the desk pages.
  D3 import: paste a list (CSV or a spreadsheet copy) or add one business;
  rows run through the same dedupe, homepage email lookup, qualification and
  owner approval; an address typed in by the owner counts as evidence.
  Release: push working, CI image, pnpm vps deploy, upgrade Strategic
  Insights DEV then PROD after backups.
forbidden_scope: |
  No change to Top Tier or Acme environments (no upgrade). No outreach email:
  nothing is approved or sent. No Control Plane code. No new paid data source
  (Google Places). No Koi-Pi or DNS changes. Never docker compose down -v,
  never prune. No change to the approve-first rule, the daily cap, the send
  window or stop-on-reply.
expected_outputs:
  - code
  - tests
  - operations
  - durable_docs
durable_docs:
  - Current-State.md
  - project-state.yaml
  - SaaS-Decisions.md
  - Plan-Sell-Nuxxion-Through-Nuxxion.md
---

# Sales desk for local services

Plan: [[Plan-Sell-Nuxxion-Through-Nuxxion]] (development list D1–D4). Rehearsal that preceded it: [[wip/archive/WO-2026-12-10-customer-2-rehearsal-return]].

## Successful criteria

- Renaming an offer never brings the old one back; a new account gets neutral starter offers.
- In Strategic Insights, Settings → Prospects lets Scott pick business categories and states (Utah allowed), and discovery searches those categories.
- A pasted list of businesses lands in Awaiting your OK (or in All prospects with a reason), deduped, with homepage email lookup for rows that have a website but no email.
- `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build` pass; CI green; Strategic Insights DEV and PROD upgraded after backups and healthy.
- Nothing is sent.

## Progress

Shipped `a9c6411b3`, released to Strategic Insights DEV and PROD 2026-12-17. Return: [[wip/archive/WO-2026-12-17-sales-desk-local-services-return]].
