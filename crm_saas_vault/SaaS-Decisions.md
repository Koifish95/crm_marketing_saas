---
type: decision
status: current
area: process
updated: 2026-12-24
tags:
  - adr
  - saas
---

# SaaS decisions

Lightweight ADR log for the **SaaS / platform** workstream only. Newest first. Do not relitigate here — add a new entry if something changes.

Renzo customer-implementation ADRs stay in [[Decisions]] as **historical evidence**. “Accepted for Renzo” is not “accepted for the platform.” Real Renzo is not a SaaS customer.

Template:

```markdown
## YYYY-MM-DD — Short title
Status: accepted | working decision | superseded
Context: one or two sentences
Decision: what we chose
```

---

## 2026-12-24 — Each new environment gets its own first password

Status: accepted (GitHub issue #88, approved by the owner on 2026-12-24). Supersedes [[#2026-09-24 — Provisioned environments unwrap with admin / setup]].

Context: every new environment started with the same `admin` / `setup`. An earlier version with unique passwords was undone on 2026-09-24, because the password sat in a file on the server where the operator could not find it.

Decision:

- Each environment provisioned from now on (PROD, DEV, and extras, both products) gets its own random first password. The user name stays `admin` and the first sign-in forces a change. Retry keeps the password.
- The operator sees and copies it under **First sign-in** on the environment page, and on the customer page after provisioning. It is read from the environment's settings file when **Show** is pressed, and is not stored in the Control Plane database, events, logs, or lists. **Mark as handed over** only hides the section.
- Production seeding refuses to write `setup`, also with the forced change on. The seed runs on every container start and existing environments still have `setup` in their settings file, so on a database that already has a user with a password it starts normally and leaves the sign-ins alone.
- Existing environments keep their passwords, settings files, and sign-ins. Their section shows no password and asks the operator to confirm that the shared one was changed. `environments.first_sign_in` (`shared` / `generated`, migration `0010_first_sign_in`) tells them apart.
- A PROD environment from before this change that never finished provisioning has no user yet, so seeding it would write the shared value. Refusing is right there (clarified in issue #88 on 2026-12-24). The retry fails with a message in the Control Plane that says to set an own first password (`NUXT_AUTH_PASSWORD`) in its settings file. This is the one exception to "existing environments keep starting as before".
- Local development and test sign-ins are unchanged.

---

## 2026-12-24 — Prospect sending starts only from its own confirm

Status: accepted (GitHub issue #68)

Context: adding the first postal address in Settings started emailing every approved business at once, with no warning.

Decision:

- A settings save, or resuming after a pause, leaves the desk held. The owner presses **Start sending** after seeing how many approved businesses will be emailed.
- Turning the desk off, a pause, or losing the mailbox or address clears the start, so it is asked for again.
- Environments that could already send when this ships keep sending.
- An empty postal address blocks approval, because the owner could not see the email as it would be sent.

---

## 2026-12-18 — Prospect mailbox password sealed with a key from the session secret

Status: accepted (WO-2026-12-18-desk-overnight, Scott in chat 2026-12-17: "Encrypt mailbox password")

Context: the outreach mailbox password sat in plain text in `app_settings`, so it was in every backup, including the off-site copy (gap D7). A new per-environment key would need Control Plane changes.

Decision:

- The password is stored as `enc:v1:` AES-256-GCM. The key is derived (scrypt) from `PROSPECT_SECRET_KEY` when set, else from `NUXT_SESSION_PASSWORD`, which every Sales environment already has. A plain password is sealed at startup; nothing else in the setting changes.
- **Consequence:** changing an environment's session secret, or restoring its database into an environment with a different one, makes the saved mailbox password unreadable. The desk then reads it as not set, sending stops with the usual "connect the mailbox" message, and the owner enters the app password again. Backups alone no longer reveal the password.
- A laptop with neither secret keeps the value as typed.

---

## 2026-12-17 — Price: $200 / month; setup waived for the first 3 who sign for 12 months

Status: working decision (Scott in chat 2026-12-17). Supersedes the prices in "2026-12-08 — Working price for website + Sales CRM".

Context: cold-emailed strangers are unlikely to pay $1,000 up front to an unknown company, and two or three more customers like Top Tier are worth more now than setup fees.

Decision:

- **$200 / month** for website + Nuxxion Sales. No separate founding monthly price.
- **Setup $1,000**, **waived for the first 3 new customers** who sign a **12-month agreement**. If they cancel before 12 months, the $1,000 setup is owed. Ask each for a testimonial and permission to name them.
- From customer 4: $1,000 setup. If setup proves to be what stops sales, try $500 next.
- Top Tier Hauling keeps its agreed $175 / month.
- Still open: CRM-only package price, hours included each month, the written agreement itself.

---

## 2026-12-17 — Prospect desk sells to local service businesses; Nuxxion sells itself through it

Status: accepted (Scott in chat 2026-12-11 to 2026-12-17; WO-2026-12-17-sales-desk-local-services)

Context: the desk was built to sell the martial arts CRM remotely, so it searched only gyms and kept Utah and its neighbours out. The product now sold is website + Sales for local service businesses, Utah first, and Scott sells it from Strategic Insights' own Sales PROD ([[Plan-Sell-Nuxxion-Through-Nuxxion]]). Prospects hear from **Nuxxion**; outreach uses the Gmail mailbox `nuxxion.sales@gmail.com`, not `nuxxion.com` (no new domain; Microsoft 365 needs OAuth the desk lacks).

Decision:

- Business **categories** are a desk setting (a fixed catalog: landscaping, cleaning, junk removal, trades, auto, salons, fitness, martial arts). The OpenStreetMap search and its filter are built from the same selectors.
- **No excluded states.** Any state can be searched; practice states are an owner setting. `excluded_state` is no longer produced. A saved list equal to the old default reads as all states; saved emails identical to the old gym defaults read as the new defaults; anything the owner edited is kept.
- **Import** (paste a list or add one business) is a desk source beside OpenStreetMap. Same dedupe, capped homepage lookup and owner approval. An address the owner typed in (`emailEvidence: manual`) is trusted, with or without a website. Google Places and paid data stay out.
- Placeholder `{{business}}`; `{{academy}}` still works. Promoted opportunities are named "Business — label" from a settable label.
- Starter offers are added **only to an account with no offers**, and are neutral ("Monthly plan", "Setup"). Renames are never undone.
- Unchanged: approval before any send, daily cap, Denver weekday window, stop on reply, bounce pause.

---

## 2026-12-08 — Working price for website + Sales CRM

Status: superseded 2026-12-17 by "Price: $200 / month; setup waived for the first 3 who sign for 12 months" (was a working decision, Scott in chat 2026-12-08: "we'll go with that for now")

Context: outreach needs a price. Direction chosen the same day: sell Nuxxion Sales with a website to local service businesses (hauling, excavation, landscaping, cleaning, contractors), the package Top Tier Hauling already pays for. Top Tier pays $175 / month. L1 and L2 in [[Customer-1-Commercial]] were blocked.

Decision:

- **$1,000 setup** and **$199 / month** for website + Nuxxion Sales.
- **Founding price $175 / month** for Top Tier and the first few new customers.
- Pitch on value: one extra job a month pays for it.
- Open: CRM-only package price, and the hours included each month.

---

## 2026-10-16 — DEV gets a public hostname too; unknown names are refused on 443

Status: accepted (Scott in chat 2026-10-16: the client must reach Top Tier DEV as well; "go ahead and build both"; DEV keeping `admin`/`setup` is acceptable because first sign-in forces a password change). Supersedes "Still PROD only; DEV stays loopback" in the entry below.

Context: `dev-top-tier-hauling.nuxxion.com` resolved through the wildcard, but nginx had no server for it. With no default server on 443, nginx answered with the first HTTPS block, Acme: Acme's certificate (browser warning) and, if clicked through, Acme's app.

Decision:

- **DEV hostnames:** PROD and DEV can carry a public hostname (`PUBLIC_HOSTNAME_TYPES`). Provisioning gives a new DEV `dev-{customer-slug}.nuxxion.com` (or `dev-{customer-slug}-{product}`) with its certificate. Save hostname works on DEV. Other non-PROD types stay loopback.
- **Catch-all:** the generated nginx has `listen 443 ssl default_server` with `ssl_reject_handshake on`. A name with no server block fails the TLS handshake instead of reaching a customer. Checked with nginx 1.27: unknown SNI gets `unrecognized name`; known names keep their own certificate.
- **Unchanged:** the Control Plane stays loopback-only. Release order (DEV before PROD) is unchanged.

---

## 2026-10-16 — Provisioning gives PROD `{customer-slug}.nuxxion.com` and issues its certificate

Status: accepted (Scott in chat 2026-10-16: Top Tier PROD must be reachable by the client; "I want provisioning to set up the hostname"; wildcard record added in GoDaddy, "go ahead and build it"). Starts S8 for `nuxxion.com`.

Context: Public hostnames were a manual three-step job (Save hostname, GoDaddy A record, `issue-cert.sh` over SSH, Save again). `nuxxion.com` DNS is GoDaddy, no Cloudflare; TLS is Let's Encrypt HTTP-01 through `sic-production-edge`.

Decision:

- **DNS:** one GoDaddy wildcard `*.nuxxion.com → 157.245.136.47`. No DNS API and no Cloudflare while there is one VPS. A specific record (`acme`) still wins over the wildcard.
- **Product domain:** `nuxxion.com` (VPS env `PUBLIC_BASE_DOMAIN`). Hostname = `{customer-slug}.nuxxion.com`, as Acme already was; a customer's second PROD gets `{customer-slug}-{product}.nuxxion.com`. Still PROD only; DEV stays loopback (tunnel).
- **Provisioning:** a new PROD with no hostname gets its default hostname before `compose up` (env file carries the HTTPS origin, so no relaunch). Recorded as operator event `public-hostname`. A failure never fails provisioning.
- **Certificate:** with `EDGE_AUTO_CERT=true`, every hostname assignment (automatic or Save hostname) runs `deploy/edge/issue-cert.sh` when no cert is installed, then regenerates nginx so 443 is live. Renewal stays the 03:20 cron. A failed issue leaves the name serving 503 on :80 and is reported; Save hostname again retries.
- **Not changed:** the Control Plane stays loopback-only. Initial `admin` password must be changed before a client is told the URL.
- **Live 2026-10-16:** deployed `1cd643a`; Save hostname on Top Tier PROD issued its certificate and relaunched it in one call. `https://top-tier-hauling.nuxxion.com/api/health` 200 from off-host, `http://` → 301, issuer Let's Encrypt, expires 2027-01-14. Acme unchanged (200).
- **Later:** Cloudflare (or another DNS API) only for a second node or client-owned domains. NEAR-07 is answered for `nuxxion.com`; client vanity domains stay open.

---

## 2026-10-16 — CI builds product images and pushes them to GHCR; the VPS pulls them

Status: accepted (Scott asked in chat 2026-10-16: "go ahead with building images in CI and pushing to GHCR")

Context: The VPS built each product image itself from the deployed checkout. That image was never the one CI tested, a build on the 2 vCPU droplet takes minutes, and two hosts building the same commit get different digests.

Decision:

- **Build once, in CI:** after every app job is green on a push to `working` / `main`, the `images` job in `.github/workflows/ci.yml` builds Martial Arts and Sales and pushes `ghcr.io/koifish95/martial-arts-acquisition:<commit>` and `ghcr.io/koifish95/crm-sales:<commit>` (12-char commit, `RELEASE_ID=<commit>` baked in, one plain manifest: no provenance or SBOM). Pull requests build no images.
- **Pull, don't build:** for a clean checkout, provisioning and Release-tab upgrade take `<registryImage>:<commit>` (catalog field `registryImage`) when it is already local or `docker pull` succeeds, and pin `<registryImage>@sha256:<id>`. On the containerd image store the VPS uses, the image id is the registry digest. An image whose baked `RELEASE_ID` is not the commit is refused.
- **Fallback:** if the registry has no image for the commit (CI not finished, failed, or no pull access), the host builds it as before (`<local repo>:<commit>`). Results carry `pulled: true|false` so the operator can tell. Dirty laptop source never pulls.
- **Still manual:** `pnpm vps deploy` and PROD promotion. Existing environments keep their image until upgraded.
- **Verified 2026-10-16:** first run [38844976829](https://github.com/Koifish95/crm_marketing_saas/actions/runs/38844976829) at `b3e5080` pushed both images (Sales 107 s, Martial Arts 129 s). Both GHCR packages are public: an anonymous manifest fetch returns 200, so the VPS needs no registry login. `pnpm vps deploy` then moved the VPS `cbee291` → `c78e89a` (Control Plane UP, all four environments healthy, `docker manifest inspect` on GHCR works from the VPS without login). No environment has pulled a CI image yet; existing ones keep their digests until upgraded.

---

## 2026-10-15 — GitHub is the only source for the VPS; releases are commits pinned by digest

Status: accepted (Scott asked in chat 2026-10-15: foundation steps 1–3 before CI/CD, and rebuild Top Tier from current code)

Context: Top Tier Sales was provisioned on the VPS from a checkout that was `47159a0` plus hand-copied Control Plane files. It ran schema `0004` (current Sales is `0006`) under a reused tag `crm-sales:c2` with `RELEASE_ID=dev`, so nobody could say which code it was. The hand copies had also left the registry with `0009` applied and `0008_qa_ticketing` missing. Separately, the Control Plane links non-public environments as `http://localhost:<port>`, which only exists on the VPS loopback.

Decision:

- **Source of truth:** `origin/working` on GitHub. The VPS checkout is deploy-only: no hand edits, copies, or `scp`. Its only allowed local changes are the generated `deploy/edge/nginx.conf` and `deploy/edge/letsencrypt/`.
- **Deploy:** `pnpm vps deploy [sha]` streams `deploy/hosting-node/deploy-control-plane.sh` to the VPS. The script refuses a commit that is not on `origin/working`, refuses tracked hand edits, backs up the registry, checks out the commit, installs, builds, migrates, and restarts `sic-control-plane`. Deploying an older sha is the Control Plane rollback.
- **Release identity at provision:** provisioning builds `<repo>:<commit>` from the checkout (reusing the tag only for a clean tree), pins each new environment to `<repo>@sha256:…`, and writes `RELEASE_ID=<commit>@<12hex>`. On a VPS it refuses product source with uncommitted changes. `release-pin` no longer falls back to the checkout HEAD; only the image's own `RELEASE_ID` counts.
- **Migrations:** `migrateDatabase` also applies any older journal entry with no row (matched by `created_at`), so an out-of-order registry heals on the next deploy.
- **Environment access:** `pnpm vps tunnel` forwards every loopback port in `52200–52299` as well as `52100`. No public DEV hostnames.
- **CI (built 2026-10-16):** `.github/workflows/ci.yml` runs lint, typecheck, test, and build for Martial Arts, Sales, the marketing site, and the Control Plane, plus the helper tests, on every push to `working` / `main` and every pull request. It deploys nothing. The first run exposed that `pnpm install` inside `control_plane/` installs the root workspace instead; CI, `bootstrap.sh`, and `deploy-control-plane.sh` now use `--ignore-workspace`.
- **Next:** images built in CI and pulled from GHCR — built 2026-10-16, see the entry above. PROD promotion stays a manual Control Plane action.

---

## 2026-10-14 — Operator VPS helper and platform How-to-Run

Status: accepted (Scott asked in chat 2026-10-14)

Context: Reaching the live Control Plane meant remembering an SSH tunnel command, and there was no quick way to see whether `sic-control-plane` was up. `How-to-Run.md` at the vault root was still the 2026-09-07 Renzo/Koi-Pi note.

Decision:

- `tools/vps.mjs` (`pnpm vps` from the repo root) is the operator helper: SSH test, status, start / stop / restart of systemd `sic-control-plane`, and the 52100 tunnel. Node only, no dependencies, uses the system `ssh`. It must never run Docker or touch customer environments. Host, user, and key path live in gitignored `tools/vps.config.json`; `tools/vps.config.example.json` is committed.
- `How-to-Run.md` is now the platform run guide with a Control Plane TL;DR at the top. The Renzo-era note moved to [[history/Renzo-How-to-Run]].
- This is operator tooling, not S7. The Control Plane stays loopback-only.

---

## 2026-10-08 — Production hosting gate is ready; reboot does not need the owner present

Status: accepted

Context: Off-host recovery and upgrade/rollback were already live-proven on Acme. The remaining production-acceptance blocker was a VPS reboot the runbook required Scott to attend. On 2026-10-08 the host was rebooted with `systemd-run` and recovered over SSH.

Decision:

- The hosting gate is **READY FOR TOP TIER**. Do not provision Top Tier from this decision. Website intake and a later authorization are still required.
- S7 and S8 stay Not started.
- A production reboot no longer waits for the owner to be present. If SSH does not return, stop and use the DigitalOcean droplet console. That console has not been tested.
- This supersedes the “not ready” conclusion in the 2026-10-06 acceptance decision. Evidence: [[Nuxxion-Production-Acceptance]].

---

## 2026-10-06 — Production acceptance did not clear Top Tier provisioning

Status: superseded

Context: The existing Nuxxion VPS was exercised with Acme, not Top Tier. On-host backup and restore worked. Off-host upload is failing, and upgrade, image rollback, and reboot were not proven.

Decision:

- Do not provision Top Tier Hauling on the strength of this pass.
- S7 and S8 stay Not started.
- Evidence: [[Nuxxion-Production-Acceptance]].

---

## 2026-10-06 — Top Tier Hauling is the first committed external customer

Status: accepted

Context: Top Tier Hauling agreed to pay once their website contact/request form creates the required CRM records and the workflow is usable. That is a commitment. Money has not been collected. The same reconciliation found the canonical map still saying a VPS had to be obtained. A Nuxxion DigitalOcean VPS is already in use.

Decision:

- Top Tier Hauling is the first committed external paying customer. The product is the Sales CRM unless a later decision says otherwise.
- Customer #1 revenue is collected only when the agreed workflow is operational, Top Tier accepts it, an invoice or subscription begins, and money is received. A commitment is not revenue.
- Immediate priority is Top Tier onboarding, production reliability, the capabilities that workflow needs, and the documentation that makes the next onboarding repeatable. Unrelated feature development is frozen.
- Strategic Insights remains the internal Sales dogfood user. Martial Arts Customer #1 sell-readiness remains a separate track.
- The Nuxxion VPS already exists. Operators have used the Control Plane there through an SSH tunnel and have provisioned environments. Obtaining a VPS is not an open blocker.
- That use is not S7 or S8 Successful. Formal live validation is still required for DNS, TLS, edge routing, reboot recovery, backup and restore, off-host backup, and the rest of the production lifecycle. The bootstrap runbook’s Acme hostname record was not re-checked in this decision.
- This decision does not authorize provisioning Top Tier, website integration, VPS changes, or any product change.

Record: [[customers/Top-Tier-Hauling]].

---

## 2026-10-06 — Martial Arts acquisition funnel stays in the instance database

Status: accepted

Context: Renzo proved a first-party public acquisition funnel. The reusable Martial Arts product needs the same measurement for every provisioned environment. The Control Plane already owns tickets and fleet lifecycle, which is not a place for customer browsing events.

Decision:

- Acquisition funnel events, the anonymous journey cookie, and `acquisition_funnel_activated_at` belong to the Martial Arts product database for that environment.
- DEV and PROD stay isolated because they are already separate databases. The Control Plane does not copy funnel rows between them.
- New and upgraded Martial Arts instances receive the schema from the product migration journal at container start. There is no per-customer analytics install step.
- Trial attended and Joined stay on canonical Trial and conversion records.
- Do not copy Renzo households, slugs, addresses, phone numbers, or that database’s activation timestamp into the product.

---

## 2026-10-02 — Control Plane owns unified tickets and cross-product QA records

Status: accepted

Context: Automated Martial Arts browser QA needs durable run/finding/evidence history and an operator review path. Manual engineering, future customer support, feature request, and system issue sources need one ticket lifecycle without putting an operational domain into a product or the shared application foundation.

Decision:

- The Control Plane owns normalized tickets, comments, activity, attachments/relations, QA runs/workflows, structured findings, evidence metadata, and finding-ticket links.
- Findings and tickets remain separate. Operators explicitly create/link tickets, dismiss findings, or mark duplicates; original evidence is preserved.
- Evidence bytes live outside SQLite under a root-contained gitignored directory. Control Plane registry snapshots copy the evidence tree beside the SQLite snapshot.
- The first Playwright runner targets only a registered ready Martial Arts non-PROD environment and refuses PROD before launch. Test-data mutation requires an explicit flag.
- Deterministic browser/UI/accessibility checks may generate findings. Subjective review must state observation, rationale, suggestion, and confidence. Neither path edits source, deploys, or remediates autonomously.
- Existing Control Plane loopback/remote-token access protects internal ticket detail. Customer comment visibility is modeled, but no customer support portal is implemented.

Details: [[QA-Ticketing-Architecture]], [[QA-Ticketing-Runbook]]. Source: Scott 2026-10-02 (current chat authorization, WO-2026-10-02-qa-ticketing-platform).

---

## 2026-10-02 — Sales prospect outreach desk

Status: accepted

Context: The prospect pool could store academies, and Scott still sent mail by hand. He wants the table to grow faster than mail goes out, with a hard cap so the mailbox is not treated as a bulk sender. The 2026-09-27 pool decision left sending, sequences, and reply reading out of scope.

Decision:

- The desk stays inside Sales. It is not a Control Plane product. `/prospects` is on for the local dogfood database and off until an operator enables it on any other Sales database.
- Discovery from the desk runs one practice state at a time. Utah and ID, WY, CO, NM, AZ, and NV are excluded from Ready and Sending. A row is stored only with a name, city, state, its own website, and a public email found on that site.
- Sending is SMTP for one mailbox and IMAP for replies. The default cap is 5 sends per Denver weekday, inside a configured window, with minutes between messages. Three touches, then stop. A reply, bounce, or unsubscribe stops that academy. Opens, when a public base URL exists, are labeled unreliable and never schedule the next touch.
- Unsubscribe, bounce, and out-of-office are sorted by rule. Every other reply pauses the sequence and appears in Needs you. The product does not answer it.
- Two bounces in a Denver day pause sending until the operator resumes it.
- Promote still creates or links Company, contact, and a Working opportunity. Promote does not send mail and discovery does not fill Work today.
- Scoring, Google Places, paid lists, social scraping, and a nationwide pull remain out of scope.

The 2026-09-27 pool decision still governs identity, promotion, and do-not-contact. Its statements that the product does not send email and that discovery is Utah-only are superseded here.

Source: Scott 2026-10-02 (WO-2026-10-02-sales-prospect-outreach-desk)

---

## 2026-09-27 — Local Sales dogfood sqlite backup

Status: accepted

Context: `sales_template/data/app.sqlite` now holds the Utah prospect pool and promoted pursuits. Control Plane fleet backup protects registered customer volumes, not this laptop file.

Decision: A Sales command snapshots that file with SQLite `VACUUM INTO`, keeps timestamped copies under gitignored `data/backups/` for 14 days, and restores only to a path that is not the live database. It does not send email and does not replace fleet backup.

Source: Scott 2026-09-27 (current Cursor chat, local backup authorized; outreach automation not authorized)

---

## 2026-09-27 — Sales prospect pool for Martial Arts discovery

Status: accepted

Context: Nuxxion needs a supply of martial-arts academies to pursue. Sales Minimum V1 already manages a chosen pursuit. Dumping every discovery into Company would fill Work today. The Control Plane must stay a hosting registry. A separate product is not justified for one internal operator and one vertical.

Decision:

- The prospect pool is a Sales-owned aggregate (`sales_prospects`, `sales_prospect_observations`) in the Sales database. It is not a Control Plane feature, not a Martial Arts feature, and not a new application.
- Promotion is the boundary. It creates or links Company, Contact when a public email or phone exists, and a Working opportunity attributed to Cold Outreach. It does not use Lead convert.
- Identity is registrable domain, otherwise normalized name + city + state. Phone may flag a possible duplicate and does not merge.
- Do not contact on the prospect blocks promotion. A company `do_not_contact` flag survives promotion and blocks a later match.
- Discovery is a laptop command. The first source is OpenStreetMap Overpass for Utah, cached, rerun-safe. Homepage enrichment may copy public contact details. The product does not send email.
- Scoring, sequences, Google Places, paid data, and social scraping are not part of this decision.

Source: Scott 2026-09-27 (current Cursor chat work order WO-2026-09-27-sales-prospect-pool)

---

## 2026-09-24 — Provisioned environments unwrap with admin / setup

Status: superseded by [[#2026-12-24 — Each new environment gets its own first password]]

Context: Sell-readiness replaced the 2026-09-09 bootstrap (`admin` / `setup` plus forced change) with a unique initial password. Operators could not sign in to a new environment with the known pair, and the one-time password was only written to a sidecar file.

Decision: Newly provisioned Martial Arts and Sales environments write `NUXT_AUTH_USERNAME=admin`, `NUXT_AUTH_PASSWORD=setup`, and `NUXT_AUTH_MUST_CHANGE_PASSWORD=true`. First login opens `/account/password`. Production seed still refuses `setup` when that force-change flag is false. The Control Plane does not store the password chosen afterward. Do not re-hash every user to apply this to an existing volume; reset only the admin row.

Source: Scott 2026-09-24

---

## 2026-09-20 — Control Plane customer/product/environment operator lifecycle

Status: accepted

Context: Before VPS activation the Control Plane had S6 APIs but lists were becoming messy, Stop/Decommission were easy to confuse, and there was no safe final retirement of live volumes.

Decision:

- Treat the Control Plane as an SIC internal operations product. Do not invent telemetry we do not collect.
- Customer and Product Instance: `active` ⇄ `inactive`. No permanent customer deletion in this slice.
- Environment Stop = `compose stop`. Decommission = process gone, volumes stay. Archive & Delete = final backup + exact registered sqlite/assets `docker volume rm`; the registry row remains `archived`.
- Archive confirmation is the environment slug plus `ARCHIVE AND DELETE`. PROD cannot skip off-host copy. Lab-acme and `renzo`/`webhosting` names are refused.
- Pause is not a distinct action.
- Bulk destructive delete, bulk restore, and bulk PROD upgrade remain forbidden.

Evidence: [[history/WO-2026-09-19-cp-operator-experience-return]], [[Control-Plane-Operator-UX-Audit]].

---

## 2026-09-19 — Pre-VPS release identity, migrations, and upgrade recreate

Status: accepted

Context: Phase 3 of the pre-VPS program. S6 already backed up, restored, and upgraded environments. Upgrade did not recreate a rebuilt mutable tag, Sales health omitted schema version, and the Control Plane did not show `releaseId`.

Decision:

- Keep S6 backup-gated upgrade. Recreate the app container with `--force-recreate` and never `-v`.
- Stamp `RELEASE_ID` into the environment env file at upgrade so compose does not pin `dev`.
- Identify a running release by expected image + running image + health `releaseId` + `schemaVersion`.
- Additive Drizzle migrations run at container start. Destructive schema change requires restore of the pre-update backup plus the previous image. Do not downgrade SQLite in place.
- Control Plane shows release identity and accepts a target image. Rollback remains Restore + previous image, not an automatic health-fail revert of a running new container.

---

## 2026-09-19 — Sales Minimum V1 locked decisions for SIC dogfooding

Status: accepted

Context: SIC needs Sales as its primary internal CRM while selling Martial Arts CRM. The investigation [[Sales-SIC-Dogfooding-Readiness-Assessment]] listed gaps and eight open product decisions. Scott locked D1–D8 and authorized implementation of SALES-V1-001–007, 009, 013, 019.

Decision:

- **D1** SIC outbound is Company → Contacts → Opportunity. Lead remains for inbound/public intake. Do not merge or delete Lead.
- **D2** Opportunity stages are Working → Proposal/Quote → Decision → Won/Lost. Existing `proposal_quote` records stay valid. A demo is an Activity, not a stage.
- **D3** Keep commercial lines (monthly + one-time). No first-class setupFee/mrr fields, bundles, or cross-product pricing service.
- **D4** Won is a checklist / explicit operator handoff only. No automatic Control Plane customer or provisioning.
- **D5** Structured activity outcomes now: Reached, No Answer, Left Message, Meeting Held, No Show, Other. Required for call/email/meeting; optional for task/other.
- **D6** A demo is a Meeting activity (due + outcome + notes). No Demo entity.
- **D7** Keep Sales Offers. Seed Martial Arts CRM monthly $250 and Provisioning/Setup one-time $500 as editable SIC starter offers, not universal platform SKUs.
- **D8** Won/Lost prompts about remaining open activities; default is cancel (history preserved). Reopen does not restore cancelled tasks; schedule new work.

Sales owns this domain. Do not move it into `@crm/core`. After V1: stop development and dogfood.

Evidence: [[history/WO-2026-09-19-sales-minimum-v1-return]]. Live map: [[Current-State]].

---

## 2026-09-19 — Control Plane is the SIC hosting-node management plane

Status: accepted

Context: Customer #1 sell-readiness shipped laptop-oriented production-edge templates. SIC chose one Linux VPS hosting node, with the Control Plane as the real infrastructure-management plane, not a laptop-only utility. Official S7 still requires operator login before leaving loopback. Official S8 still requires a real product domain.

Decision:

- Co-locate the Control Plane on the hosting node with **local Docker**. Node `kind` is `laptop` or `vps`; driver is `local-docker`. No remote Docker API in this phase.
- Keep Control Plane bind `127.0.0.1:52100`. Remote operators use SSH `-L 52100:127.0.0.1:52100`. Do not publish the Control Plane. Do not mark official S7 Successful.
- Public identity belongs to the **PROD environment** as `public_hostname`. `NUXT_PUBLIC_ORIGIN`, nginx `server_name`, Secure cookies, and CSRF all derive from `https://{hostname}`. Temporary `ma-test.strategicinsightsconsulting.net` is configuration, not architecture.
- Production edge is generated multi-vhost nginx (`deploy/edge/`). Linux uses host-network nginx → `127.0.0.1:{hostPort}` so `TRUSTED_PROXY_IPS=127.0.0.1` is true. Apps with a public hostname bind `127.0.0.1`.
- ACME HTTP-01 is repo-side (`issue-cert.sh` / `renew-certs.sh`). Live issuance waits on DNS + VPS.
- Do not mark official S8 Successful until a real product hostname is owner-accepted.
- Provider portability: Linux + Docker + volumes + 80/443. No DigitalOcean API in the platform.

Notes: [[Hosting-Node-Architecture]], [[Hosting-Node-Bootstrap-Runbook]], [[Production-Edge-Runbook]].

---

## 2026-09-17 — Product-owned domains and shared foundation

Status: accepted

Context: C1 extracted `@crm/core` as a Nuxt layer plus services. Sales then shipped as a real second product (C2A–B2) and became Control Plane–provisionable (C2). Martial Arts and Sales share application infrastructure but not CRM domain models. Continuing toward Core-owned migrations, generic Leads/Campaigns, Core semver on the Control Plane, or Beauty-as-Core-proof would over-constrain independent products. Scott authorized a documentation-only reconciliation.

Decision:

- Architecture law: [[ADR-Product-Owned-Domains-Shared-Foundation]]. Products own domains, schemas, complete migration journals, pages, workflows, images, and releases. `@crm/core` remains the shared **application foundation** (name is historical; no rename in this work).
- Promotion into shared code requires substantially the same behavior, compatible semantics, a stable contract, and understood migration/release coupling. Similar names are not enough. Deliberate duplication is acceptable meanwhile.
- **Supersede** Core-owned migrations / `migrateCore()`-then-product; generic Core Leads, Campaigns, Follow-Ups, public-capture, Core-owned CRM-domain UI; Core version as a Control Plane deployment axis; C3 Beauty as a Core-proof exercise; ADR-27 remaining finish-line items.
- **Retain** D1 (account vs product instance); one-way Product → Foundation dependency; independent images; no universal CRM image; no `tenant_id`; no file-override forks; shell/RBAC/settings **frameworks**; conservative membership for what is already in `@crm/core`.
- **Modify** D2–D4: those domains stay product-owned. Sales already supplied the second implementation and does **not** justify promoting them.
- No application, schema, package, Docker, or Control Plane code change. No `apps/` move. No package split.

Source: Scott 2026-09-17 (current Cursor chat work order WO-2026-09-17-product-owned-domains-shared-foundation)

## 2026-09-17 — Martial Arts sequential multi-file Asset upload

Status: accepted (template behavior)

Context: Renzo implemented client-side sequential multi-file Asset upload. Scott authorized the same product behavior for the Martial Arts template in `crm_marketing_saas`. SaaS still used in-memory single-file `POST /api/marketing/assets`.

Decision:

- Staff may select multiple files in Asset Library and Campaign → Assets. Each successful file creates one independent Asset. Do not store many files on one Asset row.
- Orchestration is client-side, sequential, concurrency 1, through the existing single-file create endpoint. No batch API.
- Ordinary per-file failures continue the batch and keep successes. 401/403 stops remaining requests. Retry resends only failed and unattempted files.
- Filename-derived display names remain the default. Single-file upload may still edit display name before submit. Existing MIME / marketing-use / Campaign association semantics stay.
- If disk write succeeds and the database insert fails, remove the newly written file.
- This is Martial Arts template work. It does not authorize Sales, Beauty, C3, S7, or Core promotion of Assets.

Source: Scott 2026-09-17 (current Cursor chat work order WO-2026-09-17-ma-multi-asset-upload)

## 2026-09-15 — Official C2 is Successful

Status: accepted

Context: C2 (Product Instances + Sales catalog) shipped on `working` (`43454fa`), then owner-QA remediations for provisioning visibility (`db7af34`) and selectable restore / PROD→DEV copy-down (`ded805c`). Scott completed owner QA on disposable **C2 QA Test** and explicitly accepted C2 as Successful on 2026-09-15. Closeout: [[history/C2_closeout]]. Implementation return: [[history/WO-2026-09-14-c2-product-instance-sales-catalog-return]]. Owner QA: [[history/C2_owner_qa]].

Decision:

- Official **C2 is Successful** (2026-09-15). C2 is closed.
- Control Plane identity is **Customer Account → Product Instance → Environments**. One account may own Martial Arts and Sales instances, each with isolated PROD+DEV. Hybrid catalog: `martial-arts` → `martial-arts-acquisition:s4`; `sales` → `crm-sales:c2`. Beauty is not listed.
- Add Product Instance is explicit, returns after registry insert, and provisions in the background. Failed envs keep `provision_error` and remain retryable on the same rows/volumes.
- Restore is selectable by `backupId`. Allowed: same-environment rollback; same-customer / same-product **PROD → DEV** copy-down. Refused: DEV → PROD; cross-product; cross-customer. Copy-down is never silent.
- C2 success does **not** authorize C3, Beauty, S7, S8, SI migration/cutover, Core promotion, Option C, billing, VPS, or DNS/TLS.

Source: Scott 2026-09-15 (owner acceptance in the current Cursor chat)

## 2026-09-15 — C2 selectable restore and PROD→DEV copy-down

Status: accepted (included in [[SaaS-Decisions#2026-09-15 — Official C2 is Successful]])

Context: C2 owner QA found that Lifecycle restore used only the latest zip of the same environment, and the zip manifest rejected any other environment ID. That blocked the intended PROD → DEV copy-down on disposable **C2 QA Test**. This was a bounded C2 QA remediation, not a new milestone.

Decision:

- Backups stay individually addressable via `environment_backups.id` plus persisted customer/environment metadata. Do not infer ownership from filenames.
- Restore requires `{ confirm, backupId }`. Missing or invalid backups fail; the Control Plane does not silently pick another zip.
- Allowed: same-environment rollback; same-customer / same-product **PROD → DEV** copy-down. Refused: DEV → PROD; different Product Instance; different Customer Account.
- Copy uses the existing S6 zip (SQLite + persistent uploads, including Sales proposal PDFs). Target identity, host port, container, compose, volumes, and secrets stay target-owned.
- Policy is enforced server-side. UI filtering is not the security boundary. No generic bidirectional cloning, scheduled backups, or off-site redesign.

Source: Scott 2026-09-15 (C2 owner-QA remediation, then included in C2 Successful)

## 2026-09-14 — C2 Product Instances + Sales catalog code-shipped

Status: superseded by [[SaaS-Decisions#2026-09-15 — Official C2 is Successful]]

Context: Work Order [[wip/archive/WO-2026-09-14-c2-product-instance-sales-catalog]] authorized C2 from base `35c4aca`. Owner decisions C2-01 B through C2-06 A were already finalized. Implementation landed on `working`. This entry recorded the code-ship before owner QA.

Decision:

- Minimal D1 is **code-shipped**: `Customer Account → Product Instance → Environments`. Table `product_instances`. Existing CP rows backfill as one Martial Arts instance without renaming env slug / container / volume / image / host port.
- Hybrid catalog: instance stores `product_id`; CP code owns executable definition (`martial-arts` → `martial-arts-acquisition:s4`; `sales` → `crm-sales:c2`). No Beauty. No plugin loader.
- Creating a customer does **not** choose a product. Operator flow: Create Account → Add Product Instance → Select Product. At most one instance per `(customer_id, product_id)` in C2.
- One-PROD and upgrade “non-PROD first” are **per Product Instance**. New env names are `{customer}-{productId}-{type}`; backfilled names stay `{customer}-{type}`.
- Sales proposal artifacts in provisioned envs live under the assets/uploads volume (`SALES_PROPOSALS_DIR=/app/data/uploads/proposals`).

Source: WO-2026-09-14-c2-product-instance-sales-catalog implementation (2026-09-14)

## 2026-09-13 — Official SI Sales B2 is Successful

Status: accepted

Context: SI Sales B2 (proposal / document system) was implemented on `working` (`84c0cc8`), then owner-QA refinements (`c2d611e`) and historical-revision selection (`0be7e06`) shipped. Scott completed core B2 owner QA, the refinement pass, and final regression QA at http://localhost:5040 on 2026-09-13. Closeout: [[history/B2_closeout]]. Implementation return: [[history/WO-2026-09-12-si-sales-b2-proposal-system-return]].

Decision:

- Official **SI Sales B2 is Successful** (2026-09-13). B2 is closed. Path remains `sales_template/` / `sales-crm` on port 5040. Journal `0003_clammy_shocker`.
- Sales now has a Sales-owned Proposal chain per Opportunity: draft/issue/mark-sent/accept/decline/supersede, immutable issued snapshots, PDFKit PDFs, letterhead, staff preview, optional signed PDF, and historical revision selection. Issued Proposal is a frozen historical record; changes go through **New revision**.
- Existing **C2** is unchanged and **not started**. B2 success does **not** authorize C2, Core promotion, D1, Control Plane Sales provisioning, Beauty, S7/VPS, DNS/TLS, public signing, e-sign, CRM email, billing/invoicing, or SI migration.

Source: Scott 2026-09-13 (owner acceptance in the current Cursor chat)

---

## 2026-09-13 — SI Sales B2 revision selection in Opportunity panel (not Successful)

Status: superseded by [[SaaS-Decisions#2026-09-13 — Official SI Sales B2 is Successful]]

Context: Regression QA items 1–5 passed. Item 6 failed: historical revisions were not selectable in the Opportunity Proposal card while a newer Draft was current.

Decision:

- Staff select a revision in the Opportunity Proposal card. Controls bind to that revision. Preview stays document-only.
- Issued revisions remain immutable. Sent remains `sent_at`. Accepted does not auto-Won. No public management route.
- B2 remains **not Successful** until Scott’s final regression checklist.

---

## 2026-09-13 — SI Sales B2 owner-QA refinements (not Successful)

Status: superseded by [[SaaS-Decisions#2026-09-13 — Official SI Sales B2 is Successful]]

Context: Scott completed core B2 owner QA against `84c0cc8`. Workflow passed. Six bounded UI/workflow refinements were requested before final acceptance. Return: [[history/WO-2026-09-12-si-sales-b2-proposal-system-return]].

Decision:

- B2 remains **code-shipped** and **not Successful** until Scott’s regression QA of the refinements.
- Preserve the approved immutable-revision model. No Edit/Reopen on issued Proposals. Sent remains `sent_at`. Accepted does not auto-Won.
- Refinements are Sales UI/workflow only: Opportunity commercial-line Edit, Sent in revision history, Opportunity status visibility, signed-PDF upload/view, issued-immutability copy.

---

## 2026-09-12 — SI Sales B2 is code-shipped (not Successful)

Status: superseded by [[SaaS-Decisions#2026-09-13 — Official SI Sales B2 is Successful]]

Context: Authorized work order [[wip/archive/WO-2026-09-12-si-sales-b2-proposal-system]] implemented the approved Proposal system on `working` (feature `84c0cc8`). Owner QA has **not** run. Return: [[history/WO-2026-09-12-si-sales-b2-proposal-system-return]].

Decision:

- SI Sales B2 is **code-shipped** and **not Successful** until Scott’s owner QA at http://localhost:5040.
- Proposal generation remains Sales-owned (`sales_template/`). PDF engine is PDFKit. Artifacts are local `data/proposals/`. Sent is `sent_at`, not CRM email. Accepted does not auto-Won.
- Existing **C2** is unchanged and **not started**. B2 code-ship does **not** authorize C2, Core promotion, D1, e-sign, email send, billing, VPS, or SI migration.

---

## 2026-09-12 — Official SI Sales B1 is Successful

Status: accepted

Context: SI Sales B1 (commercial model + acquisition foundation) was implemented on `working` (`40851e0`), then Scott completed the full manual B1 browser owner-acceptance pass at http://localhost:5040 on 2026-09-12. Closeout: [[history/B1_closeout]]. Implementation: `40851e0`.

Decision:

- Official **SI Sales B1 is Successful** (2026-09-12). B1 is closed. Path remains `sales_template/` / `sales-crm` on port 5040. Journal `0002_cheerful_firebrand`.
- Sales now has controlled Sources, Campaigns (no primary source), Campaign+Source Tracking Links, captured/current attribution, configuration-driven public intake, Offers, Opportunity commercial lines (one-time + MRR), Company lifecycle, `won_at` / `lost_at`, and baseline reporting.
- **B2** is the next Slice B **candidate** and is **not yet authorized**. Proposal generation remains in B2.
- Existing **C2** is unchanged and **not started**. B1 success does **not** authorize B2, C2, Core promotion, D1, Control Plane Sales provisioning, Beauty, S7/VPS, DNS/TLS, billing, or SI migration.

Source: Scott 2026-09-12 (owner acceptance in the current Cursor chat)

---

## 2026-09-12 — SI Sales B1 is code-shipped (not Successful)

Status: superseded by [[SaaS-Decisions#2026-09-12 — Official SI Sales B1 is Successful]]

Context: Scott authorized WO-2026-09-12-si-sales-b1-commercial-acquisition. Cursor implemented B1 on `working` from `83506fc`. Owner browser acceptance has not happened.

Decision:

- SI Sales **B1 is code-shipped** (2026-09-12) in `sales_template/` / `sales-crm` on port 5040. Journal `0002_cheerful_firebrand`.
- Shipped: controlled Sources, Campaigns (no primary source), Campaign+Source Tracking Links, captured/current attribution, configuration-driven public intake, Offers, Opportunity commercial lines (one-time + MRR), Company lifecycle, `won_at` / `lost_at`, baseline reporting.
- B1 is **not Successful**. Do not mark a milestone Successful until Scott accepts.
- **B2 is not authorized** (proposals/PDF/versioning/e-sign/portal/form builder). Existing **C2** is unchanged and **not started**. B1 does **not** authorize C2, Core promotion, D1, Control Plane Sales provisioning, Beauty, S7/VPS, DNS/TLS, billing, or SI migration.

Source: Work Order [[wip/archive/WO-2026-09-12-si-sales-b1-commercial-acquisition]] and return [[history/WO-2026-09-12-si-sales-b1-commercial-acquisition-return]]

---

## 2026-09-12 — Official C2B is Successful

Status: accepted

Context: C2B (SI Sales Refinement Slice A) was implemented on `working`, then Scott completed the browser owner-acceptance pass at http://localhost:5040 on 2026-09-12. He confirmed login, Lead without Company, New → Contacted → Qualified, explicit Convert, Company/Contact/Opportunity relationships, retained Converted Lead, Opportunity workspace, one-time amount, history notes, owner assignment, Activity queue, Proposal/Quote → Decision, Won, terminal state, Reopen, Lost, required text for `Other`, Reopen after Lost, and independent Martial Arts operation. Closeout: [[history/C2B_closeout]]. Implementation: `1ac18e4`.

Decision:

- Official **C2B is Successful** (2026-09-12). Slice A is closed. Path remains `sales_template/` / `sales-crm` on port 5040.
- Sales now has Lead (`sales_leads`), explicit Convert, Opportunity Proposal/Quote → Decision → Won|Lost with structured loss reason and Reopen, operational Activities, chronological notes, owners, and Company/Opportunity workspaces.
- Slice B remains the next Sales product-refinement **candidate** and is **not yet authorized**. Proposal generation remains an approved Slice B requirement. Offers, MRR, attribution UI, dashboard expansion, Company lifecycle, and proposal generation remain unshipped.
- Existing **C2** is unchanged and **not started**. C2B success does **not** authorize Slice B, C2, Core promotion, D1, Control Plane Sales provisioning, Beauty, S7/VPS, DNS/TLS, billing, or SI migration.

Source: Scott 2026-09-12 (owner acceptance in the current Cursor chat)

---

## 2026-09-11 — C2B Slice A is code-shipped (not Successful)

Status: superseded by [[SaaS-Decisions#2026-09-12 — Official C2B is Successful]]

Context: Scott authorized SI Sales Refinement Slice A after completing the decision worksheet. Cursor implemented C2B on `working` without redefining C2.

Decision:

- Official **C2B is code-shipped / awaiting owner acceptance** (2026-09-11). Feature `1ac18e4`. Path remains `sales_template/` / `sales-crm` on port 5040.
- Sales now has Lead (`sales_leads`), explicit Convert, Opportunity Proposal/Quote → Decision → Won|Lost with structured loss reason and Reopen, operational Activities, chronological notes, owners, and Company/Opportunity workspaces.
- **C2 is unchanged and not started.** C2B does **not** authorize Slice B, C2, Core promotion, D1, CP Sales provisioning, Beauty, S7, or SI migration.
- Proposal generation remains an approved **Slice B** product requirement (worksheet Decisions 18 and 26), not implemented.

Source: WO-2026-09-11-si-sales-slice-a. Return: [[history/WO-2026-09-11-si-sales-slice-a-return]].

---

## 2026-09-11 — Official C2A is Successful

Status: accepted

Context: C2A (thin local Sales consumer of `@crm/core`) was implemented on `working`, then Scott completed the browser owner-acceptance pass at http://localhost:5040. He confirmed the Sales application/navigation and the Company, Contact, Opportunity/pipeline, and Activity workflow. Closeout: [[history/C2A_closeout]]. Implementation: `89d336a`.

Decision:

- Official **C2A is Successful** (2026-09-11). `sales_template/` / `sales-crm` is the second working local Core consumer. Thin domain: Company / Sales Account, Contacts, Opportunities, provisional stages (`open` → `in_progress` → `won` | `lost`), Activities / Tasks, Won / Lost.
- Strategic Insights remains the intended first real-world Sales customer/design target and has **not** been migrated or cut over.
- Existing **C2** is unchanged and **not started**. C2A success does **not** authorize C2, SI-facing Sales refinement, Core promotion, D1, Control Plane Sales provisioning, Beauty, S7/VPS, DNS/TLS, billing, or SI migration.

Source: Scott 2026-09-11 (owner acceptance in the current Cursor chat)

---

## 2026-09-11 — Vault is the sole durable project-state system

Status: accepted

Context: ChatGPT memory, ChatGPT Project sources, `wip/` handoffs, Renzo notes, and the live SaaS map had become overlapping systems of record. Dual-S5 and dated “current state” snapshots were symptoms of that design.

Decision:

- The git vault is the only durable project-state system. ChatGPT Project sources are a bootstrap packet, not a parallel map. ChatGPT memory stores process rules, not milestone status.
- Live canonical set: [[Home]], [[Working-Agreement]], [[Current-State]], [[SaaS-Milestones]], [[SaaS-Decisions]], [[Platform-Architecture]], [[project-state.yaml]], [[Work-Order-Protocol]], [[SaaS-Open-Questions]].
- **WIP communicates work but never defines durable project truth.** At most one active work order. Closeouts and dated snapshots live in [[history/_index|history/]].
- Roadmaps, ADRs, plans, ChatGPT memory, and archived prompts never authorize implementation. Only an active work order or Scott’s explicit ask in the current chat does.
- S-track and C-track are separate ID spaces. Historical Map A lives only in [[history/Map-A-Milestones]]. Never reuse a milestone ID for a new meaning.
- Update [[Current-State]] and [[project-state.yaml]] in the same work as the change.

Source: Scott 2026-09-11 (architectural discussion; Cursor implemented the protocol)

---

## 2026-09-11 — Official S6 is Successful

Status: accepted

Context: Official S6 (Fleet Reliability / Lifecycle) was implemented, then Scott completed the owner pass (backup, restore, workflows, off-host copy). Last code: Lifecycle running / success / conflict notices and dest-zip 409 (`35b15bf`). Closeout: [[history/S6_closeout]].

Decision:

- Official **S6 is Successful** (2026-09-11). Criteria: backup and restore for one environment without killing others; template upgrade to a non-Renzo env stays healthy; off-host copy to an existing folder is required and works; existing dest zip is never overwritten.
- This did **not** start S7, Sales, Beauty, C2, or DNS/TLS.

Source: Scott 2026-09-11

---

## 2026-09-11 — D1–D4: account vs product instance; wait on Core domain

Status: accepted (D1 **retained**; D2–D4 **modified** 2026-09-17 — [[SaaS-Decisions#2026-09-17 — Product-owned domains and shared foundation]])

Context: Planning listed D1–D4 as unresolved. Scott decided. This does **not** implement Control Plane schema, extract Core, or start C1. Full Core ADR: [[ADR-CRM-Core-Vertical-Architecture]]. Domain: [[Customer-Environment]].

Decision:

- **D1:** Reject “one Customer = one product family.” Target hierarchy is Customer Account / Organization → Business / Product Instance → Vertical → Environments. One account may own multiple instances; each instance has exactly one vertical; all of that instance’s environments share that vertical; PROD and DEV under one instance may not be different verticals. Switching verticals is not a normal env config change. Cross-product conversion is a future explicit migration. Do not add billing/account-management features merely because the account level exists. **Not implemented** — today’s `customers` row is still the account and the only product instance.
- **D2:** Keep Martial Arts `leads` / `lead_lines` / trials **product-owned**. Do not promote them into the shared foundation. Sales built its own contact/opportunity model. After two implementations (2026-09-17), they are **not** the same aggregate. The eventual shared name need not be `Lead`, and sharing is not expected.
- **D3:** Keep campaigns and acquisition events Martial Arts–owned (`/trial` destinations, household-creating event process). Sales stated and shipped its own campaign/intake model. Do not promote.
- **D4:** Keep `/trial`, `/events/[slug]`, `/t/[slug]` product-owned. No generic foundation public-capture framework.

Original 2026-09-11 rule (“diverge first; abstract after demonstrated commonality and the Core-promotion checklist. Sequence: Core → Martial Arts → Sales as second consumer → prove shared abstractions → Beauty → then production VPS”) is **modified**: Sales already existed as the second product; domain promotion is not the next step. Current promotion rule: [[ADR-Product-Owned-Domains-Shared-Foundation]].

Source: Scott 2026-09-11

---

## 2026-09-11 — CRM Core + vertical architecture

Status: superseded in part by [[SaaS-Decisions#2026-09-17 — Product-owned domains and shared foundation]] / [[ADR-Product-Owned-Domains-Shared-Foundation]]

Context: Scott approved CRM Core as shared infrastructure consumed by Martial Arts, Sales / Software, then Beauty. The repository is still a Martial Arts monolith plus a Martial Arts-only control plane. Prompt: [[wip/archive/Create_CRM_Core_Vertical_Architecture_ADR_and_Planning_Prompt]]. This does **not** authorize extraction, Sales, Beauty, or VPS work.

Decision:

- Full ADR: [[ADR-CRM-Core-Vertical-Architecture]]. Implementation plan: [[history/CRM_Core_Extraction_Implementation_Plan]].
- Core is not a sellable Generic CRM. Composition, not inheritance or forks. Separate product images. One-way dependency: Vertical → Core only.
- Conservative Core membership and a promotion gate. Incremental Martial Arts extraction. Sales before Beauty, early enough to challenge Core.
- Product family locally before production VPS. Do not start S7 on this ADR. Do not mark S6 Successful.

**Later (2026-09-17):** C1 foundation work stands. Remaining Core-domain / Core-migration / Beauty-as-proof trajectory is superseded. Current law: [[ADR-Product-Owned-Domains-Shared-Foundation]].

Source: Scott 2026-09-11 (architecture discussion + planning prompt)

---

## 2026-09-10 — S6 backup, restore, and upgrade

Status: working decision

Context: Official S6 is authorized. NEAR-01–03 were still unset. Prompt: [[wip/archive/S6_Fleet_Reliability_Cursor_Prompt]]. This does **not** mark S6 Successful.

Decision:

- **NEAR-01:** Back up each registered environment’s CRM sqlite + uploads only. Not `control-plane.sqlite`. Not sibling volumes. Same-host gitignored zip keyed by customer id + environment id + timestamp. Off-host = copy that zip to an operator-pasted **existing** folder (no cloud vendor). Retention **14 days**. Restore from the control plane with a gated confirm; one env; never `-v`; refuse decommissioned.
- **NEAR-02:** No image registry in S6. Local `expectedImage` and `docker build` only.
- **NEAR-03:** Per-environment upgrade, not lockstep. When a customer has a non-decommissioned non-PROD, upgrade that first; refuse PROD until it is on the target image (Acme `:s2` lab may be documented exempt). Refuse upgrade without an S6 backup of **that** environment. Rollback = restore last zip + previous `expectedImage`.
- Proof target is a throwaway extra non-PROD or Acme. Strategic Insights laptop data stays disposable. Do not start S7.

Source: Scott 2026-09-10 (S6 execution prompt)

---

## 2026-09-10 — Official S5 is Successful

Status: accepted

Context: Official S5 (Control Plane Productization / Operations Foundation) was substantially implemented, then Retry UI shipped, then Scott completed the owner browser/Docker pass on http://127.0.0.1:52100. Closeout: [[history/S5_closeout]].

Decision:

- Official **S5 is Successful** (2026-09-10). Criteria: laptop fleet operable from the multi-page control plane with honest status, search/filter, Refresh/Relaunch, extra non-PROD, gated decommission, one-PROD enforcement, and continue/resume Retry — owner-accepted in a real browser.
- This did **not** start S6. S6 was authorized later the same day — see [[#2026-09-10 — S6 backup, restore, and upgrade]].
- Display-name edit remains allowed (IMM-03) and is still not implemented. Settings placeholder remains allowed.

Source: Scott 2026-09-10

---

## 2026-09-10 — Map B is the official post-S4 roadmap

Status: accepted

Context: Two S5 definitions sat in [[SaaS-Milestones]] after the 2026-09-09 remap was labeled provisional. Scott resolved IMM-01–04. Briefing: [[wip/archive/Milestone_Map_Conflict_Decision]]. Closeout: [[history/Post_S4_Foundation_Decision_Closeout]].

Decision:

- **Map B + ten-decision overlay** is the official post-S4 path. From S5 onward it supersedes the 2026-09-08 hostname-first map (Map A). Map A remains historical documentation for S0–S4 history and the originally approved S5–S8 Successful lines. Do not rewrite those closeouts.
- Official **S5** = Control Plane Productization / Operations Foundation. Later the same day this became **Successful** — see [[#2026-09-10 — Official S5 is Successful]].
- **VPS cutover** and **commercial launch** are separate. VPS cutover establishes production hosting. Commercial launch = first real external customer operational on that VPS and launch-ready (official S11).
- Laptop/desktop remains development. Current Strategic Insights laptop data remains disposable. Do not build fleet backup merely to protect disposable laptop environments. Backup/recovery is designed around production hosting (official S6).
- **IMM-02:** Retry = continue/resume the existing provisioning attempt. Preserve resources and volumes. Never silently rebuild. A future rebuild is a separate gated action.
- **IMM-03:** Display name may be edited now. Slug, timezone, and admin email stay read-only.
- **IMM-04:** Customer hostname shape is `{slug}.{product-domain}`. The product domain remains unset. Do not invent a domain. Do not implement DNS/TLS yet.
- S5 gap implementation is closed by the Successful ADR above. S6 is authorized separately — see [[#2026-09-10 — S6 backup, restore, and upgrade]].

This supersedes “launch = first customer on the VPS” as the only launch sentence: that event is the VPS cutover; commercial launch is S11. It also supersedes the ten-decision line that display/timezone/email all stay read-only — display name may be edited.

Source: Scott 2026-09-10

---

## 2026-09-09 — Post-S4 ten decisions (launch, laptop, extras)

Status: accepted

Context: Scott answered the high-leverage post-S4 forks. Full text: [[wip/archive/Post_S4_Ten_Decisions]]. Prompt: [[wip/archive/S5_And_Beyond_Cursor_Prompt]].

Decision:

- Strategic Insights laptop data is **test data** until the first customer is provisioned on a VPS. Then data must be persisted and safe. Do not start backup work before that cutover.
- Stay on laptop/desktop until launch; then a dedicated VPS (provider TBD). The control plane stays local until that move. Not Pi-first.
- Operator login is required before the control plane is reachable off localhost. Until then: loopback, no auth.
- Exactly **one PROD** per customer, API-enforced now.
- Extra **non-PROD** environments are operator-productized now (no billing, no hostname). This accelerates the old “S6 extras” line in [[#2026-09-09 — S4 owner decisions (password, form, image, secrets, extras)]].
- Decommission/archive is in-scope before VPS launch. It is not Stop. Never `docker compose down -v`.
- Combined status **Missing** is distinct from Stopped.
- Slug is not editable until DNS. Other customer fields stay read-only until a later answer.
- Sister business remains the second real pilot. Do not build Beauty in this slice.
- **Launch** means the first customer on the VPS.
- Retry continue-vs-rebuild, volume auto-delete (default never), and product domain/hostnames remain unset.

Source: Scott 2026-09-09

---

## 2026-09-09 — S4 Successful: one form provisions a customer pair

Status: accepted

Context: Owner decisions were recorded before coding. The live laptop proof passed for Strategic Insights Consulting, LLC.

Decision: S4 is **Successful**. The control plane writes registry rows and gitignored env files, builds `martial-arts-acquisition:s4` locally, and `compose up`s a generic `docker-compose.provisioned.yml` with an absolute `--env-file` and `-p` project. Same slug resumes; volumes are not deleted. Evidence: [[history/S4_closeout]]. Procedure: [[S4-Provision-Runbook]].

Source: 2026-09-09 implementation

---

## 2026-09-09 — S4 owner decisions (password, form, image, secrets, extras)

Status: accepted

Context: S3 is Successful. Scott answered the five questions that unblock S4 design. This does **not** authorize S4 implementation.

Decision:

- **Bootstrap login.** Every newly generated environment writes `admin` / `setup` and sets `mustChangePassword` on the ADMIN row. First login works; CRM use waits on `/account/password`. `setup` is not a compliant permanent password. Seed still throws if `NUXT_AUTH_PASSWORD` is missing. After they change it, the control plane does not store the new password. Break-glass: CRM ADMIN reset, or one-shot `NUXT_AUTH_RESET_PASSWORD` that restores `setup` **and** forces change again. Do not leave reset on. Do not publish an S5 hostname until that change is done. Existing Acme lab rows stay as they are (`mustChangePassword` false) unless Scott asks to flip them.
- **Provision form (mandatory).** Display name, slug, timezone, admin email. Industry template is Martial Arts (only template). Nothing else is required to hit Provision.
- **Images.** S4 uses a **local Docker build** on the laptop node only. Not Docker Hub. Not GHCR. Record the learning curve; pick a registry when a second machine (Pi / VPS) needs the same image (likely S6).
- **Secrets.** Per-environment `.env` on the node, gitignored, not in Git. Control plane stores references, not copies of live admin passwords or integration tokens.
- **Extra environments.** Default entitlement remains one PROD + one DEV. S4 provisions that pair only — no Add-environment button, no fee. Schema must not hard-code “only two forever.” Timing of extras and decommission is superseded by [[#2026-09-09 — Post-S4 ten decisions (launch, laptop, extras)]].

This supersedes “lab passwords do not force a change” in the S2 product-defaults ADR, for **new** generated environments. It also extends [[#2026-09-09 — Generated lab environments use admin / setup]]: `setup` remains the unwrap key, not the living SaaS password.

Source: Scott 2026-09-09

---

## 2026-09-09 — Generated lab environments use admin / setup

Status: accepted

Context: Scott wanted to log into every generated CRM without hunting per-env placeholders. Existing Acme lab volumes already had hashed `change-me-lab-acme-*-admin` passwords.

Decision:

- Generation path writes `NUXT_AUTH_USERNAME=admin` and `NUXT_AUTH_PASSWORD=setup` (lab env examples and lab Compose default `${NUXT_AUTH_PASSWORD:-setup}`).
- Seed still throws `BOOTSTRAP_PASSWORD_REQUIRED` if the password is missing. It does not invent `setup`.
- Existing lab DBs were one-shot reset with `NUXT_AUTH_RESET_PASSWORD=true`, then the flag returned to `false`. Reset re-hashes every user; do not leave it on.
- First-login force-change and S4 copy rules: [[#2026-09-09 — S4 owner decisions (password, form, image, secrets, extras)]].

Source: Scott 2026-09-09

---

## 2026-09-09 — S3 Successful: laptop control plane observes and relaunches lab-acme

Status: accepted

Context: S3 owner decisions were recorded before coding. The app now exists and the live laptop proof passed.

Decision: S3 is **Successful**. `control_plane/` is a separate Nuxt app on `127.0.0.1:52100` with its own SQLite registry. It lists Acme BJJ PROD/DEV as human headlines, combines container running with `/api/health`, and relaunches via `compose up -d --force-recreate --no-deps app`. No provision. No operator login. Procedure: [[S3-Control-Plane-Runbook]]. Evidence: [[history/S3_closeout]].

Source: 2026-09-09 implementation; Scott confirmed Nuxt, seed-on-setup, port 52100

---

## 2026-09-09 — S3 v1 owner decisions

Status: accepted

Context: S2 is Successful. Scott recorded the four questions that unblock an S3 skeleton. This does **not** authorize S3 implementation.

Decision:

- The control plane lives in **this same GitHub repo** as a second app/folder (e.g. `control_plane/` next to `martial_arts_template/`). Not a new remote. Not inside a customer CRM.
- S3 proof is **laptop-only**.
- First node mechanism: **local Docker** on the operator laptop. No SSH, no agent. Customer CRM containers never receive a Docker socket.
- Health for S3 Successful is **on-demand** (page load / explicit refresh). A 30–60s poll is optional later, not required.

S3 Successful remains: human-readable environments, container running **and** `/api/health`, relaunch without `-v`. Not in S3: create/provision, domains, billing, ThePond replacement.

Source: Scott 2026-09-09; [[wip/archive/SaaS_S0-S8_Discovery_Answers]] S3.2, S3.3, S3.20, S3.28–S3.30

---

## 2026-09-09 — Martial Arts template product defaults (S2 closeout)

Status: accepted

Context: Remaining S2 ASK SCOTT items were answered so the template contract is explicit before S3.

Decision:

- Seed **Adult BJJ** and **Kids BJJ** active; **Striking** and **Wrestling** inactive extras. No Renzo prices. No Kaysville intro timetable (`intro-seed.ts` is a test fixture only).
- Public `/trial` (and the homepage booking card) is **hidden** until ADMIN publishes at least one enabled intro availability rule. Staff Settings still edit the timetable.
- Acquisition Events capability is **on**; no seeded events.
- Compensation stays **off** by default (0 bps). No 50% Scott ledger.
- `allowEarlyTrialOutcomes` defaults **ON**.
- Lab / operator-set ADMIN passwords do **not** force a change on **existing** Acme labs. **Superseded for new generated environments** by [[#2026-09-09 — S4 owner decisions (password, form, image, secrets, extras)]] (`admin` / `setup` + `mustChangePassword`).
- **USD only** through S8.
- **Household** is a Martial Arts template concept, not Platform core.

Source: Scott 2026-09-09; [[wip/archive/SaaS_S0-S8_Discovery_Answers]]

---

## 2026-09-09 — Real Renzo CRM is external evidence, not a SaaS customer

Status: accepted

Context: This repo was copied from work done for Renzo. Scott clarified the project boundary before S3.

Decision:

- The live gym implementation is `C:\Users\Scoy9\Projects\renzo_crm`. It stays separately maintained, hosted, and deployed. Do not add it as a remote, migrate it here, or manage its PROD/DEV/STAGE from this platform.
- Inside `crm_marketing_saas`, the copied code is the **Martial Arts template**. Renzo-specific runtime names may be generalized. This repo does not need backward compatibility with Renzo deploy names.
- “Protect Renzo” means do not touch the external project, Koi-Pi, or `webhosting_renzo_*`. It does not mean freeze copied strings in this repo.
- First intended real pilots: **Strategic Insights** and **Scott’s sister’s business**. Renzo is not a pilot and must not appear as a control-plane customer.
- Historical references (lessons, S2 evidence that used `renzo-acquisition:m10a`, warnings about `webhosting_renzo_*`) stay. Do not rewrite history.

Source: Scott 2026-09-09; [[Home]]; [[Working-Agreement]]

---

## 2026-09-09 — S2 Successful: Docker lab-acme coexistence

Status: accepted

Context: S2 proved a second martial-arts academy can run on the laptop without Renzo production resources.

Decision: S2 is **Successful**. Two Docker environments (`lab-acme-prod`, `lab-acme-dev`) with isolated named volumes, green `/api/health`, persist through recreate without `-v`, distinct ADMIN logins, `setup` rejected. Original proof image was `renzo-acquisition:m10a`. Current operator image is `martial-arts-acquisition:s2`. Procedure: [[S2-Hand-Boot-Checklist]]. Evidence: [[wip/archive/S2_Docker_Coexist_Evidence]].

Source: 2026-09-09 acceptance; later closeout naming

---

## 2026-09-08 — S1 customer environment unit

Status: accepted

Context: S1 discovery questions in [[wip/archive/SaaS_S0-S8_Discovery_Answers]] were resolved. Scott accepted the remaining S1 answers as hard decisions. This records the environment unit so [[Control-Plane]] v1 has a concrete object to list and relaunch.

Decision:

- Durable model: [[Customer-Environment]].
- Exactly one environment with Type `PROD` per Customer (hard invariant). Multiple non-PROD environments are allowed.
- Default entitlement: one PROD + one DEV. Architecture must support additional non-PROD types/names (`DEV-JOHN`, `STAGE`, `UAT`, `TRAINING`, …) from the start. Capability ≠ entitlement. Do not design billing in S1.
- Customer config supplies defaults; environments may set explicit permitted overrides. Later customer-level changes must not silently overwrite those overrides. Sync mechanics are a later milestone.
- Integration credentials are environment-specific by default. PROD secrets do not flow into other environments. Sharing would be a future deliberate capability.
- `/api/health` stays minimal (process availability, readiness, database). Identity, placement, and version live on the control plane. Richer health/diagnostics may be added in S3/S6; this is not a permanent restriction.
- Preserve prior S1 baseline: customer owns branding/business config; environment owns runtime/secrets; independent SQLite + assets; explicit PROD→DEV copy-down only; no silent sync; no implicit DEV→PROD; one application process (initially one container; Docker not a permanent model requirement); stable IDs; changeable slugs/names; per-environment deployed version; Type ≠ display name; no sibling or cross-customer data access; Stop ≠ gated delete; Environment placed on a Hosting Node; node hosts zero or more environments; Pi→VPS portable model.

S1 is **Successful**. Do not begin S2 implementation from this decision.

Source: Scott 2026-09-08; [[wip/archive/SaaS_S0-S8_Discovery_Questions_2026-09-08]]; [[wip/archive/SaaS_S0-S8_Discovery_Answers]]

---

## 2026-09-08 — SaaS launch path is S0–S8 with Successful acceptance

Status: working decision

Context: Scott asked for milestones from the current workspace to a fully launched SaaS, with deliverables named Successful, and decisions made along the way.

Decision: The platform sequence is [[SaaS-Milestones]] S0–S8. **Successful** is the acceptance name. “Launched” is S8: first external martial-arts customer live, sales-led. This map does not authorize implementation. S0, S1, and S2 are Successful. Next implementation milestone is S3, only when Scott asks.

Source: 2026-09-08 conversation; [[SaaS-Milestones]]

---

## 2026-09-08 — This workspace gets its own Git repo, not renzo-crm

Status: accepted

Context: The SaaS tree started as a snapshot/reference of Renzo. Accidental commits or pushes into `renzo-crm` would mix productization work into the live customer implementation. Scott asked to disconnect from `renzo_crm` and create a new repo, sooner rather than later.

Decision: This workspace must have an **independent Git repository and remote**. It must not use remote `renzo-crm` or treat `Projects/renzo_crm` as its origin. Execute before substantial SaaS commits.

Still unresolved when we execute: keep Renzo history, start fresh, or import a shallow snapshot. Do not `git init` at `C:\Users\Scoy9\Projects`. Do not force-push Renzo `working` / `main`.

Executed 2026-09-08: `git init -b main` in `C:\Users\Scoy9\Projects\crm_marketing_saas`. Confirmed no prior `.git`. Fresh history. Root `.gitignore` added so `.env`, sqlite, uploads, backups, and Obsidian local state stay out. Hosted remote: `origin` → https://github.com/Koifish95/crm_marketing_saas.git (`main` pushed).

Task: [[SaaS-ToDo]]

---

## 2026-09-08 — Control plane v1 is a separate app: inventory, health, relaunch

Status: working decision

Context: Scott wants a platform layer above individually containerized CRM environments so he can see which customers have which environments, whether they are up or down, and relaunch them. He is new to this expansion step and accepted the alignment recommendations. CRM fine-tuning will continue in parallel.

Decision:

- A **separate platform control application** sits above customer CRMs. It is not a page inside any customer CRM, including the platform owner's.
- The object it manages is a **customer environment**, not a raw Docker container. A container is how the environment runs.
- **v1 scope** is observe and relaunch only: which customers exist, which environment(s) they have, up/down, restart. Health is both “the container is running” and `GET /api/health` (app + database reachable).
- **Create / provision** of new customer environments is out of v1. Spin up and relaunch are different jobs.
- Restart / relaunch must recreate the process and remount the same durable data. It must not destroy volumes (`down -v`, volume prune, copying sqlite onto a live volume).
- The platform owner's own business still receives a normal customer CRM environment. Control-plane privileges are separate.
- Billing, self-service signup, and a generic multi-tenant rewrite are not part of this decision.
- Where the control plane runs (Pi vs elsewhere) and whether it later absorbs ThePond’s Renzo ship button remain **unresolved**.

Rationale: prove the fleet-operations model with the smallest safe surface. Provisioning requires the customer-environment unit first.

Implications: next decision is the environment composition contract (what must exist to observe and relaunch). Do not implement the control app until Scott asks.

Source: [[Control-Plane]], [[Working-Agreement]], [[wip/archive/SaaS_Project_Alignment_and_Current_Understanding]], [[wip/archive/Control_Plane_v1_and_Working_Agreement_2026-09-08]]

---

## 2026-09-08 — Renzo production and SaaS productization stay separate tracks

Status: working decision

Context: The copied Renzo codebase is evidence and a design partner, not automatically the SaaS architecture. Live academy data already exists on Koi-Pi.

Decision: Keep the Martial Arts template and platform expansion as separate tracks in this vault. Do not convert the external Renzo PRODUCTION into a multi-tenant app. Do not invent answers to Renzo [[Open-Questions]]. Platform work records decisions here; Renzo ADRs stay in [[Decisions]] as historical evidence. Superseded in part by [[#2026-09-09 — Real Renzo CRM is external evidence, not a SaaS customer]].

Source: [[Working-Agreement]], [[wip/archive/SaaS_Project_Alignment_and_Current_Understanding]]
