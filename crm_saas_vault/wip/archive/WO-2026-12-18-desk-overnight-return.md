---
type: work-order-return
status: done
id: WO-2026-12-18-desk-overnight
work_order: "[[wip/archive/WO-2026-12-18-desk-overnight]]"
commits:
  - "b59e7454c Nuxxion Sales: contact-page email lookup, re-check, encrypted mailbox password."
  - "23f5df340 Nuxxion Sales: the Prospects page names what still blocks the first send."
release: "23f5df340aa4@7b6fa1a71c86"
---

# Return: prospect desk, overnight improvements

All four authorized items are done and live on Strategic Insights DEV and PROD. Nothing was approved, edited or sent on Scott's behalf; his prospects and settings are as he left them (34 awaiting his OK, 5 approved, postal address still empty).

## What shipped

1. **More emails found.** The website lookup reads the homepage, then up to two same-site contact pages when the homepage shows no usable address (links whose address or text says contact, else `/contact` and `/contact-us`). robots.txt is now read per path (longest match, Allow beats Disallow). The page must name the business, or the homepage must. Homepage-only lookups made before 2026-12-18 that found nothing are retried once.
2. **Look for emails again** (Prospects page button, `POST /api/prospects/recheck`, run state `RECHECK`): re-reads the websites of set-aside businesses with no usable email, without a new import; it also retries sites that failed to load. An ordinary import does not re-hit a site that just failed.
3. **Mailbox password encrypted (D7).** AES-256-GCM, `enc:v1:` prefix, key by scrypt from `PROSPECT_SECRET_KEY` or `NUXT_SESSION_PASSWORD`. All three saves (settings, pause, resume) seal it; a plain one is sealed at startup without touching the rest of the setting. Decision: [[SaaS-Decisions#2026-12-18 — Prospect mailbox password sealed with a key from the session secret]].
4. **Found on the way ("we can find more"):**
   - Runs left "running" by a restart are closed at startup; a run counts as stale after 60 minutes instead of 15 (website checks read up to four pages per site).
   - Import page accepts a `.csv` or `.txt` file.
   - The Prospects page names exactly what blocks the first send ("Still needed in Desk settings: the postal address"), with a link.
   - "Looked up N of M sites" now points to Look for emails again.
5. **Customer agreement draft** (Claude Doc, not in the repo): "Nuxxion website + Sales CRM: 12-month customer agreement (draft)", https://claude.ai/artifact/JgeVC8LgCckHh2GXCVEKXD. Plain language, $200/month, setup waived on a 12-month term, $1,000 owed on early cancel; blanks in brackets; for attorney review before first use.

Considered and not done: parallel website lookups (the 98-row import took 28 s on PROD; not worth the risk).

## Checks

- Sales: 266 tests (30 files) green (locally and in CI), lint and typecheck clean, build OK. New: `tests/domain/prospect-contact-pages.test.ts` (9), `tests/domain/prospect-mailbox-secret.test.ts` (4).
- Smoke on the production build with a throwaway database (port 5041): settings save returns `passwordSet: true` and stores `enc:v1:` with no plain text; import, then Look for emails again ran and finished; `/prospects`, `/prospects/import`, `/settings/prospects` return 200 with the new controls.
- CI run 50223660650 green (image crm-sales `sha256:7b6fa1a71c86…`).
- `pnpm vps deploy`: Control Plane `044bfd7170d4 → 23f5df340aa4`.
- Strategic Insights DEV: backup `f47e4cce-2591-4ff0-9243-18a1ca01b1e2`, upgraded to `23f5df340aa4@7b6fa1a71c86`, HTTPS 200.
- Strategic Insights PROD: backup `8f9e1a0d-3039-4ce2-a021-5bc182aa3529`, upgraded to the same digest, HTTPS 200. Log: "Mailbox password encrypted at rest." Stored value sealed; decrypting with the container's secret and an IMAP LOGIN to Gmail returned OK (no mail sent, password not printed).
- Top Tier, Acme and rehearsal environments untouched.

## For Scott

- Postal address is still empty, so nothing sends; the Prospects page now says so by name.
- Granite Mill's `info@www.` address is cleared by the pre-send re-check (shipped earlier tonight in `044bfd717`).
- If the session secret of Strategic Insights PROD is ever changed, re-enter the Gmail app password in Desk settings.
