---
type: work-order
status: done
id: WO-2026-12-18-desk-overnight
milestone: S9
decision_refs:
  - "SaaS-Decisions#2026-12-17 — Prospect desk sells to local service businesses; Nuxxion sells itself through it"
  - "SaaS-Decisions#2026-12-17 — Price: $200 / month; setup waived for the first 3 who sign for 12 months"
base_sha: "044bfd717"
authorized: yes
authorized_scope: |
  Authorized by Scott in chat 2026-12-17 (evening, before sleeping): "I want
  development done while I am asleep", choosing from the proposed list:
  1. Find more emails: the homepage lookup also reads the site's contact page
     (robots.txt respected, few extra requests per site); earlier no-email
     lookups are retried under the new rule; stored businesses set aside for
     a missing email can be looked up again without a new import.
  2. Encrypt the mailbox password at rest (gap D7), with the key on the server
     only; existing plain-text passwords keep working and are encrypted.
  3. Draft a plain-language 12-month customer agreement ($200/month, setup
     waived on a 12-month term, $1,000 owed on early cancel) for Scott to
     review. A draft, not legal advice.
  4. "We can find more": other small desk improvements found on the way, kept
     small and listed in the return.
  Release: "DEV and PROD": after tests and green CI, back up and upgrade
  Strategic Insights DEV then PROD, done by 06:00 Denver (13:00 UTC), before
  the 09:00 send window.
forbidden_scope: |
  No change to Top Tier, Acme or rehearsal environments. No outreach approved,
  edited or sent on Scott's behalf; no change to his prospects or settings.
  No Control Plane code. No new paid data source. No Koi-Pi or DNS changes.
  Never docker compose down -v, never prune. No change to the approve-first
  rule, the daily cap, the send window or stop-on-reply.
expected_outputs:
  - code
  - tests
  - operations
  - document
---

# Work order: prospect desk, overnight improvements

Return: `WO-2026-12-18-desk-overnight-return.md` beside this file, then archive both.
