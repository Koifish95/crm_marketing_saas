# Nuxxion marketing site

Public commercial site for Nuxxion. The home page (`/`) sells the **Website + Sales** package to local service businesses; **Nuxxion Martial Arts** lives at `/martial-arts` with its product, how-it-works, about and demo pages. It is its own Nuxt application. It is not part of the Martial Arts image, the Sales image, or the Control Plane.

Local: http://localhost:5050

```bash
pnpm install
pnpm dev
```

From this folder: `pnpm typecheck`, `pnpm test`, `pnpm build`, then `pnpm test:e2e`.

## Book a 15-minute call (home page)

The home page form posts to `server/api/call-request.post.ts`, which forwards it to the Strategic Insights Sales environment's keyed public lead intake (`POST /api/public/lead-intake`, contract in `sales_template/server/api/public/lead-intake.post.ts`). Server-only runtime config, never sent to the browser or logged:

| Env | Meaning |
|---|---|
| `NUXT_LEAD_INTAKE_URL` | Full intake URL, for example `https://<sales-host>/api/public/lead-intake` |
| `NUXT_LEAD_INTAKE_KEY` | The environment's `LEAD_INTAKE_KEY`, sent as `X-Intake-Key` |
| `NUXT_LEAD_INTAKE_CAMPAIGN` | Campaign tag when the link has no `utm_campaign` (default `nuxxion-site`) |

Mapping (`server/utils/lead-intake.ts`): First and Last name are separate form fields and join into the intake's single `name`. `email`, optional `phone`, and `source: "website"`. Business name, type of business, the campaign tag (`utm_campaign` from the link, else the configured tag) and the visitor's message go in `message`, because the keyed intake has no company or campaign field. No field is ever named `website` (a honeypot in Sales). Each form fill sends one `Idempotency-Key`, so a retry after an error does not create a second lead. Editing any field after an error starts a new key, because Sales rejects a reused key with a different payload.

With the URL or key blank, forwarding is off: the form still validates and acknowledges, and the server logs that forwarding is off. A failed forward returns 502; the form shows an error and keeps what was typed.

Throttle (`server/utils/rate-limit.ts`, in memory): while forwarding is on, each visitor address (taken from `X-Forwarded-For`, since the site runs behind a proxy) gets 5 requests per 10 minutes and the whole site gets 60, well below the 300 per 10 minutes Sales allows on the keyed intake. Over the limit the route returns 429 and nothing is forwarded. A visitor address is only stored when its request is accepted, so rejected or spoofed addresses never add memory; at most about 120 addresses are held at once.

Sales spam screening: Sales files any lead whose `message` contains a strong sales-pitch phrase ("website redesign", "SEO", "more leads" and others in `sales_template/server/services/lead-screening.ts`) as Spam, and then files every later lead from the same email or phone as Spam too. Genuine Website + Sales inquiries use that wording, so the forwarder never sends it unmarked. When the message (business name included) would trip one of those rules, `server/utils/lead-intake.ts` puts one visible `·` inside each such phrase ("website·redesign", "S·EO") and adds a first line, `Held for review: … Sent from https://nuxxion.com/#book-call`. The link makes Sales screen the lead as Suspicious, so it goes to staff in the daily digest instead of Spam, and the sender is not marked. Nothing is removed or reworded. The rules are a copy of the Sales list; `tests/sales-screening.test.ts` reads the Sales file and fails if they drift. A real pitch sent through this form is also held as Suspicious, not emailed as a Real lead.

The e2e suite always starts its own preview server with the intake URL and key blank, so tests never write a lead to a Sales environment.

## Martial Arts demo form

The demo form posts to `server/api/demo-request.post.ts`, which uses the same keyed lead intake as the call form: the same `NUXT_LEAD_INTAKE_URL` / `NUXT_LEAD_INTAKE_KEY` settings, throttle, idempotency key, spam-phrase handling, and failure behavior. First and last names are separate fields, labeled like the home page form, and join into the intake's `name`. The lead is marked as a Martial Arts demo request and keeps the academy name. No field is named `website`.

With the URL or key blank, forwarding is off: the form still validates and acknowledges, matching the call form. A failed forward returns 502; `/demo` shows an error and keeps what was typed.

## Legal pages

`legalTextApproved` in `shared/site.ts` is off by default. While it is off, no page links to `/terms` or `/privacy`, the sitemap leaves them out, and both pages carry `noindex`. Turn the switch on only after the owner approves the legal text; every footer then links them and the sitemap lists them. The Terms and Privacy wording is not changed by this switch.

`NUXT_PUBLIC_ANALYTICS_ENABLED` defaults to false. No analytics vendor is loaded.

The site is not live yet. The operator puts it on the hosting node with `pnpm vps site-deploy` after filling `/etc/sic/marketing-site.env` and the Control Plane `MARKETING_SITE_HOSTNAMES` setting. The Dockerfile builds this app alone and is not wired into customer compose. `GET /api/health` returns `{ ok, releaseId }` from the `RELEASE_ID` build argument.

The site shows no product screenshots. The earlier Martial Arts screens showed counts, percentages, a dollar figure and seeded names, which the site may not publish; add screens back only once they show none of those.
