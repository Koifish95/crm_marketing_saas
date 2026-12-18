---
type: note
status: current
area: saas
updated: 2026-12-08
aliases:
  - Customer 1 commercial
tags:
  - saas
  - customer-1
---

# Customer #1 commercial, privacy, and administrative notes

Repository support only. **Do not treat this as legal approval or a sold contract.**

## Decided (Scott, 2026-12-08 "for now"; updated 2026-12-17)

Working prices for the **website + Nuxxion Sales** package sold to local service businesses. Decision: [[SaaS-Decisions#2026-12-17 — Price: $200 / month; setup waived for the first 3 who sign for 12 months]] (replaces the 2026-12-08 prices).

| ID | Item | Price |
|---|---|---|
| L1 | Monthly price | **$200 / month**. Top Tier Hauling keeps its agreed $175 / month |
| L2 | Setup fee | **$1,000** (site build, pages, quote form, Nuxxion setup, one round of changes). **Waived for the first 3 new customers who sign a 12-month agreement**; owed if they cancel early |

Not yet decided: a CRM-only package for a business that keeps its own website (suggested, not approved: $300 setup, about $99 / month), and what the monthly price includes in Scott's hours.

## BLOCKED pending Scott/SIC

| ID | Item |
|---|---|
| L4 final | Customer agreement / terms acceptance |
| L6 policy | Retention/deletion **policy** (technical procedure exists) |
| L10 contractual | Included support commitments beyond the operational runbook |

## Draft operational positions (not approved)

- **L3 Billing:** manual invoice, monthly, outside this repository. No Stripe.
- **L4 Artifact:** SIC needs a customer agreement covering hosted CRM, data handling, and cancellation. Cursor will not invent legal text as accepted terms.
- **L5 Data handling:** the academy instance stores household contact data, trial history, follow-up notes, conversion snapshots, marketing assets, and staff user accounts in that instance’s SQLite + uploads volume. Control Plane stores customer slug, timezone, admin email, environment identity, and backup metadata — not the academy’s living CRM password after unwrap. Logs sanitize password/secret/hash/token/session keys.
- **L7 Incident responsibility:** SIC operator (see [[Customer-1-Incident-Runbook]]). Academy staff report to SIC.
- **L8 Cancellation:** export + backup + decommission; deletion only after approved decision ([[Customer-1-Import-Export-Runbook]]).
- **L9 Scope:** [[Martial-Arts-Product-Boundary]].
