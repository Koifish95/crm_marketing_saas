---
type: work-return
status: done
id: WO-2026-12-10-customer-2-rehearsal
milestone: none
base_sha: "4ec13a6b2"
implementation_result: operations_and_docs
tests: "No Nuxxion code changed. Website template: dotnet build -c Release 0 warnings 0 errors; generated pages 200 locally; end-to-end keyed lead accepted by rehearsal PROD"
decisions_discovered:
  - "Change the first password immediately after provisioning (default login is live on public HTTPS until then)"
  - "The website half (Pi hosting) is the slow part of onboarding and likely most of the $1,000 setup hours"
durable_docs_updated:
  - docs/12 - new-customer-runbook.md
  - Current-State.md
  - project-state.yaml
---

# Return: customer #2 rehearsal

Closed 2026-12-17 by Claude with Scott, after Scott confirmed the Suspicious digest email arrived.

## Result against the Successful criteria

- **Done.** Rehearsal PROD and DEV were healthy over HTTPS within about 30 s of provisioning. Real test lead (lead 1) emailed Scott at once; Suspicious lead 2 (Wyoming ZIP 82001, `U1`) went out in the 2026-12-11 07:00 America/Denver digest (log `suspicious digest (1) emailed to the admin` at 14:00:39 UTC; `digested_at` set; Scott confirmed receipt 2026-12-17); Spam lead 3 (`S1`) sent nothing. Backup of running PROD `ca345af2…` succeeded in 2 s. DEV stopped 2026-12-10 21:53 UTC; PROD stopped 2026-12-17 14:09 UTC. All four volumes kept (`rehearsal-landscaping-sales-{prod,dev}-{sqlite,assets}`).
- **Website half (Part B).** Reusable template and generator in `WebHosting/SiteTemplate/` (not committed yet). A generated site's form created lead 4 (Real, source `website`, service and ZIP as fields) in rehearsal PROD and emailed Scott. Pi hosting steps written into the generated `HOSTING.md`, not performed.
- **Output.** The onboarding checklist and gaps are promoted into `docs/12 - new-customer-runbook.md` (step 4 timing warning, DEV password or stop, lead screening Save check and recipients, keyed test lead, new 5b Website section, running-PROD backup check).
- **Owner-accepted:** pending Scott's review of the checklist and gap list below.

## Times

| Step | Time |
|---|---|
| Customer account (Control Plane API) | 3 s |
| Sales product instance, PROD + DEV with hostnames and certificates | ~30 s |
| First sign-in, letterhead, offers, screening (Scott, browser) | not recorded |
| Backup of running PROD | 2 s |
| Website generation (settings file → site) | minutes; Pi hosting not timed (not performed) |

## Gaps for Scott to rank

- **G1** Default login on public HTTPS until the first password change. Mitigated by the runbook (do step 4 right after step 3); a code fix would be a one-time password per environment.
- **G2** Lead screening settings that look saved but are not (state, recipients); Test sends nothing with no saved recipients.
- **G3** Intake-key handoff to the website: revealed once on the Control Plane Release tab, tunnel needed.
- **G4** Hosting half: six manual live-Pi steps plus the customer's DNS.
- **G5** No .NET 8 runtime on the workstation (`DOTNET_ROLL_FORWARD=Major`).
- **G6** Top Tier's own site server depends on its start folder (fixed in the template only).
- **G7** Template limits: dark style, one brand color, customer photos required.

## Left for later

- Commit `WebHosting/SiteTemplate/` (WebHosting repo) when Scott asks.
- Rehearsal environments: stopped, not decommissioned. Decommission or Archive & Delete only on Scott's word.
