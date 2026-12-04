---
type: note
status: current
area: operations
updated: 2026-12-04
aliases:
  - Top Tier website integration
  - TTH lead intake
tags:
  - saas
  - customers
  - sales
---

# Top Tier Hauling — website integration

How a quote request on `toptierhauling.com` becomes a Lead in Top Tier's Nuxxion Sales PROD. Customer record: [[customers/Top-Tier-Hauling]]. This note documents what runs. It does not authorize changes.

No credentials, intake keys, customer names, emails, or phone numbers belong here.

---

## Where it stands (verified 2026-12-04 UTC, read-only)

| Check | Result | How checked |
|---|---|---|
| Website | `https://toptierhauling.com` and `www` 200; `http` → 301 https. Let's Encrypt to 2027-02-03 | `curl`, `openssl s_client` |
| Quote form | Live on `/request-quote.html`. Photo upload field is `disabled` | `curl` of the page |
| Site container | `toptier_hauling` on Koi-Pi, up since 2026-10-17 00:37 EDT | `docker ps` on the Pi |
| Site config | `Nuxxion__BaseUrl` = `https://top-tier-hauling.nuxxion.com`; `Nuxxion__IntakeKey` set | Pi `TTH_Prod/.env`, key names and lengths only |
| Email fallback | **Not working.** `EMAIL_USERNAME` and `EMAIL_PASSWORD` are 1-character placeholders | Same |
| Deliveries | 13 submissions received, 13 `Quote lead sent to Nuxxion`, 0 failures | `docker logs toptier_hauling` |
| Nuxxion PROD | Health ok, `6c9ca6d80065@f5e43fcd5f26`, schema `0008_sales_prospect_discovery_quality` | `GET /api/health` |
| Keyed endpoint | `POST /api/public/lead-intake` without a key → 401 | `curl` |
| Leads in PROD | 12, created 2026-10-29 → 2026-12-04. All source "Website / Organic", detail `website`. Every one has a note "Email notification: accepted by the email provider" | Read-only `node:sqlite` query in the PROD container |
| Lead work | 11 `new`, 1 `converted` (2026-10-29, 28 min after arrival; its opportunity is still in `decision`). 0 activities, 0 staff notes, 0 owners, 0 proposals | Same |
| Lead quality | Reviewed with Scott 2026-12-04: #1 Scott's test, #2 Armando's test, #9 the only real customer inquiry, 9 spam (5 from one AI-receptionist seller, 2 other vendor pitches, 2 out-of-state scams) | Lead-by-lead review of the inquiry notes |
| Logins | 2 ADMIN users. Armando signed in for the first time on 2026-12-04 after Scott texted him. The new-lead email most likely went to his spam folder | Same, plus Scott |

The 2026-10-17 04:38 UTC send (the first in the Pi log) is in neither PROD (sequence 12) nor DEV (sequence 1). It was probably a test before an environment was re-provisioned or restored. Not investigated further.

**Summary:** the pipe works and has worked since 2026-10-29. Most of what arrives is spam: one real inquiry in about five weeks. Until 2026-12-04 nobody at Top Tier had seen the leads. Planned work: T1 spam filter, T2 structured fields, T3 shorter home page ([[customers/Top-Tier-Hauling#Committed to Top Tier (2026-12-04)]]).

---

## Data flow

```text
Visitor → /request-quote.html  (#quote-form, client-side required-field + email check)
   │  assets/js/script.js  POST /api/quote/submitform  (JSON, 9 fields)
   ▼
toptier_hauling (ASP.NET 8, Pi, behind Docker nginx)
   QuoteController.SubmitForm
   ├─ required: name, phone, email, address, service, description   → else 400
   ├─ 1. TrySendLeadToNuxxionAsync  (10 s timeout)
   │      POST {Nuxxion:BaseUrl}/api/public/lead-intake
   │      header X-Intake-Key: <LEAD_INTAKE_KEY>      (no Idempotency-Key)
   │      body {name, email, phone, message, source:"website"}
   ├─ 2. if 1 failed: TrySendQuoteEmail (Zoho SMTP → QUOTE_NOTIFY_EMAIL)
   └─ 3. if both failed: 503 "Please call (801) 695-2862 …"
   ▼
Nuxxion Sales PROD (VPS, top-tier-hauling.nuxxion.com)
   lead-intake.post.ts: key check → 401 | size > 32 KB → 413 | 300 per 10 min per IP → 429
                        | schema → 400 | Idempotency-Key format → 400
   submitKeyedLead → Lead (stage new, source Website / Organic, detail = source)
                   + note "Website inquiry: <message>"
   notifyNewLead (not awaited) → Resend email "New lead: <name>" to LEAD_NOTIFY_TO or NUXT_AUTH_EMAIL
                   → outcome saved as a note on the lead
```

Code:

| Piece | Path |
|---|---|
| Form | `WebHosting/TopTierHauling/request-quote.html` |
| Submit script | `WebHosting/TopTierHauling/assets/js/script.js` (quote form section) |
| Controller | `WebHosting/TopTierHauling/TTH_Prod/Controllers/QuoteController.cs` |
| Model | `WebHosting/TopTierHauling/TTH_Prod/Models/QuoteFormModel.cs` |
| Endpoint | `sales_template/server/api/public/lead-intake.post.ts` |
| Schema | `sales_template/shared/schemas/sales.ts` (`publicLeadIntakeSchema`) |
| Lead creation | `sales_template/server/services/public-intake.ts` (`submitKeyedLead`) |
| Notification | `sales_template/server/services/lead-notify.ts` |
| Key generation, reveal, rotation | `control_plane/server/services/lead-intake-key.ts` |
| Tests | `sales_template/tests/domain/lead-intake-key.test.ts`, `lead-notify.test.ts` |

---

## Field mapping

| Form field | Required on site | Sent to Nuxxion as | Lands in |
|---|---|---|---|
| name | yes | `name` (max 200) | Lead display name |
| email | yes | `email` (max 200) | Lead email |
| phone | yes | `phone` (max 80) | Lead phone |
| address, city, zip | address only | inside `message` ("Service address: …") | Inquiry note text only |
| service | yes | inside `message` ("Service needed: …") | Inquiry note text only |
| timeline | no | inside `message` ("Preferred timeline: …") | Inquiry note text only |
| description | yes | inside `message` (max 4000 total) | Inquiry note text only |
| photos | disabled | not sent | — |
| — | — | `source: "website"` | Lead source detail |

Lead columns never filled by this path: owner, campaign, tracking link, intake company name, reachability note, possible duplicate. No UTM, referrer, landing page, or phone-call attribution exists anywhere.

---

## Configuration

| Where | Setting | Notes |
|---|---|---|
| Pi `TTH_Prod/.env` | `Nuxxion__BaseUrl`, `Nuxxion__IntakeKey` | Blank either one and the site skips Nuxxion. `.env` is read at container start: recreate `toptier_hauling` after a change |
| Pi `TTH_Prod/.env` | `EMAIL_USERNAME`, `EMAIL_PASSWORD`, `SMTP_SERVER`, `SMTP_PORT`, `QUOTE_NOTIFY_EMAIL` | Fallback only. Currently placeholders |
| Nuxxion environment | `LEAD_INTAKE_KEY` | Generated by the Control Plane. Shown once and rotated on the environment Release tab. Rotating it breaks the site until the Pi `.env` gets the new key |
| Nuxxion environment | `RESEND_API_KEY`, `LEAD_NOTIFY_TO` / `NUXT_AUTH_EMAIL` | Copied in by the Control Plane on provision and upgrade |

---

## Failure, retry, and duplicate behavior

- **Nuxxion down or 4xx/5xx:** falls back to email. Email is not configured, so the visitor gets a 503 with the phone number. The quote then exists only in the Pi container log.
- **Nuxxion slow (more than 10 s):** the site treats it as a failure even if the lead was saved. With email fixed this would send a second copy by email.
- **Resubmit after an error:** a new Lead each time. TTH sends no `Idempotency-Key`, and the keyed path does not run the possible-duplicate check that the browser intake path runs.
- **Spam:** no honeypot, CAPTCHA, or timing check on the TTH form. The Nuxxion rate limit (300 per 10 min) is only a runaway guard.
- **Notification:** "accepted by the email provider" is not proof of delivery or that anyone read it.
- **Logging:** the controller logs the whole submission, personal details included, at Information level in the Pi container log.

---

## Known gaps

1. Leads are not worked in Nuxxion (see the status table).
2. Email fallback does not work.
3. No spam protection on the form (planned: T1).
4. No idempotency or duplicate flag on resubmits.
5. Address, service, and timeline are free text in a note, not fields (planned: T2).
6. No source attribution beyond "Website / Organic". No analytics on the site.
7. Convert Lead models a homeowner as a Company. After conversion the follow-up stays on the lead, so the opportunity shows no next action.
8. Personal details in the Pi log.

Possible ways forward are discussed with Scott, not decided here.

---

## How to re-check (read-only)

- Site: `curl -sI https://toptierhauling.com/request-quote.html`.
- Nuxxion: `curl -s https://top-tier-hauling.nuxxion.com/api/health`.
- Pi deliveries: on `scottc@192.168.0.13`, `docker logs toptier_hauling 2>&1 | grep -c "Quote lead sent to Nuxxion"`; compare with `Received quote form submission`, `Nuxxion lead intake returned`, `Failed to send quote lead`.
- PROD leads: on the VPS, pipe a script that opens `/app/data/sqlite/crm.sqlite` with `new (require('node:sqlite').DatabaseSync)(path, { readOnly: true })` into `docker exec -i top-tier-hauling-sales-prod-app node -`. Print counts and dates only.
- Never send a test quote to PROD. Use DEV (`dev-top-tier-hauling.nuxxion.com`) with the DEV key from a non-production copy of the site. **Careful (found 2026-12-04): DEV also emails Armando.** Its admin email is his, the same as PROD, so a Real-tier test lead or a Suspicious one left for the daily digest reaches him. Until DEV gets its own `LEAD_NOTIFY_TO`, test only Spam, or keep Suspicious test leads out of the digest.
