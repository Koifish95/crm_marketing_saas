# New customer runbook

Audience: SIC operator taking a **signed** customer from nothing to handoff.

Architecture: [Platform](4 - platform.md). Commands: [Operator guide](11 - sic-operator-guide.md). Stop list: [Safety](10 - safety.md).

The Nuxxion DigitalOcean VPS already exists and passed the 2026-10-08 hosting gate on the Acme test customer (READY FOR TOP TIER). Official S7/S8 are **not Successful**. Named customer history lives in the vault, not in this runbook: [customers](../crm_saas_vault/customers/_index.md). Top Tier Hauling: [Top Tier Hauling](../crm_saas_vault/customers/Top-Tier-Hauling.md).

---

## Checklist

### 0. Commercial (external)

- [ ] Signed customer; you know legal name, timezone, admin email, which **product** (Martial Arts and/or Sales)
- [ ] You are **not** treating the original gym implementation as this customer
- [ ] Slug is not reserved (`lab-acme`, `renzo`, `martial-arts`, `webhosting*`)

### 1. Hosting node

**Linux VPS (default for real customers; not official S7):**

- [ ] Use the existing Nuxxion node. Do not treat “buy a VPS” as the next step
- [ ] `pnpm vps status` (repo root) says the Control Plane is UP; if not, `pnpm vps start`
- [ ] `pnpm vps tunnel` and http://localhost:52100 opens

**Laptop lab (testing only):** `cd control_plane && pnpm dev`, http://127.0.0.1:52100. Close any VPS tunnel first; both use port 52100.

- [ ] Hosting node: Nuxxion VPS was bootstrapped with `deploy/hosting-node/bootstrap.sh` (done once)
- [ ] UFW: 22/80/443 open; 52100 closed to the world

### 2. Customer Account

- [ ] Control Plane → Customers → **New customer**
- [ ] Display name, slug, timezone, admin email
- [ ] Account exists with **zero** environments

### 3. Product Instance → PROD + DEV

- [ ] Customer workspace → **Add product instance** (Martial Arts and/or Sales)
- [ ] Status moves provisioning → ready
- [ ] Both environments **healthy** (container + `/api/health`)
- [ ] Record expected image, `releaseId`, `schemaVersion`
- [ ] If Failed: read `provision_error`, **Retry** (same volumes). Do not `down -v`

### 4. Initial administrator

Do this **right after step 3**. Until someone changes it, a new PROD and DEV accept the default login on their public HTTPS address, and whoever signs in first sets the password (rehearsal 2026-12-10, gap G1). Steps 2–3 take under a minute through the Control Plane.

- [ ] Capture initial username/password from the **one-time** API response or sidecar (gitignored)
- [ ] Sign in on PROD, complete forced password change
- [ ] Confirm Dashboard loads
- [ ] Create a second Admin if the contract says so
- [ ] Do not leave the development password in use
- [ ] DEV: change its password too, or **stop DEV** if the customer will not use it

### 5. Product configuration (customer Admin or you on their behalf)

**Martial Arts**

- [ ] Intro schedule matches the academy
- [ ] Catalog offerings exist (**Convert is blocked if empty**)
- [ ] Programs/sources/lost reasons reviewed
- [ ] Optional: CSV import via Admin API (no staff import screen)
- [ ] `/trial` loads

**Sales** (if this instance is Sales)

- [ ] Letterhead
- [ ] Offers/prices
- [ ] Public intake left **off** unless they asked for `/inquire`
- [ ] Settings → Lead screening: service area (ZIP prefixes **and** state) and **Who gets lead emails**. Press **Save** and reload the page to confirm both stuck; in the rehearsal neither was saved the first time (G2). **Test** sends only to saved recipients
- [ ] With no recipients saved, lead emails go to the account's admin email
- [ ] One keyed test lead to **this customer's** environment only (never Top Tier's): a Real one emails at once; Suspicious ones wait for the 07:00 America/Denver digest; Spam sends nothing

### 5b. Website (website + Sales package)

Template and generator: `WebHosting/SiteTemplate/` (README there). Proven end to end on 2026-12-10 with a pretend customer: generated site → keyed intake → Real lead → admin email.

- [ ] Collect: business name, phone, email, city/area, services, brand color, photos, owner bio (and video, optional), the domain and who controls its DNS
- [ ] Fill a settings file (copy `examples/rehearsal-landscaping.json`), run `python -I SiteTemplate/new_site.py <settings.json> <NewFolder>`; preview locally (`DOTNET_ROLL_FORWARD=Major` if only a newer .NET is installed)
- [ ] The site's quote form needs this customer's **lead intake key** (`LEAD_INTAKE_KEY`), shown once on the Control Plane Release tab. It goes only into the site's environment file on the host, never into git, notes or chat (G3)
- [ ] Hosting: follow the generated `HOSTING.md` (DNS, origin certificate, CI workflow, Compose service, nginx server block, deploy). These are **live Koi-Pi changes**: follow `WebHosting/AGENTS.md`, get Scott's go-ahead, `nginx -t` before reload, `--no-deps`. This half is the slow part of onboarding (G4)
- [ ] After go-live: one test quote through the live form (to this customer only), then confirm it in their Nuxxion

### 6. Hostname (PROD and DEV)

Shape: PROD `{slug}.nuxxion.com`, DEV `dev-{slug}.nuxxion.com`. On the VPS, provisioning assigns both and issues their certificates (`PUBLIC_BASE_DOMAIN`, `EDGE_AUTO_CERT`); the `*.nuxxion.com` wildcard covers DNS. Manual path (other domains): Save hostname, DNS A record to the VPS, Save again if the certificate failed.

- [ ] Hostnames shown on each environment's Overview
- [ ] `https://{hostname}/api/health` from outside the VPS
- [ ] Login over HTTPS; cookie is `Secure`; a foreign `Origin` is rejected

### 7. Backup verification

- [ ] A backup of the running PROD succeeds (Control Plane → Backup; about 2 s in the rehearsal)

- [ ] `/etc/sic/offhost.env` sets `SIC_OFFHOST_DEST` to a directory that is **not** on the VPS disk
- [ ] `/usr/local/sbin/sic-offhost-backup` exits 0 and `/var/lib/sic/backups/offhost-status.txt` starts with a timestamp and `OK`
- [ ] Control Plane no longer shows “no recorded off-host backup copy” for that PROD
- [ ] Do **not** restore that zip over PROD unless a second copy exists

Add Product still creates DEV. Stop DEV if the customer will not use it. A normal academy does not need it.

### 8. Handoff to the customer

- [ ] Staff URL
- [ ] Admin username (password already changed by them or given out of band once)
- [ ] Pointer to [Martial Arts user](6 - martial-arts-user-guide.md) / [Sales user](8 - sales-user-guide.md) and [Customer administrator](9 - customer-administrator-guide.md)
- [ ] How to reach SIC (commercial; not invented here)
- [ ] Confirm they understand Joined ≠ gym billing (Martial Arts) or Won ≠ auto-provision (Sales)

### 9. SIC hygiene

- [ ] Sidecar password file not sitting in chat logs
- [ ] Control Plane registry backup (`POST /api/control-plane/backup`)
- [ ] Dashboard Needs attention is clean

---

## After cancellation (offboarding)

See vault [import/export/offboarding](../crm_saas_vault/Customer-1-Import-Export-Runbook.md):

1. Export JSON + CSV (Martial Arts Admin APIs) / Sales export as agreed  
2. Control Plane Backup + off-host copy  
3. **Decommission** if you may still need the volumes  
4. **Archive & Delete** only when you intend to destroy that environment’s live sqlite/assets — Control Plane row stays, backup stays  
5. Never `compose down -v` on a shared host, never prune
