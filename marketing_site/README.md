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

Mapping (`server/utils/lead-intake.ts`): First and Last name are separate form fields and join into the intake's single `name`. `email`, optional `phone`, and `source: "website"`. Business name, type of business, the campaign tag (`utm_campaign` from the link, else the configured tag) and the visitor's message go in `message`, because the keyed intake has no company or campaign field. No field is ever named `website` (a honeypot in Sales). Each form fill sends one `Idempotency-Key`, so a retry after an error does not create a second lead.

With the URL or key blank, forwarding is off: the form still validates and acknowledges, and the server logs that forwarding is off. A failed forward returns 502; the form shows an error and keeps what was typed.

## Martial Arts demo form

Phase 1 demo requests are validated and acknowledged. They are not written to Sales. Do not send an academy URL in a field named `website`. Sales public intake uses that name as a honeypot and requires separate first and last names. Phase 2 has to map the single Name field on purpose.

`NUXT_PUBLIC_ANALYTICS_ENABLED` defaults to false. No analytics vendor is loaded.

Do not deploy this app onto the customer VPS from this phase. The Dockerfile builds this app alone and is not wired into customer compose.

Product images in `public/product/` are screens of the Martial Arts app from a disposable fictional seed. They are not a customer database.
