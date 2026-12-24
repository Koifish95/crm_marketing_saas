---
type: runbook
status: current
area: operations
updated: 2026-12-24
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

Renewal cron: `/usr/local/sbin/sic-renew-certs` (03:20 UTC) renews, copies the valid PEMs, and reloads nginx if `nginx -t` passes. When a step fails it still does the rest, then exits 1. Every run writes `deploy/edge/renew-status.txt`: time, `result=ok` or `result=failed`, and the last lines of output, with keys and email addresses removed. The updated script reaches the VPS with the next `pnpm vps deploy`.

### Test a renewal safely

The dry run uses the Let's Encrypt staging service. It installs nothing, does not touch nginx or the status file, and does not count against the production rate limits. The edge container must be up, because it answers the challenge on :80.

```bash
EDGE=/opt/sic/crm_marketing_saas/deploy/edge
sudo docker run --rm \
  -v "$EDGE/acme:/var/www/acme" \
  -v "$EDGE/letsencrypt:/etc/letsencrypt" \
  certbot/certbot renew --dry-run --webroot -w /var/www/acme --non-interactive
```

When the dry run passes, run the real job and read its result:

```bash
sudo EDGE_ROOT=$EDGE /usr/local/sbin/sic-renew-certs; cat $EDGE/renew-status.txt
```

### Certificate alerts

The Control Plane dashboard lists these under Needs attention. It reads `deploy/edge/certs/{hostname}/fullchain.pem` and the status file on the host. It makes no network call and reads no private key. Only a machine with a public edge (`HOSTING_NODE_KIND=vps`, or `EDGE_ROOT` set) raises them. Archived and decommissioned environments never do.

| Alert | Meaning | Do |
|---|---|---|
| `{hostname} certificate expires on {date}` | 21 days or less left. Certbot renews at 30 days, so renewal has been failing for over a week | Read the status file, then do the dry run |
| urgent: `certificate expired on {date}` | Browsers already warn visitors | Fix the cause the dry run shows, then run the real job |
| urgent: `certificate file is missing` | No certificate is installed, so the site has no HTTPS | Save hostname again, or run `issue-cert.sh` and then Save hostname |
| urgent: `certificate file is unreadable` | `fullchain.pem` is damaged or cannot be opened | Run the real job, which copies it again from `letsencrypt/live/` |
| `Certificate renewal failed on {date}` | The last nightly run had an error. Sites keep the certificates they have | Read the status file. For a hostname that is retired for good, remove its renewal with `certbot delete --cert-name {hostname}`, using the same two mounts |
| `Certificate renewal last ran on {date}` | No run for more than 3 days | Check `/etc/cron.d/sic-hosting-node`, `systemctl status cron`, and free disk |
| `Certificate renewal status is unreadable` | The status file is damaged | Run the real job, which writes it again |

A machine that has never run the updated script has no status file and raises no renewal alert.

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

When `MARKETING_SITE_HOSTNAMES` is set, every regeneration also keeps the Nuxxion marketing-site server blocks. The first name is canonical and proxies to `MARKETING_SITE_PORT` (default 52050). Every other listed name redirects with 301 to `https://{canonical}` and keeps the path and query. The site's HTTPS block sends HSTS without `includeSubDomains`. A blank hostname list leaves the generated file identical to the customer-only file. `POST http://127.0.0.1:52100/api/production-edge/sync` is loopback-only, even when a remote Control Plane token is configured. It regenerates the file, issues any missing certificate when `EDGE_AUTO_CERT` is on, reloads nginx, and relaunches no environment. The site itself is put live with `pnpm vps site-deploy` ([[How-to-Run#Put the Nuxxion site live]]). It is not live yet.
