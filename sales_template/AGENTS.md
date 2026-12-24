# Agent instructions

This folder is the **Sales CRM** product (`sales-crm`) inside `crm_marketing_saas`. It consumes `@crm/core` as shared application foundation. It is not Martial Arts and not the Control Plane.

Platform map: `crm_saas_vault/Home.md`, `crm_saas_vault/Current-State.md`. C2A, C2B Slice A, SI Sales B1, SI Sales B2, and **C2** are Successful. Sales Minimum V1 is **code-shipped** (Company-first outbound, Working stage, complete+next, outcomes, serve checklist). The prospect desk is **code-shipped** (`/prospects`, category + state discovery, `/prospects/import`, capped three-touch mail; local service businesses since 2026-12-17). C2 shipped Control Plane Product Instances plus Sales Docker `crm-sales:c2`. Local `pnpm dev` remains http://localhost:5040. Do not implement Beauty, S7, Strategic Insights migration, browser e-sign, or a general CRM inbox unless an active work order says so. Next Sales requirements should come from SIC dogfooding.

## Commands

Node 22+ and pnpm.

```bash
pnpm install
copy .env.example .env
pnpm db:setup
pnpm dev
```

- App: http://localhost:5040
- Health: http://localhost:5040/api/health
- Staff: `/login` → `/dashboard`, `/prospects` (discovered or imported businesses, not yet Sales work), `/companies` (outbound first), `/leads` (inbound), `/contacts`, `/opportunities`, `/activities`, `/campaigns`, `/offers`, `/proposals`
- Prospect desk: `/prospects` and `/settings/prospects`. `pnpm prospect:discover` remains the Utah cache command. Desk discovery and capped sending run in the app. The desk tick also emails the owner (`server/services/prospect-alerts.ts`): a waiting batch at 8:00 AM Denver on weekdays, each real reply, and each pause. Same sender and environment recipients as `lead-notify.ts`; off switch in `/settings/prospects`. Alerts always carry a link, so without a valid `NUXT_PUBLIC_ORIGIN` they are held and that page says so.
- Local dogfood backup: `pnpm backup:local`. Writes a SQLite `VACUUM INTO` snapshot to `data/backups/sales-local-YYYYMMDDTHHMMSSZ.sqlite` (gitignored), checks integrity, and deletes snapshots older than 14 days except the newest. `pnpm backup:restore -- --to <disposable-path>` copies the newest snapshot somewhere else. It refuses to replace `data/app.sqlite`. This does not back up Control Plane, Martial Arts, or a VPS volume.
- Daily backup on this PC: Task Scheduler task `Nuxxion Sales local backup` runs `scripts/backup-local-scheduled.cmd` at 02:00 local time. That command adds Node and pnpm to PATH, then runs `pnpm backup:local`. It does not send email. Recreate it only if the task is missing.
- Public (no auth): `/inquire`, `/t/{token}` — intake defaults **off**
- ADMIN: `/users`, `/security`, `/settings` (includes Public intake and Proposal letterhead)

Never bind 3000, 5000, 5010, 5020, or 5030.

Before finishing a behavior change: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`.

## Screenshots: `pnpm test:screens`

- Run it after changing a Sales screen and use its pictures in the pull request. Do not make your own by hand.
- `pnpm test:screens --only leads` takes one screen: `dashboard`, `leads`, `lead`, `convert`, `prospects`, `settings`, `proposal`, `intake` or `opportunity`.
- Pictures: `test-screens/<name>-1440.png` and `-390.png`, ignored by git. Copy the ones you need to `agent-screenshots/`.
- It needs Chrome or Edge and nothing else: own build, free port, temporary database, made-up data, no outgoing mail.
- It fails on a missing text, an uncaught browser error, sideways scrolling or Martial Arts wording.
- New screen: add it to `scripts/screens/fixture.mjs` and a step in `tests/e2e/sales-journey.e2e.mjs`.
