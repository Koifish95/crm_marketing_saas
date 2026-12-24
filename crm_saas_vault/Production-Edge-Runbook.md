---
type: runbook
status: current
area: operations
updated: 2026-10-14
aliases:
  - Production edge
  - ACME
tags:
  - saas
  - operations
---

# Production-edge runbook

Generated nginx on the hosting node routes public hostnames to Control Plane–provisioned PROD environments. Architecture: [[Hosting-Node-Architecture]]. Bootstrap: [[Hosting-Node-Bootstrap-Runbook]].

`deploy/customer-1/` remains a single-customer example. Live nodes use `deploy/edge/` generated from the registry. Live today: `acme.nuxxion.com` on the Nuxxion VPS (Let’s Encrypt, checked 2026-10-15 UTC, expires 2026-12-24). On the VPS the generated `deploy/edge/nginx.conf` and `deploy/edge/letsencrypt/` show as local changes in Git; that is expected.

---

## Source of truth

PROD environment `public_hostname` in the Control Plane.

Derived:

| Consumer | Value |
|---|---|
| nginx `server_name` | hostname |
| `NUXT_PUBLIC_ORIGIN` | `https://{hostname}` |
| Access URL | `https://{hostname}` |
| `SESSION_COOKIE_SECURE` | `true` |
| `TRUSTED_PROXY_IPS` | `127.0.0.1` |
| `HOST_BIND` | `127.0.0.1` |
| Health URL | still `http://127.0.0.1:{hostPort}/api/health` |

Do not edit nginx `server_name` by hand. Do not keep a second origin field.

---

## Linux VPS path

nginx container: `sic-production-edge`, `network_mode: host`, listens on host :80/:443, `proxy_pass http://127.0.0.1:{hostPort}`. That makes trusted-proxy `127.0.0.1` true.

Apps bind `127.0.0.1:{hostPort}` so they are not a public bypass of TLS.

The Control Plane port `52100` is never a `proxy_pass` target.

---

## Assign a hostname

**Automatic (VPS, 2026-10-16):** with `PUBLIC_BASE_DOMAIN=nuxxion.com` and `EDGE_AUTO_CERT=true` in `/etc/sic/control-plane.env`, provisioning a new PROD assigns `{customer-slug}.nuxxion.com` (or `{customer-slug}-{product}` if taken), and a new DEV `dev-{customer-slug}.nuxxion.com`, and issues the certificates. Names with no server block are refused at the TLS handshake (`default_server` + `ssl_reject_handshake`), so a stray wildcard name never shows another customer's site. The GoDaddy wildcard `*.nuxxion.com` already points at the VPS, so there is no DNS step. Result: operator event `public-hostname`.

**Manual / existing PROD:** PROD environment → Overview → Save hostname. With `EDGE_AUTO_CERT` it also issues the certificate and enables 443 in the same call; the notice says "Certificate issued" or shows the certbot error. A name outside `nuxxion.com` still needs its own DNS record first.

Without `EDGE_AUTO_CERT` (laptop, or by hand):

1. SSH tunnel to the Control Plane.
2. Open the PROD environment → Overview → Save hostname.
3. Control Plane writes `deploy/edge/nginx.conf`, patches the env file, and relaunches the app (same volumes).
4. Create DNS A/AAAA for that hostname to the VPS public IP.
5. Issue a certificate (below).
6. Save hostname again (or relaunch edge) so nginx picks up cert files and enables the 443 server.

Replace `ma-test.strategicinsightsconsulting.net` with a later product domain by saving the new hostname and issuing a new cert. Old origin is rejected by CSRF.

---

## TLS

Repo scripts (HTTP-01):

```bash
sudo EDGE_ROOT=/opt/sic/crm_marketing_saas/deploy/edge \
  /opt/sic/crm_marketing_saas/deploy/edge/issue-cert.sh ma-test.example.com ops@example.com
```

Renewal cron: `/usr/local/sbin/sic-renew-certs` (03:20 UTC) copies PEMs and reloads nginx.

Lab-only self-signed:

```bash
./deploy/edge/generate-self-signed.sh lab.example.com
```

Live Let's Encrypt requires public DNS and a reachable :80. That step is external.

---

## Multi-customer

```text
academy-a.example.com → Martial Arts A PROD host port
academy-b.example.com → Martial Arts B PROD host port
sales-a.example.com   → Sales A PROD host port
```

Each environment keeps its own sqlite volume, assets volume, secrets, and container. Routing is hostname → port, not a shared database.

Decommission regenerates nginx without that hostname. Volumes stay. Never `down -v`.

When `MARKETING_SITE_HOSTNAMES` is set, every regeneration also keeps the Nuxxion marketing-site server blocks. The first name is canonical and proxies to `MARKETING_SITE_PORT` (default 52050). Every other listed name redirects with 301 to `https://{canonical}` and keeps the path and query. The site's HTTPS block sends HSTS without `includeSubDomains`. A blank hostname list leaves the generated file identical to the customer-only file. `POST http://127.0.0.1:52100/api/production-edge/sync` regenerates the file, issues any missing certificate when `EDGE_AUTO_CERT` is on, reloads nginx, and relaunches no environment. The site itself is put live with `pnpm vps site-deploy` ([[How-to-Run#Put the Nuxxion site live]]). It is not live yet.
