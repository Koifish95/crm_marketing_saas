---
type: index
status: current
area: overview
updated: 2026-10-14
aliases:
  - Start
  - Index
  - BOOTSTRAP
tags:
  - moc
  - saas
---

# CRM / Marketing SaaS

Open this `crm_saas_vault/` folder as an Obsidian vault. Scott and Cursor treat it as **the vault**. It is the durable project record. ChatGPT memory and ChatGPT Project sources are **bootstrap/context**, not a parallel system of record.

**Read in this order:**

1. This file
2. [[Working-Agreement]]
3. [[Current-State]]
4. [[SaaS-Milestones]] (status tables only, then the ID you were authorized for)
5. [[SaaS-Decisions]] (newest first) and [[Platform-Architecture]]
6. [[project-state.yaml]]

Then inspect only the code that matters. Do not scan [[wip/_index|wip/]] or [[history/_index|history/]] for “what is true now.”

---

## What this repository is

```text
External renzo_crm (separate repo, host, deploy)
        | lessons / evidence only
        v
crm_marketing_saas
        |
        +-- Shared foundation (`@crm/core`) + Control Plane
        +-- Martial Arts product
        +-- Sales product (C2A + C2B Slice A + B1 + B2 Successful; C2 Successful — CP catalog + crm-sales:c2)
        +-- future products (Beauty later, independently owned)
        +-- Customer instances: Strategic Insights (pilot), sister's business (pilot), then others
```

Real Renzo is **not** a SaaS customer and will not appear on the control plane. Do not manage, provision, or migrate live Renzo from this tree.

Git: this folder is its own repo; `origin` is https://github.com/Koifish95/crm_marketing_saas.git (not `renzo-crm`). Branch: `working`.

---

## Canonical set (live law)

| Note | Responsibility |
|---|---|
| **this file** | Bootstrap / index. Read-first path. |
| [[Working-Agreement]] | Two tracks, ChatGPT ↔ Cursor loop, authorization, vault vs wip |
| [[Current-State]] | What exists now. In-place. Not dated snapshots. |
| [[SaaS-Milestones]] | Live S-track and C-track. Not permission to implement. |
| [[SaaS-Decisions]] | Platform ADR index (newest first) |
| [[ADR-Product-Owned-Domains-Shared-Foundation]] | Current architecture law (products + shared foundation) |
| [[ADR-CRM-Core-Vertical-Architecture]] | Historical Core + vertical ADR (partially superseded) |
| [[Platform-Architecture]] | Platform composition (not Renzo [[Architecture]]) |
| [[project-state.yaml]] | Machine-readable lockfile; update in the same commit as the work |
| [[Work-Order-Protocol]] | Only thing that authorizes Cursor implementation |
| [[SaaS-Open-Questions]] | Unresolved NEAR/DEF |
| [[Conventions]] | How notes are written and promoted |
| [[How-to-Run]] | TL;DR for the VPS Control Plane (`pnpm vps`), plus local dev commands |

Supporting live notes (not a second current-state): [[Customer-Environment]], [[Control-Plane]], [[Hosting-Node-Architecture]], [[Hosting-Node-Bootstrap-Runbook]], [[Production-Edge-Runbook]], [[S2-Hand-Boot-Checklist]], [[S3-Control-Plane-Runbook]], [[S4-Provision-Runbook]], [[S6-Fleet-Runbook]], [[SaaS-ToDo]], [[customers/_index|customers/]], [[customers/Top-Tier-Hauling]], [[Martial-Arts-Customer-1-Sell-Readiness]], [[Customer-1-Production-Deploy-Runbook]], [[Martial-Arts-Product-Boundary]], [[Sales-SIC-Dogfooding-Readiness-Assessment]], [[Product-Workflow-UX-Audit]], [[Product-UX-Overhaul-Return]], [[Product-Release-Update-Lifecycle]].

Customer/staff/operator documentation (derived from this vault + code; **not** a second current-state): `docs/1 - README.md` at the repository root. Owner/operator reading order is the numbered filenames in `docs/`.

---

## Two tracks

| Track | Start here | How we work |
|---|---|---|
| Platform expansion | [[Working-Agreement]] → [[Current-State]] → [[SaaS-Milestones]] → [[Platform-Architecture]] | Decision-first. No implementation without a work order. |
| Martial Arts template | `martial_arts_template/` plus domain evidence below | Evidence-driven. Default: template change. |

Renzo notes at the vault root (`Overview`, `Implementation-State`, `Milestones`, `Decisions`, Koi-Pi, and the rest) are **historical evidence** of the source implementation. Do not rewrite them into platform law. [[Architecture]] is the Renzo/source stack.

---

## Where development stands

Official S-track S0–S6 **Successful**. C1 **code-shipped** (shared foundation). C2A–B2 **Successful**. **C2 Successful** (2026-09-15). Architecture: product-owned domains + shared foundation (**accepted** 2026-09-17). Martial Arts sequential multi-file Asset upload **shipped** (2026-09-17; template work, not a platform milestone). Martial Arts Customer #1 sell-readiness **repository-complete** 2026-09-19, awaiting external blockers ([[Martial-Arts-Customer-1-Sell-Readiness]]). A Nuxxion DigitalOcean VPS is in use for the Control Plane; that is not S7 or S8 Successful. Immediate commercial priority is Top Tier Hauling, Sales CRM, paying $175 / month (two months paid by 2026-12-04) ([[customers/Top-Tier-Hauling]]). A 2026-10-08 UTC live acceptance cleared that host for Top Tier hosting ([[Nuxxion-Production-Acceptance]]). Top Tier is not provisioned. Official S7/S8 remain **not Successful**. C3, Beauty: **not started**. Pre-VPS product quality program **complete**: [[Product-Workflow-UX-Audit]], [[Product-UX-Overhaul-Return]], [[Product-Release-Update-Lifecycle]]. Active work order: [[wip/WO-2026-12-17-sales-ui]] (Sales UI redesign; route map [[Sales-UI]]).

Reach the live Control Plane from Scott’s PC with `pnpm vps` ([[How-to-Run]]). Code reaches the VPS only from GitHub: push, then `pnpm vps deploy`; see [[Current-State#Git and the VPS (2026-10-15)]].

Details: [[Current-State]]. Lockfile: [[project-state.yaml]]. First outreach cockpit: [[Nuxxion-First-Outreach-Playbook]].

---

## ChatGPT bootstrap

At the start of a new ChatGPT conversation, do **not** infer current state from historical Project sources, memory, or old WIP.

Give ChatGPT only:

1. This file (process: vault is truth; ChatGPT is not the record)
2. [[project-state.yaml]]
3. [[Current-State]]
4. [[SaaS-Milestones]] status tables (S-track and C-track) — not historical maps
5. The newest entries in [[SaaS-Decisions]]

Instruction to store in ChatGPT memory: process rules only. **Never** store milestone status, SHAs, or “what exists now.” Re-read the packet when those change.

ChatGPT may draft ADRs and work orders. Scott lands them in git. ChatGPT must not maintain a second Implementation-State.

---

## Cursor bootstrap

Work only in `C:\Users\Scoy9\Projects\crm_marketing_saas` on branch `working`. This is not `renzo-crm`.

Read [[Current-State]] and [[project-state.yaml]]. Follow this Documentation map. Do not scan `wip/` or `history/` as current law.

Before doing anything: `git status`, branch, HEAD. Code is implementation truth. Distinguish TARGET vs IMPLEMENTED. If there is no active work order, summarize understanding and **stop**.

Hard stops: [[Current-State#Hard stops]].

---

## Historical evidence

| Place | Role |
|---|---|
| [[history/_index\|history/]] | Closeouts, superseded maps, dated snapshots |
| [[wip/archive/_index\|wip/archive/]] | Processed prompts and communication |
| Renzo notes at vault root | Source-product evidence |

Do not read those as the live map.

Alignment (evidence, not the map): [[wip/archive/SaaS_Project_Alignment_and_Current_Understanding]].
