import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { certificateAlerts, hasPublicEdge } from '../../server/services/certificate-alerts'
import { operatorAlerts } from '../../shared/utils/fleet'
import { selfSignedCertificate } from '../helpers/certificate'

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
let edgeDir = ''

beforeEach(() => {
  edgeDir = mkdtempSync(join(tmpdir(), 'cert-alerts-'))
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(edgeDir, { recursive: true, force: true })
})

function install(hostname: string, content: string) {
  mkdirSync(join(edgeDir, 'certs', hostname), { recursive: true })
  // Only fullchain.pem: the check must not need the private key.
  writeFileSync(join(edgeDir, 'certs', hostname, 'fullchain.pem'), content)
}

function installExpiring(hostname: string, days: number) {
  install(hostname, selfSignedCertificate(hostname, now + days * DAY).cert)
}

function env(publicHostname: string | null, partial: { type?: string, lifecycleStatus?: string } = {}) {
  return { id: `env-${publicHostname}`, type: 'PROD', lifecycleStatus: 'ready', publicHostname, ...partial }
}

function status(ageDays: number, result: string) {
  writeFileSync(
    join(edgeDir, 'renew-status.txt'),
    `time=${new Date(now - ageDays * DAY).toISOString()}\nresult=${result}\noutput:\nsome text\n`,
  )
}

const check = (rows: ReturnType<typeof env>[] = []) => certificateAlerts(rows, { edgeDir, now, publicEdge: true })

describe('certificate alerts', () => {
  it('is silent for a healthy certificate', () => {
    installExpiring('ok.example.com', 60)
    installExpiring('edge.example.com', 22)
    expect(check([env('ok.example.com'), env('edge.example.com')])).toEqual([])
  })

  it('names the hostname and the date within 21 days of expiry', () => {
    installExpiring('soon.example.com', 20)
    expect(check([env('soon.example.com', { type: 'DEV' })])).toEqual([{
      kind: 'certificate',
      environmentId: 'env-soon.example.com',
      message: `soon.example.com certificate expires on ${day(now + 20 * DAY)}.`,
    }])
  })

  it('raises a stronger alert for expired, missing, and unreadable certificates', () => {
    installExpiring('old.example.com', -2)
    install('broken.example.com', 'not a certificate')
    const alerts = check([env('old.example.com'), env('gone.example.com'), env('broken.example.com'), env('not a hostname')])
    expect(alerts.map(alert => alert.severity)).toEqual(['critical', 'critical', 'critical', 'critical'])
    expect(alerts[0]!.message).toContain(`old.example.com certificate expired on ${day(now - 2 * DAY)}`)
    expect(alerts[1]!.message).toBe('gone.example.com certificate file is missing.')
    expect(alerts[2]!.message).toBe('broken.example.com certificate file is unreadable.')
  })

  it('ignores retired, unpublished, and loopback-only environments', () => {
    expect(check([
      env('a.example.com', { lifecycleStatus: 'archived' }),
      env('b.example.com', { lifecycleStatus: 'decommissioned' }),
      env('c.example.com', { type: 'STAGE' }),
      env(null),
    ])).toEqual([])
  })

  it('raises nothing on a machine without a public edge', () => {
    vi.stubEnv('HOSTING_NODE_NAME', 'laptop')
    vi.stubEnv('HOSTING_NODE_KIND', 'laptop')
    vi.stubEnv('EDGE_ROOT', '')
    status(1, 'failed')
    expect(hasPublicEdge()).toBe(false)
    expect(certificateAlerts([env('gone.example.com')], { edgeDir, now })).toEqual([])
    vi.stubEnv('HOSTING_NODE_KIND', 'vps')
    expect(hasPublicEdge()).toBe(true)
    expect(certificateAlerts([env('gone.example.com')], { edgeDir, now })).toHaveLength(2)
  })

  it('reports a failed or overdue renewal in one line', () => {
    expect(check()).toEqual([])
    status(1, 'ok')
    expect(check()).toEqual([])
    status(1, 'failed')
    expect(check()).toHaveLength(1)
    expect(check()[0]!.message).toMatch(/^Certificate renewal failed on .*Check .*renew-status\.txt/)
    status(4, 'ok')
    expect(check()).toHaveLength(1)
    expect(check()[0]!.message).toContain(`last ran on ${day(now - 4 * DAY)}; it should run every night`)
    status(4, 'failed')
    expect(check()).toHaveLength(1)
    expect(check()[0]!.message).toContain('and failed')
    writeFileSync(join(edgeDir, 'renew-status.txt'), '')
    expect(check()[0]!.message).toContain('status is unreadable')
  })

  it('reaches the Needs attention list', () => {
    const alerts = check([env('gone.example.com')])
    expect(operatorAlerts([], null, alerts)).toEqual(alerts)
  })
})
