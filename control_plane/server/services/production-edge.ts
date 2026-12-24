import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { repoRoot } from './docker-relaunch'
import { edgeProxyMode, type HostingNodeKind } from './hosting-node'
import { assertPublicHostname, canHavePublicHostname } from '../../shared/utils/public-hostname'
import { readMarketingSiteEdge, type MarketingSiteEdge } from './marketing-site-edge'

export const CONTROL_PLANE_PORT = 52100
export const EDGE_NGINX_CONTAINER = 'sic-production-edge'

export type EdgeRoute = {
  hostname: string
  hostPort: number
  slug?: string
  productId?: string
}

export type EdgeGeneration = {
  nginxConf: string
  composeLinux: string
  composeDesktop: string
  routes: EdgeRoute[]
  proxyMode: 'host-network' | 'docker-desktop'
}

export type ProductionEdgeDocker = {
  containerRunning: () => boolean
  nginxTest: () => { ok: boolean, output: string }
  nginxReload: () => { ok: boolean, output: string }
}

const defaultProductionEdgeDocker: ProductionEdgeDocker = {
  containerRunning() {
    const inspect = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', EDGE_NGINX_CONTAINER], { encoding: 'utf8' })
    return inspect.status === 0 && inspect.stdout.trim() === 'true'
  },
  nginxTest() {
    const test = spawnSync('docker', ['exec', EDGE_NGINX_CONTAINER, 'nginx', '-t'], { encoding: 'utf8' })
    return { ok: test.status === 0, output: (test.stderr || test.stdout || 'nginx -t failed.').trim() }
  },
  nginxReload() {
    const reload = spawnSync('docker', ['exec', EDGE_NGINX_CONTAINER, 'nginx', '-s', 'reload'], { encoding: 'utf8' })
    return { ok: reload.status === 0, output: (reload.stderr || reload.stdout || 'nginx reload failed.').trim() }
  },
}

let productionEdgeDocker: ProductionEdgeDocker = defaultProductionEdgeDocker

export function setProductionEdgeDockerForTests(docker: ProductionEdgeDocker | null) {
  productionEdgeDocker = docker || defaultProductionEdgeDocker
}

function talksToLiveEdge(edgeDir: string) {
  if (productionEdgeDocker !== defaultProductionEdgeDocker) {
    return true
  }
  return resolve(edgeDir) === resolve(edgeRoot())
}

function shouldValidateNginx(edgeDir: string) {
  return talksToLiveEdge(edgeDir) && productionEdgeDocker.containerRunning()
}

export function edgeRoot(root = repoRoot()) {
  return process.env.EDGE_ROOT?.trim() || join(root, 'deploy', 'edge')
}

export function edgeCertDir(hostname: string, root = edgeRoot()) {
  return join(root, 'certs', assertPublicHostname(hostname))
}

export function hostnameHasCertificate(hostname: string, root = edgeRoot()) {
  const dir = edgeCertDir(hostname, root)
  return existsSync(join(dir, 'fullchain.pem')) && existsSync(join(dir, 'privkey.pem'))
}

export function proxyUpstream(hostPort: number, mode: 'host-network' | 'docker-desktop') {
  if (!Number.isInteger(hostPort) || hostPort < 1) {
    throw new Error(`Edge host port ${hostPort} is invalid.`)
  }
  if (hostPort === CONTROL_PLANE_PORT) {
    throw new Error('Refusing to route public traffic to the Control Plane port.')
  }
  return mode === 'host-network'
    ? `http://127.0.0.1:${hostPort}`
    : `http://host.docker.internal:${hostPort}`
}

function escapeServerName(hostname: string) {
  return assertPublicHostname(hostname)
}

function vhostHttp(route: EdgeRoute, hasCert: boolean) {
  const redirect = hasCert
    ? `    location / {
      return 301 https://$host$request_uri;
    }`
    : `    location / {
      add_header Content-Type text/plain;
      return 503 "TLS certificate is not installed yet for this hostname.\\n";
    }`
  return `  server {
    listen 80;
    server_name ${escapeServerName(route.hostname)};

    location /.well-known/acme-challenge/ {
      root /var/www/acme;
    }

${redirect}
  }`
}

function vhostHttps(route: EdgeRoute, upstream: string) {
  const hostname = escapeServerName(route.hostname)
  return `  server {
    listen 443 ssl;
    http2 on;
    server_name ${hostname};

    ssl_certificate /etc/nginx/certs/${hostname}/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/${hostname}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    location /.well-known/acme-challenge/ {
      root /var/www/acme;
    }

    location / {
      proxy_pass ${upstream};
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $remote_addr;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
    }
  }`
}

function marketingHttp(hostname: string, canonical: string, isCanonical: boolean, hasCert: boolean) {
  const redirect = hasCert
    ? (isCanonical
        ? `    location / {
      return 301 https://$host$request_uri;
    }`
        : `    location / {
      return 301 https://${canonical}$request_uri;
    }`)
    : `    location / {
      add_header Content-Type text/plain;
      return 503 "TLS certificate is not installed yet for this hostname.\\n";
    }`
  return `  server {
    listen 80;
    server_name ${escapeServerName(hostname)};

    location /.well-known/acme-challenge/ {
      root /var/www/acme;
    }

${redirect}
  }`
}

function marketingCanonicalHttps(hostname: string, upstream: string) {
  const name = escapeServerName(hostname)
  return `  server {
    listen 443 ssl;
    http2 on;
    server_name ${name};

    ssl_certificate /etc/nginx/certs/${name}/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/${name}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    location /.well-known/acme-challenge/ {
      root /var/www/acme;
    }

    location / {
      proxy_pass ${upstream};
      proxy_http_version 1.1;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $remote_addr;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $connection_upgrade;
    }
  }`
}

function marketingAliasHttps(hostname: string, canonical: string) {
  const name = escapeServerName(hostname)
  return `  server {
    listen 443 ssl;
    http2 on;
    server_name ${name};

    ssl_certificate /etc/nginx/certs/${name}/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/${name}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    location / {
      return 301 https://${canonical}$request_uri;
    }
  }`
}

export function renderNginxConf(input: {
  routes: readonly EdgeRoute[]
  proxyMode?: 'host-network' | 'docker-desktop'
  hasCertificate?: (hostname: string) => boolean
  marketingSite?: MarketingSiteEdge | null
}) {
  const mode = input.proxyMode || edgeProxyMode()
  const marketingSite = input.marketingSite === undefined ? null : input.marketingSite
  const blocks = [
    `worker_processes auto;
error_log /var/log/nginx/error.log warn;
pid /tmp/nginx.pid;

events {
  worker_connections 1024;
}

http {
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  server_tokens off;
  client_max_body_size 25m;

  map $http_upgrade $connection_upgrade {
    default upgrade;
    '' close;
  }

  server {
    listen 80 default_server;
    server_name _;
    location /.well-known/acme-challenge/ {
      root /var/www/acme;
    }
    location / {
      return 444;
    }
  }

  # Unknown names on 443 (the *.nuxxion.com wildcard sends every name here) must not
  # fall through to the first customer's server block and certificate.
  server {
    listen 443 ssl default_server;
    server_name _;
    ssl_reject_handshake on;
  }`,
  ]

  for (const route of input.routes) {
    if (route.hostPort === CONTROL_PLANE_PORT) {
      throw new Error('Refusing to expose the Control Plane through the production edge.')
    }
    const hasCert = input.hasCertificate?.(route.hostname) ?? false
    const upstream = proxyUpstream(route.hostPort, mode)
    blocks.push(vhostHttp(route, hasCert))
    if (hasCert) {
      blocks.push(vhostHttps(route, upstream))
    }
  }

  if (marketingSite) {
    const customerNames = new Set(input.routes.map(route => route.hostname))
    for (const hostname of marketingSite.hostnames) {
      if (customerNames.has(hostname)) {
        throw new Error(`Hostname ${hostname} is configured as a marketing site name and is also assigned to an environment.`)
      }
    }
    const upstream = proxyUpstream(marketingSite.port, mode)
    for (const hostname of marketingSite.hostnames) {
      const isCanonical = hostname === marketingSite.canonical
      const hasCert = input.hasCertificate?.(hostname) ?? false
      blocks.push(marketingHttp(hostname, marketingSite.canonical, isCanonical, hasCert))
      if (hasCert) {
        blocks.push(isCanonical
          ? marketingCanonicalHttps(hostname, upstream)
          : marketingAliasHttps(hostname, marketingSite.canonical))
      }
    }
  }

  blocks.push('}\n')
  const nginxConf = blocks.join('\n\n')
  if (nginxConf.includes(`:${CONTROL_PLANE_PORT}`) || nginxConf.includes(`127.0.0.1:${CONTROL_PLANE_PORT}`)) {
    throw new Error('Generated nginx must not mention the Control Plane port.')
  }
  return nginxConf
}

export function renderEdgeCompose(mode: 'host-network' | 'docker-desktop') {
  const common = `name: sic-production-edge

# Generated companion files live beside this compose file.
# Control Plane stays loopback-only and is never published here.

services:
  proxy:
    image: nginx:1.27-alpine
    container_name: ${EDGE_NGINX_CONTAINER}
    restart: unless-stopped
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
      - ./certs:/etc/nginx/certs:ro
      - ./acme:/var/www/acme:ro`

  if (mode === 'host-network') {
    return `${common}
    network_mode: host
`
  }

  return `${common}
    ports:
      - "80:80"
      - "443:443"
    extra_hosts:
      - "host.docker.internal:host-gateway"
`
}

export function routesFromEnvironments(rows: readonly {
  type: string
  hostPort: number
  publicHostname?: string | null
  slug?: string
  lifecycleStatus?: string | null
  productInstance?: { productId?: string }
}[]): EdgeRoute[] {
  return rows
    .filter(row => canHavePublicHostname(row.type)
      && row.lifecycleStatus !== 'decommissioned'
      && row.lifecycleStatus !== 'archived'
      && Boolean(row.publicHostname)
      && row.hostPort !== CONTROL_PLANE_PORT)
    .map(row => ({
      hostname: assertPublicHostname(String(row.publicHostname)),
      hostPort: row.hostPort,
      slug: row.slug,
      productId: row.productInstance?.productId,
    }))
    .sort((left, right) => left.hostname.localeCompare(right.hostname))
}

function resolveMarketingSite(input: { marketingSite?: MarketingSiteEdge | null }) {
  return input.marketingSite === undefined ? readMarketingSiteEdge() : input.marketingSite
}

export function generateProductionEdge(input: {
  routes: readonly EdgeRoute[]
  kind?: HostingNodeKind
  edgeDir?: string
  hasCertificate?: (hostname: string) => boolean
  marketingSite?: MarketingSiteEdge | null
}): EdgeGeneration {
  const proxyMode = edgeProxyMode(input.kind)
  const edgeDir = input.edgeDir || edgeRoot()
  const hasCertificate = input.hasCertificate || ((hostname: string) => hostnameHasCertificate(hostname, edgeDir))
  const marketingSite = resolveMarketingSite(input)
  return {
    nginxConf: renderNginxConf({ routes: input.routes, proxyMode, hasCertificate, marketingSite }),
    composeLinux: renderEdgeCompose('host-network'),
    composeDesktop: renderEdgeCompose('docker-desktop'),
    routes: [...input.routes],
    proxyMode,
  }
}

export class NginxConfigTestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NginxConfigTestError'
  }
}

function nginxConfPath(edgeDir: string) {
  return join(edgeDir, 'nginx.conf')
}

export function snapshotNginxConf(edgeDir: string) {
  const path = nginxConfPath(edgeDir)
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}

export function restoreNginxConf(edgeDir: string, previous: string | null) {
  const path = nginxConfPath(edgeDir)
  if (previous === null) {
    if (existsSync(path)) {
      unlinkSync(path)
    }
    return
  }
  writeFileSync(path, previous, 'utf8')
}

export function writeProductionEdge(input: {
  routes: readonly EdgeRoute[]
  kind?: HostingNodeKind
  edgeDir?: string
  hasCertificate?: (hostname: string) => boolean
  marketingSite?: MarketingSiteEdge | null
}) {
  const edgeDir = input.edgeDir || edgeRoot()
  mkdirSync(join(edgeDir, 'certs'), { recursive: true })
  mkdirSync(join(edgeDir, 'acme'), { recursive: true })
  const generated = generateProductionEdge({ ...input, edgeDir })
  const nginxPath = nginxConfPath(edgeDir)
  const previous = snapshotNginxConf(edgeDir)
  writeFileSync(nginxPath, generated.nginxConf, 'utf8')
  writeFileSync(join(edgeDir, 'docker-compose.yml'), generated.composeLinux, 'utf8')
  writeFileSync(join(edgeDir, 'docker-compose.desktop.yml'), generated.composeDesktop, 'utf8')
  if (shouldValidateNginx(edgeDir)) {
    const test = productionEdgeDocker.nginxTest()
    if (!test.ok) {
      restoreNginxConf(edgeDir, previous)
      throw new NginxConfigTestError(test.output || 'nginx -t failed.')
    }
  }
  return { ...generated, edgeDir }
}

export function listCertificateHostnames(root = edgeRoot()) {
  const certs = join(root, 'certs')
  if (!existsSync(certs)) {
    return [] as string[]
  }
  return readdirSync(certs, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && hostnameHasCertificate(entry.name, root))
    .map(entry => entry.name)
}

export function generateSelfSignedCertificate(hostname: string, root = edgeRoot()) {
  const host = assertPublicHostname(hostname)
  const dir = edgeCertDir(host, root)
  mkdirSync(dir, { recursive: true })
  const key = join(dir, 'privkey.pem')
  const cert = join(dir, 'fullchain.pem')
  const result = spawnSync('openssl', [
    'req', '-x509', '-nodes', '-newkey', 'rsa:2048', '-days', '30',
    '-keyout', key,
    '-out', cert,
    '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=DNS:${host}`,
  ], { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'openssl failed to create a self-signed certificate.')
  }
  return { hostname: host, key, cert }
}

export function reloadProductionEdge(edgeDir = edgeRoot()) {
  if (!talksToLiveEdge(edgeDir) || !productionEdgeDocker.containerRunning()) {
    return { reloaded: false, reason: 'edge container is not running' as const }
  }
  const test = productionEdgeDocker.nginxTest()
  if (!test.ok) {
    throw new NginxConfigTestError(test.output || 'nginx -t failed.')
  }
  const reload = productionEdgeDocker.nginxReload()
  if (!reload.ok) {
    throw new Error(reload.output || 'nginx reload failed.')
  }
  void edgeDir
  return { reloaded: true as const }
}

export function readGeneratedNginx(root = edgeRoot()) {
  const path = join(root, 'nginx.conf')
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}
