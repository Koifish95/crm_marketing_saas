---
type: work-order
status: done
id: WO-2026-12-04-top-tier-lead-screening
milestone: none
decision_refs:
  - "customers/Top-Tier-Hauling#Committed to Top Tier (2026-12-04)"
base_sha: "4797772b6"
authorized: yes
authorized_scope: |
  Authorized by Scott in chat 2026-12-04 (T1a only, local build and tests;
  stop before any deploy). In Sales, screen every lead that
  arrives through the keyed website intake into one of three tiers (real,
  suspicious, spam) with rules in code; email right away only for real leads;
  send one daily digest of suspicious leads; keep spam, hidden by default.
  Staff can move a lead between tiers. Nothing is ever dropped.
forbidden_scope: |
  No AI classifier (roadmap only). No change to the hosted public intake form
  or its existing honeypot. No SMS. No Top Tier website change in T1a (the
  site's bot-trap signals are T1b, after the WebHosting security clean-up).
  No structured job fields (that is T2). No upgrade of Top Tier PROD without
  Scott's go-ahead after DEV acceptance. Never send test leads to PROD.
expected_outputs:
  - code
  - tests
  - durable_docs
durable_docs:
  - Current-State.md
  - project-state.yaml
  - customers/Top-Tier-Hauling.md
  - customers/Top-Tier-Hauling-Website-Integration.md
---

# T1: screen Top Tier's website leads into three tiers

Drafted 2026-12-04 by Claude with Scott. **Authorized by Scott in chat on 2026-12-04 for T1a: build and test locally, then stop. Deploying to Top Tier DEV and to PROD each need a separate go-ahead.**

## Why

Scott committed this to Armando (Top Tier Hauling) on 2026-12-04. Of 12 PROD leads in five weeks, 2 were tests, 1 was a real customer, and 9 were spam. Every lead triggered an email, which trained Armando's inbox to treat the alerts as spam. Scott's rule: **nothing is dropped.** There are three tiers:

| Tier | What it means | Email | In the Leads list |
|---|---|---|---|
| **Real** | Looks like a customer | Immediately (today's new-lead email) | Shown |
| **Suspicious** | Could be real, has red flags | Once a day, in one digest | Shown, marked |
| **Spam** | Sales pitches, scams, repeat spammers | None | Hidden by default, one click to show |

## Evidence: the 12 PROD leads (read 2026-12-04, read-only)

Personal details left out on purpose. "Utah" means a Utah address or a `84xxx` ZIP.

| # | What it was | Signals | Proposed tier |
|---|---|---|---|
| 1 | Scott's test | Utah address, real job words | Real |
| 2 | Armando's test | Utah ZIP, real job | Real |
| 3 | Out-of-state "consultation" scam | California ZIP, "contact me by email", "designs and sketches ready" | Suspicious |
| 4 | AI-receptionist seller | Address "N/A", "receptionist", "unanswered calls" | Spam |
| 5 | Same seller | Same email and phone as #4, "receptionist" | Spam |
| 6 | Business-funding pitch | New York address, "backing you" | Spam |
| 7 | Same seller as #4 | Same sender, "set it up for free", "5-minute video" | Spam |
| 8 | Same seller as #4 | Same sender, "receptionist", "video" | Spam |
| 9 | **Real customer** (road base for a parking area). Armando converted it on 2026-12-04 | Utah ZIP, specific job | **Real** |
| 10 | Same seller as #4 | Same sender; no pitch words of its own | Spam (repeat sender) |
| 11 | Out-of-state demolition scam | Wyoming ZIP, "please kindly reply" | Suspicious |
| 12 | Lead-finding software pitch | New York address, "discover new customers", "Meet <brand>" | Spam |

Result: the one real customer lands in **Real**; the two scams that could fool someone land in **Suspicious**; seven pitches go to **Spam**. Nothing is lost.

## Proposed rules (v1, deterministic, in code)

Order: spam rules first, then suspicious rules, otherwise real. **When unsure, choose suspicious, never spam.** Spam needs a strong signal.

**Spam** if any of these is true:
- **S1, sales pitch:** the message has one strong pitch phrase, or two weaker ones. Examples:
  - Strong: "receptionist", "lead generation", "new customers", "more leads", "backing you", "funding", "SEO", "website redesign", "set it up for free", "quick video".
  - Weak: "interested", "permission to send", "5-minute", "book a call", "Meet <Capitalized brand>".
  - The phrase list lives in one file with tests.
- **S2, repeat spammer:** the same email or phone as an earlier lead that is in Spam, whether a rule or a person put it there. Moving that earlier lead out of Spam removes the match.
- **S3, bot trap** (T1b): the website reports its hidden field was filled.

**Suspicious** if not spam and any of these is true:
- **U1, outside the service area:** the address or ZIP is outside Utah, or the address is missing or "N/A".
- **U2, scam wording:** "kindly", "contact me by email", "reply by email", "consultation", "sketches", "designs ready", or a request to be contacted only by email.
- **U3, link in the message:** contains a web address.
- **U4, filled too fast** (T1b): the website reports the form was sent in under 5 seconds.

**Real:** everything else.

Every lead stores its tier, the rule IDs that fired (for example `S1: "receptionist"`), and who or what set the tier. These show on the lead.

## Proposed changes (T1a, Nuxxion Sales only)

1. **Migration `0010`:** on `sales_leads`, add:
   - `screening` (`real` | `suspicious` | `spam`, default `real`);
   - `screening_reasons` (JSON text);
   - `screening_set_by` (`rules` or a user id);
   - `screening_at`.

   Existing leads keep `real` until a one-time re-screen runs. That runs on DEV first; on PROD only with Scott's go-ahead.
2. **`server/services/lead-screening.ts`:** a pure function `screenLead(input, history)` returns the tier and reasons. Unit tests cover the 12 cases above, rewritten without personal details.
3. **Keyed intake** (`submitKeyedLead`): screen before saving. Record a note such as "Screened as spam: S1 'receptionist'". Today's "Website inquiry:" note stays as it is.
4. **Notifications** (`lead-notify.ts`):
   - real leads get today's immediate email;
   - suspicious leads get no immediate email;
   - spam gets nothing.
5. **Daily digest:** a server plugin modeled on `server/plugins/prospect-desk-tick.ts`. Once a day at 07:00 America/Denver, if there are suspicious leads not yet included, send one email listing them, each with a link. Record that it was sent so a restart doesn't send it twice.
6. **Leads list:**
   - Spam is hidden by default.
   - Filter chips: Real, Suspicious, Spam, All.
   - A small tier badge on each row.
7. **Lead page:** the tier badge, the reasons, and "Move to Real / Suspicious / Spam". Moving changes no history except a note "Moved to Real by <user>", and it never sends the immediate email after the fact.
8. **Reports and dashboard:** spam is excluded from lead counts.

T1b, later and separate (website, after the WebHosting clean-up): a hidden honeypot field and a form-start time on `toptierhauling.com`. The quote controller sends `signals: { honeypot, fillSeconds }`, and the intake schema accepts these as optional fields. That turns on S3 and U4.

## Successful criteria

- **Code-shipped:** the tests for `screenLead` pass on the 12 cases, plus intake, notify and digest tests. Then `pnpm test`, `pnpm lint`, `pnpm typecheck` and `pnpm build` pass, and CI is green.
- **DEV-validated:** on Top Tier DEV, keyed test leads land in the right tiers. A real one sends an email; a suspicious one appears in the next digest; spam sends nothing and is hidden. Moving a lead between tiers works.
- **Owner-accepted:** Armando sees only real leads by email for one week and gets the digest, and Scott confirms with him.

## Hard stops

Never test against PROD. PROD upgrade only after DEV acceptance and Scott's go-ahead, with a fresh backup (Release tab). No `down -v`. No Pi changes in T1a.

## Decisions and open questions

Decided by Scott (2026-12-04):
1. **Outside Utah is Suspicious, not Spam.** Those leads still reach Armando, once a day in the digest (U1 as written).
2. **Yes:** moving a lead to Spam by hand also sends that sender's future leads (same email or phone) to Spam (S2 as written).

3. **Digest at 7:00 AM Utah time (America/Denver)** for now; can change later.
4. **Digest recipient:** the same address as the new-lead email, which for now is Armando's Yahoo address (see the inbox question in `customers/Top-Tier-Hauling.md`).

No open questions remain. What is left is authorization.

## Progress: T1a built and tested locally (2026-12-04)

**State: code-shipped locally, not committed, not deployed.** Stopped here as authorized. Deploying to Top Tier DEV, and later PROD, each need Scott's go-ahead.

Checks in `sales_template`: `pnpm test` 223/223 (26 files, new `tests/domain/lead-screening.test.ts`). `pnpm lint` clean. `pnpm typecheck` exit 0. `pnpm build` complete. Control Plane `tests/hosting-node` 18/18.

What was built:
- Migration `0010_sales_lead_screening`: `sales_leads.screening` (default `real`), `screening_reasons`, `screening_set_by_user_id`, `screened_at`, `digested_at`, plus an index. `SALES_SCHEMA_VERSION` is now `0010_sales_lead_screening`.
- `server/services/lead-screening.ts`:
  - the rules (`screenLead`);
  - the repeat-sender check;
  - settings in app setting `sales.lead_screening`;
  - intake screening with a note;
  - staff moves with a note.
- Keyed intake: screens every new lead. Only Real leads get the immediate email; Suspicious and Spam get a note saying why no email was sent.
- `server/services/lead-digest.ts` and `server/plugins/lead-digest-tick.ts`: every 5 minutes, checks whether the daily digest is due. The last date sent is stored in app setting `sales.lead_screening.digest_last_sent`. A failed send is retried; leads are marked only after Resend accepts the email.
- `lead-notify.ts`: a shared `sendNotifyEmail` plus the digest email. The new-lead email is unchanged.
- API:
  - `GET /api/leads?screening=visible|all|real|suspicious|spam` (default `visible` hides spam);
  - `POST /api/leads/:id/screening` (MANAGE_SALES);
  - `GET`/`PATCH /api/settings/lead-screening`.
- UI:
  - the Leads list has a "Show" filter (default "Real and suspicious") and tier badges;
  - the lead page has a Screening box with reasons and Move buttons;
  - new Settings page **Lead screening** (`/settings/screening`) for the service area and digest time.
- Dashboard and source/campaign reports leave spam out of lead counts.

Changes from the draft rules, made while building (all lean toward "never hide a real customer"):
- **Two weak pitch phrases make a lead Suspicious, not Spam** (new reason `U5`). Only a strong phrase (S1) or a repeat sender (S2) makes Spam.
- **"Quick video" is weak, not strong.** A customer may offer a video of the job. "Recorded a video" and "5-minute video" stay weak.
- **"Consultation" was dropped** from scam wording: real customers ask for one. Lead #3 is still caught by "contact me by email", "sketches ready", its link, and its California ZIP.
- **The service area is a setting, not hard-coded Utah**, so Nuxxion stays generic. With no area set, the area check is skipped. **Top Tier needs ZIP prefix `84` and state `UT` saved** on the Lead screening settings page after the upgrade.
- A full state name counts only after a comma or at the end of the address, so "Washington Blvd" is not read as Washington State.

Not done, by design:
- Existing leads stay `real`. There is no automatic re-screen of old leads; the 7 old spam leads can be moved by hand in a few clicks, or left as they are.
- T1b (website honeypot and fill-time signals) waits for the WebHosting clean-up.

Next steps, each needing Scott's go-ahead:
1. Commit and push. CI publishes the `crm-sales` image.
2. `pnpm vps deploy`, then Top Tier DEV: back up, upgrade, save the service area, and send test leads to **DEV** only.
3. After DEV acceptance: Top Tier PROD: back up, upgrade, save the service area.

## Progress: Top Tier DEV upgraded and checked (2026-12-04, Scott's go-ahead)

- Committed `9c8405b82`. CI run `47389977049` green, including `image crm-sales`. `pnpm vps deploy` moved the Control Plane from `8e39e94a0acc` to `9c8405b82b99`.
- Top Tier DEV (`1a6845e3-d95d-4948-8382-b842ab28f038`): backup `a6ac2e62-131d-496a-ba38-65098c0c23ed`, then upgrade to `9c8405b82b99@dcbc439c48f9` (`pulled: true`), schema `0010_sales_lead_screening`. Health ok.
- DEV service area saved directly in its database: `sales.lead_screening` = ZIP prefix `84`, state `UT`, digest 07:00 America/Denver. PROD will get the same through the Lead screening settings page.
- **DEV emails Armando too.** Its `NUXT_AUTH_EMAIL` is his Yahoo address and `LEAD_NOTIFY_TO` is unset, the same as PROD. So only no-email paths were tested on DEV. Three keyed test leads (names start with `TEST`):
  - a receptionist pitch → **Spam (S1)**, no email;
  - the same sender with no pitch words → **Spam (S2)**, no email;
  - a Wyoming ZIP with "kindly" → **Suspicious (U1, U2)**, no immediate email.

  That lead was then marked as already in a digest, with a note, so no test email reaches Armando. Pending digest: 0. No `lead-notify` lines in the DEV log.
- Not tested live: the immediate email for a Real lead. It is unchanged code and covered by tests. Testing it on DEV would email Armando.
- Top Tier PROD not touched.

## Fix: DEV and STAGE never email the customer (2026-12-04, Scott: "We do not want false positives")

`lead-notify.ts`: outside `APP_ENV=production`, the new-lead email and the daily digest no longer fall back to the admin address (`NUXT_AUTH_EMAIL`, which on Top Tier DEV is Armando's). They go only to an explicit `LEAD_NOTIFY_TO`, and are off when that is unset. Production is unchanged. Tests: `lead-notify.test.ts` covers dev, stage, unset and invalid APP_ENV. Sales tests 224/224; lint and typecheck clean. Not yet committed or deployed.

Not done: having the Control Plane give non-PROD environments an operator `LEAD_NOTIFY_TO` (for example Scott's address), so DEV test emails reach Scott. Until then DEV sends no lead emails at all.

**Live on DEV (2026-12-04):** committed `657fd908d`. CI run `47396142735` green. Control Plane `9c8405b82b99` → `657fd908dd8e`. Top Tier DEV backup `21420f8c-fb98-4f5b-af27-74d584a26e0a`, upgraded to `657fd908dd8e@0ea506ced422` (`pulled: true`). Proof: a Real-tier test lead on DEV (`APP_ENV=dev`, `LEAD_NOTIFY_TO` unset) was saved and screened Real. Its note reads "Email notification: not sent, because email notifications are not configured", and the DEV log has no `lead-notify` line. Top Tier PROD not touched; it is still on `6c9ca6d80065@f5e43fcd5f26`.

## Added: lead email recipients in the UI (2026-12-04, Scott asked in chat)

Scott: let Armando switch to a work email, let Scott add himself to confirm delivery, and test one address, several, or all.
- The **Lead screening** settings page has a new **"Who gets lead emails"** list: add or remove up to 10 addresses. They are saved in `sales.lead_screening.alertRecipients`, and both the Real-lead email and the daily digest use them.
- A line on the page says who gets lead emails now and why.
- Order of recipients: the saved list; then `LEAD_NOTIFY_TO`; then the admin email, in production only. With the list empty, behavior is as before, so DEV stays silent.
- **Test delivery:** a Test button per address, "Test selected" with checkboxes, and "Test all". One short email per address, with the result shown per address. `POST /api/settings/lead-screening/test-email` (MANAGE_SALES) sends only to addresses that already receive lead emails, so it cannot email anyone else.
- `GET /api/settings/lead-screening` now needs MANAGE_SALES, because it shows email addresses.
- Checks: Sales tests 229/229 (new `tests/domain/lead-email-test.test.ts`). Lint and typecheck clean. Build complete.

Not committed or deployed yet.

**Recipients feature live on DEV (2026-12-04):** commit `1d498aef8`, CI run `47405145796` green. Control Plane `657fd908dd8e` → `1d498aef8789`. Top Tier DEV backup `709a25ac-05fd-4010-b40d-bb22af0e0804`, upgraded to `1d498aef8789@bd7366238320` (`pulled: true`), health ok. Both new API routes refuse requests without sign-in. DEV's recipient list is empty, so DEV still sends nothing until someone adds an address. PROD not touched.

## Live on Top Tier PROD (2026-12-04, Scott: "Yes, do all of those, including moving the 9 old ones to spam")

- Commit `934fe9d19` (digest description). CI run `47408357837` green. Control Plane `1d498aef8789` → `934fe9d19b89`.
- DEV: backup `982b4f5f-8a01-408c-82fe-276c47451a3e`, upgraded to `934fe9d19b89@40712da29264`.
- **PROD** (`6a652bed-3b01-45d8-b4d0-1512f54e8cc1`): backup `1051e369-d13b-4562-a010-957228a22bf3` (19:32 UTC), then upgraded from `6c9ca6d80065@f5e43fcd5f26` to `934fe9d19b89@40712da29264` (the same digest as DEV), schema `0010_sales_lead_screening`. Health ok on loopback and at `https://top-tier-hauling.nuxxion.com/api/health`.
- PROD settings written directly in its database: service area ZIP `84`, state `UT`, digest 07:00 America/Denver, recipient list empty. So Real leads still go to the account admin address, Armando's.
- Leads 3, 4, 5, 6, 7, 8, 10, 11 and 12 (the 9 reviewed as spam) moved to Spam, each with a note. Kept, not deleted. 1, 2 and 9 stay Real. Pending digest: 0.
- The website's intake key still matches PROD: the fingerprints of PROD's `LEAD_INTAKE_KEY`, the Pi `.env` and the running `toptier_hauling` container agree. No test lead was sent to PROD.
- Rollback, if ever needed: restore backup `1051e369…` together with the previous image `f5e43fcd5f26` (Release tab).

Left for Scott:
- Add Armando's address and his own to "Who gets lead emails", then Save and Test all. Once the list is non-empty, the admin fallback is no longer used.
- Tell Armando what changed.

Then close this work order: write the return, update `Current-State.md` and `project-state.yaml`, and archive it.

## Closed (2026-12-10)

Closed with Scott's OK. Return: [[wip/archive/WO-2026-12-04-top-tier-lead-screening-return]].
