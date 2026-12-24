import { assertPublicHostname } from '../../shared/utils/public-hostname'

export const CONTROL_PLANE_PORT = 52100
export const MARKETING_SITE_PORT_DEFAULT = 52050
export const CUSTOMER_PORT_MIN = 52200
export const CUSTOMER_PORT_MAX = 52299

export type MarketingSiteEdge = {
  hostnames: string[]
  canonical: string
  port: number
}

export function parseMarketingSiteHostnames(raw: string | undefined) {
  return (raw || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
}

export function marketingSitePort(raw: string | undefined) {
  const value = (raw || '').trim()
  const port = value ? Number(value) : MARKETING_SITE_PORT_DEFAULT
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`MARKETING_SITE_PORT ${value || String(port)} is not a valid TCP port.`)
  }
  if (port === CONTROL_PLANE_PORT) {
    throw new Error('MARKETING_SITE_PORT cannot be the Control Plane port 52100.')
  }
  if (port >= CUSTOMER_PORT_MIN && port <= CUSTOMER_PORT_MAX) {
    throw new Error(`MARKETING_SITE_PORT ${port} is inside the customer range ${CUSTOMER_PORT_MIN}–${CUSTOMER_PORT_MAX}.`)
  }
  return port
}

/** Null when MARKETING_SITE_HOSTNAMES is blank, so the generated nginx file stays unchanged. */
export function readMarketingSiteEdge(env: NodeJS.Dict<string | undefined> = process.env): MarketingSiteEdge | null {
  const listed = parseMarketingSiteHostnames(env.MARKETING_SITE_HOSTNAMES)
  if (listed.length === 0) {
    return null
  }
  const hostnames = listed.map(assertPublicHostname)
  const seen = new Set<string>()
  for (const hostname of hostnames) {
    if (seen.has(hostname)) {
      throw new Error(`MARKETING_SITE_HOSTNAMES lists ${hostname} twice.`)
    }
    seen.add(hostname)
  }
  return {
    hostnames,
    canonical: hostnames[0]!,
    port: marketingSitePort(env.MARKETING_SITE_PORT),
  }
}

export function marketingSiteHostnameSet(env: NodeJS.Dict<string | undefined> = process.env) {
  return new Set(readMarketingSiteEdge(env)?.hostnames ?? [])
}

export function isMarketingSiteHostname(hostname: string, env: NodeJS.Dict<string | undefined> = process.env) {
  const site = readMarketingSiteEdge(env)
  if (!site) {
    return false
  }
  return site.hostnames.includes(assertPublicHostname(hostname))
}
