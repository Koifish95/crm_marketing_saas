---
type: work-return
status: done
id: WO-2026-12-04-top-tier-lead-screening
milestone: none
base_sha: "4797772b6"
result_sha: "934fe9d19"
implementation_result: shipped
tests: "sales_template pnpm test 229/229 at 1d498aef8 (lint, typecheck, build clean); CI green on 9c8405b82, 657fd908d, 1d498aef8, 934fe9d19"
decisions_discovered:
  - "Service area is a per-environment setting (sales.lead_screening), not hard-coded Utah"
  - "Outside production, lead emails go only to an explicit recipient list or LEAD_NOTIFY_TO; never the admin fallback"
durable_docs_updated:
  - Current-State.md
  - project-state.yaml
  - customers/Top-Tier-Hauling.md
---

# Return: T1 lead screening for Top Tier

Closed 2026-12-10 by Claude with Scott ("Yes" to closing it so the customer #2 rehearsal can have the one active work order).

## Shipped

- Every keyed website lead is screened Real, Suspicious or Spam (rules in `server/services/lead-screening.ts`, migration `0010_sales_lead_screening`). Nothing is dropped.
- Real leads email right away; Suspicious leads go in one 07:00 America/Denver digest; Spam is kept and hidden by default. Staff can move a lead between tiers.
- Settings → Lead screening: service area, digest time, "Who gets lead emails" (up to 10) with per-address test delivery.
- DEV and STAGE never fall back to the customer's admin address.
- **Top Tier PROD** runs it since 2026-12-04 (`934fe9d19b89@40712da29264`, backup `1051e369…` before). Since then PROD moved on to T2 (`45805678aff8@21441519ec9b`). The 9 reviewed spam leads were moved to Spam, kept.

## Not done

- **Owner acceptance** (Armando sees only real leads by email for one week, Scott confirms with him). Tracked in [[customers/Top-Tier-Hauling]], not here. Scott said on 2026-12-08 that he and Armando have talked.
- **T1b** (website honeypot and fill-time signals) waits for the WebHosting clean-up. A new work order when started.
- The Control Plane does not yet give non-PROD environments an operator `LEAD_NOTIFY_TO`.

Full narrative and evidence: [[wip/archive/WO-2026-12-04-top-tier-lead-screening]].
