import { localHostingNodeSpec, type HostingNodeKind } from './hosting-node'
import {
  edgeRoot,
  generateProductionEdge,
  hostnameHasCertificate,
  NginxConfigTestError,
  reloadProductionEdge,
  restoreNginxConf,
  routesFromEnvironments,
  snapshotNginxConf,
  writeProductionEdge,
} from './production-edge'
import { readMarketingSiteEdge } from './marketing-site-edge'
import { autoCertificateEnabled, type CertificateIssuer, type CertificateResult, ensureHostnameCertificate } from './edge-certificate'

export function generateProductionEdgeFilesFromRegistry(
  rows: readonly {
    type: string
    hostPort: number
    publicHostname?: string | null
    slug?: string
    lifecycleStatus?: string | null
    productInstance?: { productId?: string }
  }[],
  input: {
    kind?: HostingNodeKind
    edgeDir?: string
  } = {},
) {
  const routes = routesFromEnvironments(rows)
  const edgeDir = input.edgeDir || edgeRoot()
  const previous = snapshotNginxConf(edgeDir)
  let reloaded = false
  let reason: string | undefined
  try {
    writeProductionEdge({
      routes,
      kind: input.kind,
      edgeDir: input.edgeDir,
    })
  } catch (error) {
    reason = error instanceof Error ? error.message : 'nginx -t failed'
    return {
      ...generateProductionEdge({ routes, kind: input.kind, edgeDir: input.edgeDir }),
      written: false,
      reloaded,
      reason,
    }
  }
  try {
    const reload = reloadProductionEdge(input.edgeDir)
    reloaded = reload.reloaded
    reason = 'reason' in reload ? reload.reason : undefined
  } catch (error) {
    reason = error instanceof Error ? error.message : 'nginx reload failed'
    // writeProductionEdge already passed nginx -t. reloadProductionEdge tests again
    // before signalling nginx. A failure there must put the previous file back so a
    // later edge-container restart cannot load the replacement config.
    if (error instanceof NginxConfigTestError) {
      restoreNginxConf(edgeDir, previous)
      return {
        ...generateProductionEdge({ routes, kind: input.kind, edgeDir: input.edgeDir }),
        written: false,
        reloaded: false,
        reason,
      }
    }
  }
  return {
    ...generateProductionEdge({ routes, kind: input.kind, edgeDir: input.edgeDir }),
    written: true,
    reloaded,
    reason,
  }
}

export type EdgeHostnameResult = {
  hostname: string
  role: 'environment' | 'marketing-canonical' | 'marketing-alias'
  certificate: CertificateResult
}

/**
 * Regenerates the edge file from the registry and marketing-site settings, issues any
 * missing certificate when EDGE_AUTO_CERT is on, then reloads nginx. Relaunches no environment.
 */
export function applyProductionEdge(
  rows: readonly {
    type: string
    hostPort: number
    publicHostname?: string | null
    slug?: string
    lifecycleStatus?: string | null
    productInstance?: { productId?: string }
  }[],
  input: {
    kind?: HostingNodeKind
    edgeDir?: string
    certificate?: boolean
    issuer?: CertificateIssuer
  } = {},
) {
  const edgeDir = input.edgeDir || edgeRoot()
  const kind = input.kind || localHostingNodeSpec().kind
  const marketing = readMarketingSiteEdge()
  const routes = routesFromEnvironments(rows)
  let edge = generateProductionEdgeFilesFromRegistry(rows, { kind, edgeDir })
  if (!edge.written) {
    return {
      written: false,
      reloaded: false,
      reason: edge.reason,
      relaunched: false,
      hostnames: [],
    }
  }

  const wanted: { hostname: string, role: EdgeHostnameResult['role'] }[] = [
    ...routes.map(route => ({ hostname: route.hostname, role: 'environment' as const })),
    ...(marketing
      ? marketing.hostnames.map((hostname, index) => ({
          hostname,
          role: (index === 0 ? 'marketing-canonical' : 'marketing-alias') as EdgeHostnameResult['role'],
        }))
      : []),
  ]

  const hostnames: EdgeHostnameResult[] = []
  const issue = input.certificate ?? autoCertificateEnabled()
  let issuedAny = false
  for (const item of wanted) {
    const certificate: CertificateResult = issue
      ? ensureHostnameCertificate(item.hostname, edgeDir, input.issuer)
      : hostnameHasCertificate(item.hostname, edgeDir)
        ? { status: 'present' }
        : { status: 'skipped', message: 'No certificate is installed and EDGE_AUTO_CERT is off, so this name answers 503.' }
    if (certificate.status === 'issued') {
      issuedAny = true
    }
    hostnames.push({ hostname: item.hostname, role: item.role, certificate })
  }

  if (issuedAny) {
    edge = generateProductionEdgeFilesFromRegistry(rows, { kind, edgeDir })
  }

  return {
    written: edge.written,
    reloaded: edge.reloaded,
    reason: edge.reason,
    relaunched: false,
    hostnames,
  }
}
