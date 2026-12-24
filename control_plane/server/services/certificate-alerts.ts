import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { edgeCertDir, edgeRoot } from './production-edge'
import { localHostingNodeSpec } from './hosting-node'
import { isRetiredLifecycle } from '../../shared/utils/lifecycle'
import { canHavePublicHostname } from '../../shared/utils/public-hostname'
import type { FleetEnvironment, OperatorAlert } from '../../shared/utils/fleet'

const DAY_MS = 24 * 60 * 60 * 1000
/** certbot renews 30 days before expiry, so 21 days left means more than a week of failed renewals. */
export const CERTIFICATE_WARNING_MS = 21 * DAY_MS
export const RENEWAL_STALE_MS = 3 * DAY_MS
/** Written by deploy/edge/renew-certs.sh. */
export const RENEWAL_STATUS_FILE = 'renew-status.txt'

type CertificateEnvironment = Pick<FleetEnvironment, 'id' | 'type' | 'lifecycleStatus' | 'publicHostname'>

/** A VPS always has the public edge; elsewhere an explicit EDGE_ROOT opts in. */
export function hasPublicEdge() {
  return localHostingNodeSpec().kind === 'vps' || Boolean(process.env.EDGE_ROOT?.trim())
}

function isMissingFile(error: unknown) {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

function day(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function hostnameAlert(env: CertificateEnvironment, edgeDir: string, now: number): OperatorAlert | null {
  const critical = (message: string): OperatorAlert => ({
    kind: 'certificate',
    severity: 'critical',
    environmentId: env.id,
    message,
  })
  let expiresAt: number
  try {
    const pem = readFileSync(join(edgeCertDir(String(env.publicHostname), edgeDir), 'fullchain.pem'))
    expiresAt = Date.parse(new X509Certificate(pem).validTo)
  } catch (error) {
    return critical(`${env.publicHostname} certificate file is ${isMissingFile(error) ? 'missing' : 'unreadable'}.`)
  }
  if (!Number.isFinite(expiresAt)) {
    return critical(`${env.publicHostname} certificate file is unreadable.`)
  }
  if (expiresAt <= now) {
    return critical(`${env.publicHostname} certificate expired on ${day(expiresAt)}. Browsers show a warning.`)
  }
  if (expiresAt - now <= CERTIFICATE_WARNING_MS) {
    return {
      kind: 'certificate',
      environmentId: env.id,
      message: `${env.publicHostname} certificate expires on ${day(expiresAt)}.`,
    }
  }
  return null
}

function renewalAlert(edgeDir: string, now: number): OperatorAlert | null {
  const path = join(edgeDir, RENEWAL_STATUS_FILE)
  const check = `Check ${path} on the host.`
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    // No status file: this machine has not run the renewal yet.
    return isMissingFile(error) ? null : { kind: 'certificate', message: `Certificate renewal status is unreadable. ${check}` }
  }
  const time = /^time=(\S+)/m.exec(text)?.[1] || ''
  const result = /^result=(\S+)/m.exec(text)?.[1]
  const ranAt = Date.parse(time)
  if (!Number.isFinite(ranAt) || !result) {
    return { kind: 'certificate', message: `Certificate renewal status is unreadable. ${check}` }
  }
  const failed = result !== 'ok'
  if (now - ranAt > RENEWAL_STALE_MS) {
    return {
      kind: 'certificate',
      message: `Certificate renewal last ran on ${day(ranAt)}${failed ? ' and failed' : ''}; it should run every night. Check /etc/cron.d/sic-hosting-node on the host.`,
    }
  }
  return failed
    ? { kind: 'certificate', message: `Certificate renewal failed on ${day(ranAt)}. ${check}` }
    : null
}

/** Reads the installed fullchain.pem files and the renewal status. No network call, and never a private key. */
export function certificateAlerts(
  environments: readonly CertificateEnvironment[],
  input: { edgeDir?: string, now?: number, publicEdge?: boolean } = {},
): OperatorAlert[] {
  if (!(input.publicEdge ?? hasPublicEdge())) {
    return []
  }
  const edgeDir = input.edgeDir || edgeRoot()
  const now = input.now ?? Date.now()
  return [
    ...environments
      .filter(env => env.publicHostname && canHavePublicHostname(env.type) && !isRetiredLifecycle(env.lifecycleStatus))
      .map(env => hostnameAlert(env, edgeDir, now)),
    renewalAlert(edgeDir, now),
  ].filter(alert => alert !== null)
}
