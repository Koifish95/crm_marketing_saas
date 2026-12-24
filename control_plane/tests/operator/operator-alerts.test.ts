import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { operatorAlertEmails, operatorAlertProblems } from '../../server/database/schema'
import { environmentsInOperation, OPERATION_SETTLE_MS, trackEnvironmentOperation } from '../../server/services/environment-operations'
import { FleetBackupError } from '../../server/services/fleet-backup'
import { nightlyOffhostAlert } from '../../server/services/offhost-status'
import { lasted, needsAttentionAlerts, operatorAlertingStatus, runAlertCheck, type AlertCheckDeps } from '../../server/services/operator-alerts'
import { operatorEmailConfig, sendOperatorEmail, sendOperatorTestEmail, type OperatorEmail } from '../../server/services/operator-email'
import { probePublicAddress, type PublicAddressProbe } from '../../server/services/public-address'
import type { FleetEnvironment, OperatorAlert } from '../../shared/utils/fleet'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const START = Date.parse('2026-12-20T03:00:00.000Z')
const KEY = 're_secret_123'
const ON = { OPERATOR_ALERT_EMAIL: 'ops@example.com', RESEND_API_KEY: KEY }

function environment(partial: Partial<FleetEnvironment> = {}): FleetEnvironment {
  return {
    id: 'env-prod',
    status: 'healthy',
    headline: 'Acme BJJ · PROD',
    type: 'PROD',
    displayName: 'PROD',
    slug: 'acme-prod',
    containerName: 'acme-prod-app',
    composeFile: 'docker-compose.provisioned.yml',
    envFileLocal: 'x.env',
    envFileExample: 'x.env',
    healthUrl: 'http://127.0.0.1:52200/api/health',
    accessUrl: 'https://acme.example.com',
    publicHostname: 'acme.example.com',
    lifecycleStatus: 'ready',
    expectedImage: 'app:s4',
    sqliteVolume: 'a',
    assetsVolume: 'b',
    isolationMarker: 'c',
    runtime: 'running',
    healthOk: true,
    lastBackup: { id: 'b1', createdAt: new Date(START).toISOString(), bytes: 1, zipPath: '/srv/x.zip', offhostPath: 'dr:x' },
    customer: { id: 'cust', slug: 'acme', displayName: 'Acme BJJ', timezone: 'UTC', adminEmail: 'owner@acme.example' },
    productInstance: { id: 'pi', productId: 'martial-arts', displayName: 'Martial Arts', slug: 'martial-arts' },
    node: { id: 'n', name: 'vps-1', kind: 'vps', driver: 'local-docker' },
    ...partial,
  }
}

const down = { status: 'unhealthy' as const, healthOk: false, healthError: 'HTTP 500' }

let root = ''
let url = ''
let connection: ReturnType<typeof createDb>
let clock = START
let environments: FleetEnvironment[] = []
let busy = new Set<string>()
let publicProbe: PublicAddressProbe = { ok: true }
let certificates: OperatorAlert[] = []
let disk = { warning: null as string | null, low: false }
let mailWorks = true
/** The service takes the email, but the Control Plane never hears back. */
let answerLost = false
let env: Record<string, string> = ON
let mails: OperatorEmail[] = []
let keys: string[] = []
let deliveredAt = new Map<string, number>()
const statusDir = () => join(root, 'status')

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'cp-alerts-'))
  mkdirSync(statusDir())
  url = `file:${join(root, 'cp.sqlite').replaceAll('\\', '/')}`
  await migrateDatabase(url)
  connection = createDb(url)
  clock = START
  environments = [environment()]
  busy = new Set()
  publicProbe = { ok: true }
  certificates = []
  disk = { warning: null, low: false }
  mailWorks = true
  answerLost = false
  env = ON
  mails = []
  keys = []
  deliveredAt = new Map()
  vi.stubGlobal('fetch', () => {
    throw new Error('No test may use the network.')
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  nightly('OK dr:x')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  connection.client.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {
    // Windows can hold the sqlite file for a moment.
  }
})

function nightly(result: string, at = clock) {
  writeFileSync(join(statusDir(), 'offhost-status.txt'), `${new Date(at).toISOString()} ${result}\n`)
}

function deps(): AlertCheckDeps {
  return {
    now: () => clock,
    observe: async () => environments,
    probePublic: async () => publicProbe,
    certificates: () => certificates,
    nightlyOffhost: (rows, now) => nightlyOffhostAlert(rows, { statusDir: statusDir(), now, nightlyJob: true }),
    disk: async () => disk,
    inOperation: () => busy,
    env,
    send: async (email, _config, { idempotencyKey }) => {
      if (!mailWorks) {
        return { sent: false, reason: 'the email service answered 500' }
      }
      // Like the real service: one delivery per key, which it remembers for 24 hours.
      if (clock - (deliveredAt.get(idempotencyKey) ?? -Infinity) >= 24 * HOUR) {
        deliveredAt.set(idempotencyKey, clock)
        keys.push(idempotencyKey)
        mails.push(email)
      }
      return answerLost ? { sent: false, reason: 'no answer' } : { sent: true }
    },
  }
}

const check = () => runAlertCheck(connection.db, deps())
const later = (ms = 5 * MINUTE) => {
  clock += ms
  return check()
}
const subjects = () => mails.map(mail => mail.subject)

/** Keeps the nightly copy and the backup fresh while the clock moves by days. */
async function days(count: number, stepHours = 1) {
  for (let hour = 0; hour < count * 24; hour += stepHours) {
    clock += stepHours * HOUR
    nightly('OK dr:x')
    await check()
  }
}

describe('operator alert emails', () => {
  it('sends nothing for one failed check', async () => {
    environments = [environment(down)]
    await check()
    environments = [environment()]
    await later()
    environments = [environment(down)]
    await later()
    expect(mails).toEqual([])
  })

  it('emails an outage at the second failed check, once, and its recovery with how long it lasted', async () => {
    environments = [environment(down)]
    await check()
    await later()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down'])
    expect(mails[0]!.text).toContain('Since: 2026-12-20 03:00 UTC')
    expect(mails[0]!.text).toContain('health check answered HTTP 500')
    expect(mails[0]!.text).toContain('Look at first: Open this environment')
    environments = [environment()]
    await later()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down', 'Fixed: Acme BJJ site down'])
    expect(mails[1]!.text).toContain('It lasted 15 minutes.')
  })

  it('does not count two failures that are far apart as two in a row', async () => {
    environments = [environment(down)]
    await check()
    await later(HOUR)
    expect(mails).toEqual([])
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down'])
  })

  it('sends one reminder for each 24 hours', async () => {
    environments = [environment(down)]
    await check()
    await later()
    await days(2)
    expect(subjects()).toEqual(['Acme BJJ site down', 'Still: Acme BJJ site down', 'Still: Acme BJJ site down'])
    expect(mails[1]!.text).toContain('(24 hours)')
    expect(mails[2]!.text).toContain('(2 days)')
  })

  it('keeps an open problem over a restart, without a second email', async () => {
    environments = [environment(down)]
    await check()
    connection.client.close()
    connection = createDb(url)
    await later()
    expect(mails).toHaveLength(1)
    connection.client.close()
    connection = createDb(url)
    await later()
    expect(mails).toHaveLength(1)
    environments = [environment()]
    await later()
    expect(subjects()[1]).toBe('Fixed: Acme BJJ site down')
  })

  it('emails a public address that does not answer, as the same outage when the app then goes down too', async () => {
    publicProbe = { ok: false, saw: 'HTTP 502' }
    await check()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site not reachable'])
    expect(mails[0]!.text).toContain('did not answer over HTTPS: HTTP 502')
    // The page says the same as the email.
    expect((await needsAttentionAlerts(connection.db, environments)).alerts.map(alert => alert.kind)).toContain('outage')
    environments = [environment(down)]
    await later()
    await later()
    expect(mails).toHaveLength(1)
  })

  it('raises nothing while an operation runs, and counts again from zero after it', async () => {
    environments = [environment(down)]
    await check()
    busy = new Set(['env-prod'])
    await later()
    await later()
    busy = new Set()
    await later()
    expect(mails).toEqual([])
    await later()
    expect(mails).toHaveLength(1)
    // An announced outage waits for the operation instead of ending or reminding.
    busy = new Set(['env-prod'])
    environments = [environment()]
    await later(25 * MINUTE)
    expect(mails).toHaveLength(1)
    busy = new Set()
    await later()
    expect(subjects()[1]).toBe('Fixed: Acme BJJ site down')
  })

  it('holds a queued email and the nightly result until the operation is over', async () => {
    environments = [environment(down)]
    await check()
    mailWorks = false
    await later()
    mailWorks = true
    busy = new Set(['env-prod'])
    nightly('UPLOAD_FAILED')
    await later()
    expect(mails).toEqual([])
    busy = new Set()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down', 'Nightly off-host copy failed'])
  })

  it('ignores an operation that starts while the check is running', async () => {
    environments = [environment({ lastBackup: null })]
    let calls = 0
    await runAlertCheck(connection.db, { ...deps(), inOperation: () => new Set(calls++ ? ['env-prod'] : []) })
    expect(mails).toEqual([])
  })

  it('raises nothing for a stopped environment when Docker does not answer or the container is gone', async () => {
    const operatorStoppedAt = new Date(START).toISOString()
    for (const status of ['unknown', 'missing'] as const) {
      environments = [environment({ status, runtime: status, healthOk: false, operatorStoppedAt })]
      await later()
      await later()
      expect(mails).toEqual([])
      expect((await needsAttentionAlerts(connection.db, environments)).alerts).toEqual([])
    }
    // An app that answers is not stopped any more, so its next outage counts.
    environments = [environment({ status: 'unhealthy', healthOk: false, operatorStoppedAt })]
    await later()
    await later()
    expect(mails).toHaveLength(1)
  })

  it('raises nothing for stopped, retired, provisioning, inactive or DEV environments', async () => {
    const bad = { ...down, lastBackup: null }
    environments = [
      environment({ ...bad, id: 'a', status: 'stopped', operatorStoppedAt: new Date(START).toISOString() }),
      environment({ ...bad, id: 'b', lifecycleStatus: 'archived' }),
      environment({ ...bad, id: 'c', lifecycleStatus: 'decommissioned' }),
      environment({ ...bad, id: 'd', lifecycleStatus: 'provisioning' }),
      environment({ ...bad, id: 'e', type: 'DEV' }),
      environment({ ...bad, id: 'f', customer: { ...environment().customer, status: 'inactive' } }),
    ]
    await check()
    await later()
    expect(mails).toEqual([])
  })

  it('emails a container that stopped by itself, and keeps an open outage open when it exits', async () => {
    environments = [environment({ status: 'stopped', runtime: 'stopped' })]
    await check()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down'])
    expect(mails[0]!.text).toContain('it was not stopped from the Control Plane')
    environments = [environment(down)]
    await later()
    environments = [environment({ status: 'stopped', runtime: 'stopped' })]
    await later()
    expect(mails).toHaveLength(1)
  })

  it('emails a failed Control Plane backup and its recovery', async () => {
    environments = [environment({ backupFailedAt: new Date(START).toISOString() })]
    await check()
    environments = [environment()]
    await later()
    expect(subjects()).toEqual(['Acme BJJ backup failed', 'Fixed: Acme BJJ backup failed'])
    expect(mails[0]!.text).toContain('The Control Plane backup failed at 2026-12-20 03:00 UTC. The last good one is from')
  })

  it('says so when a problem ends because the operator stopped the environment', async () => {
    environments = [environment(down)]
    await check()
    await later()
    environments = [environment({ status: 'stopped', operatorStoppedAt: new Date(clock).toISOString() })]
    await later()
    expect(subjects()[1]).toBe('No longer checked: Acme BJJ site down')
    expect(mails[1]!.text).not.toContain('Fixed')
  })

  it('emails a missing backup, a certificate problem and low disk at the first check, in one email', async () => {
    environments = [environment({ lastBackup: null }), environment({ id: 'dev', type: 'DEV', status: 'unhealthy' })]
    certificates = [{ kind: 'certificate', environmentId: 'env-prod', message: 'acme.example.com certificate expires on 2026-12-30.' }]
    disk = { warning: 'Control Plane host free disk is 9%.', low: true }
    await check()
    expect(subjects()).toEqual(['Acme BJJ has no backup and 2 more'])
    expect(mails[0]!.text).toContain('The certificate expires on 2026-12-30.')
    expect(mails[0]!.text).toContain('free disk is 9%')
  })

  it('emails a failed app backup without its raw text', async () => {
    environments = [environment({ healthWarnings: ['Backup failed: EACCES /srv/secret 10.0.0.4'] })]
    await check()
    expect(subjects()).toEqual(['Acme BJJ backup failed'])
    expect(mails[0]!.text).not.toMatch(/EACCES|\/srv|10\.0\.0\.4/)
  })

  it('emails a failed off-host copy and its recovery', async () => {
    nightly('UPLOAD_FAILED dr:secret-folder/20261220')
    await check()
    await later()
    expect(subjects()).toEqual(['Nightly off-host copy failed'])
    expect(mails[0]!.text).toContain('the upload failed')
    expect(mails[0]!.text).not.toContain('secret-folder')
    nightly('OK dr:x')
    await later()
    expect(subjects()[1]).toBe('Fixed: Nightly off-host copy failed')
  })

  it('counts an off-host copy older than 26 hours as failed', async () => {
    await later(26 * HOUR)
    expect(mails).toEqual([])
    await later()
    expect(subjects()).toEqual(['Nightly off-host copy failed'])
    expect(mails[0]!.text).toContain('more than 26 hours ago')
  })

  it('tries a failed send again, and still reports an outage that ended before it got out', async () => {
    mailWorks = false
    environments = [environment(down)]
    await check()
    await later()
    expect((await operatorAlertingStatus(connection.db, { now: clock, env })).lastSendError).toBe('the email service answered 500')
    mailWorks = true
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down'])
    expect((await operatorAlertingStatus(connection.db, { now: clock, env })).lastSendError).toBeNull()

    environments = [environment()]
    mailWorks = false
    await later()
    mailWorks = true
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down', 'Fixed: Acme BJJ site down'])
    expect(await connection.db.select().from(operatorAlertProblems)).toEqual([])

    mailWorks = false
    environments = [environment(down)]
    await later()
    await later()
    environments = [environment()]
    await later()
    mailWorks = true
    await later()
    expect(subjects().slice(2)).toEqual(['Acme BJJ site down', 'Fixed: Acme BJJ site down'])
  })

  it('delivers news once when the answer was lost and the problems changed before the retry', async () => {
    environments = [environment({ lastBackup: null })]
    answerLost = true
    await check()
    expect(subjects()).toEqual(['Acme BJJ has no backup'])
    // A restart, a changed detail and one more problem: the stored email is retried as it was.
    connection.client.close()
    connection = createDb(url)
    environments = [environment({ backupFailedAt: new Date(clock).toISOString(), lastBackup: null })]
    disk = { warning: 'Control Plane host free disk is 9%.', low: true }
    answerLost = false
    await later()
    await later()
    expect(subjects()).toEqual(['Acme BJJ has no backup', 'Low disk space on the server'])
    expect(await connection.db.select().from(operatorAlertEmails)).toEqual([])
  })

  it('does not repeat a recovery whose answer was lost', async () => {
    environments = [environment({ lastBackup: null })]
    await check()
    environments = [environment()]
    answerLost = true
    await later()
    answerLost = false
    await later()
    await later()
    expect(subjects()).toEqual(['Acme BJJ has no backup', 'Fixed: Acme BJJ has no backup'])
    expect(await connection.db.select().from(operatorAlertProblems)).toEqual([])
  })

  it('never sends the same email again once the service has forgotten its key', async () => {
    environments = [environment(down)]
    answerLost = true
    await check()
    await later()
    expect(subjects()).toEqual(['Acme BJJ site down'])
    // Nobody hears back for more than a day. The outage goes on, so the next email is the daily reminder.
    await days(1)
    answerLost = false
    await days(1)
    expect(subjects()).toEqual(['Acme BJJ site down', 'Still: Acme BJJ site down'])
    expect(new Set(keys).size).toBe(2)

    // An end whose email may have arrived is told once more, and says so.
    answerLost = true
    environments = [environment()]
    nightly('OK dr:x')
    await later()
    await days(1)
    answerLost = false
    await days(1)
    expect(subjects().slice(2)).toEqual(['Fixed: Acme BJJ site down', 'Fixed: Acme BJJ site down'])
    expect(mails[2]!.text).not.toContain('may already have reached you')
    expect(mails[3]!.text).toContain('An earlier email about this may already have reached you.')
    expect(await connection.db.select().from(operatorAlertProblems)).toEqual([])
    expect(await connection.db.select().from(operatorAlertEmails)).toEqual([])
  })

  it('writes a new email after the service refused one, and uses a new key for a new recipient', async () => {
    environments = [environment({ lastBackup: null })]
    await runAlertCheck(connection.db, { ...deps(), send: async () => ({ sent: false, reason: 'the email service answered 422', rejected: true }) })
    expect(await connection.db.select().from(operatorAlertEmails)).toEqual([])
    answerLost = true
    await later()
    answerLost = false
    env = { ...ON, OPERATOR_ALERT_EMAIL: 'other@example.com' }
    await later()
    expect(subjects()).toEqual(['Acme BJJ has no backup', 'Acme BJJ has no backup'])
    expect(new Set(keys).size).toBe(2)
  })

  it('sends nothing without a recipient or a sender, and sends an open problem once they are set', async () => {
    environments = [environment({ lastBackup: null })]
    env = { RESEND_API_KEY: KEY }
    await check()
    env = { OPERATOR_ALERT_EMAIL: 'ops@example.com' }
    await later()
    expect(mails).toEqual([])
    env = ON
    await later()
    expect(subjects()).toEqual(['Acme BJJ has no backup'])
  })
})

describe('alerting status', () => {
  it('gives the reason it is off and notices that checks stopped', async () => {
    const status = (now: number, values: Record<string, string> = {}) => operatorAlertingStatus(connection.db, { now, env: values })
    expect(await status(clock)).toMatchObject({ enabled: false, offReason: 'OPERATOR_ALERT_EMAIL is not set.', checkStale: true, lastCheckAt: null })
    await check()
    expect(await status(clock + 15 * MINUTE, ON)).toMatchObject({ enabled: true, offReason: null, recipient: 'ops@example.com', checkStale: false })
    expect(await status(clock + 16 * MINUTE, ON)).toMatchObject({ checkStale: true })
    expect(JSON.stringify(await status(clock, ON))).not.toContain(KEY)
  })
})

describe('operator email sender', () => {
  const { config } = operatorEmailConfig(ON)

  it('needs one valid recipient and a key', () => {
    expect(operatorEmailConfig({}).config).toBeNull()
    expect(operatorEmailConfig({ ...ON, OPERATOR_ALERT_EMAIL: 'a@b.co, c@d.co' }).offReason).toContain('not one valid')
    expect(operatorEmailConfig({ OPERATOR_ALERT_EMAIL: 'a@b.co' }).offReason).toContain('RESEND_API_KEY')
    expect(config?.from).toContain('notifications@nuxxion.com')
  })

  it('passes the idempotency key on, tells a refusal from a lost answer, and never reports the API key', async () => {
    const calls: RequestInit[] = []
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      calls.push(init)
      return new Response(`bad ${KEY}`, { status: 401 })
    }) as unknown as typeof fetch
    const mail = { subject: 's', text: 't' }
    const result = await sendOperatorEmail(mail, config!, { fetchImpl, idempotencyKey: 'email-1' })
    await sendOperatorTestEmail(config!, { fetchImpl })
    const keys = calls.map(call => (call.headers as Record<string, string>)['idempotency-key'])
    expect(keys).toEqual(['email-1', undefined])
    expect(result).toEqual({ sent: false, reason: 'the email service answered 401', rejected: true })
    const answer = async (status: number) => (await sendOperatorEmail(mail, config!, {
      fetchImpl: (async () => new Response('', { status })) as unknown as typeof fetch,
    })).rejected
    expect([await answer(409), await answer(500)]).toEqual([false, false])
  })
})

describe('alert sources', () => {
  it('reads the nightly status file without showing its detail', () => {
    const read = (now = clock) => nightlyOffhostAlert([environment()], { statusDir: statusDir(), now, nightlyJob: true })
    expect(read()).toBeNull()
    nightly('NO_PROD_ENVIRONMENTS')
    expect(read()).toBeNull()
    nightly('MISSING_ENV /opt/secret.env')
    expect(read()?.message).not.toContain('/opt')
    writeFileSync(join(statusDir(), 'offhost-status.txt'), '')
    expect(read()?.message).toContain('unreadable')
    rmSync(join(statusDir(), 'offhost-status.txt'))
    expect(read()?.message).toContain('never written')
    expect(nightlyOffhostAlert([environment()], { statusDir: statusDir(), nightlyJob: false })).toBeNull()
    expect(nightlyOffhostAlert([environment({ type: 'DEV' })], { statusDir: statusDir(), nightlyJob: true })).toBeNull()
    expect(nightlyOffhostAlert([environment({ lifecycleStatus: 'archived' })], { statusDir: statusDir(), nightlyJob: true })).toBeNull()
  })

  it('emails nothing about the off-host copy when the operator stopped every production environment, but keeps it on the page', async () => {
    const stopped = environment({ status: 'stopped', runtime: 'stopped', operatorStoppedAt: new Date(START).toISOString() })
    environments = [stopped]
    nightly('UPLOAD_FAILED')
    await check()
    await later()
    expect(mails).toEqual([])
    vi.stubEnv('SIC_BACKUP_STATUS_DIR', statusDir())
    expect((await needsAttentionAlerts(connection.db, environments)).alerts.map(alert => alert.message))
      .toEqual([expect.stringContaining('The nightly off-host copy failed')])
    // One that runs is enough to be told.
    environments = [stopped, environment({ id: 'env-other' })]
    await later()
    expect(subjects()).toEqual(['Nightly off-host copy failed'])
  })

  it('probes the public address by status and names only an error code', async () => {
    const probe = (impl: () => Promise<Response>) => probePublicAddress('acme.example.com', { fetchImpl: impl as unknown as typeof fetch })
    expect(await probe(async () => new Response('{}', { status: 200 }))).toEqual({ ok: true })
    expect(await probe(async () => new Response('', { status: 502 }))).toEqual({ ok: false, saw: 'HTTP 502' })
    expect(await probe(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect 10.0.0.4:443'), { code: 'ECONNREFUSED' }) })
    })).toEqual({ ok: false, saw: 'connection failed (ECONNREFUSED)' })
  })

  it('marks an environment during an operation and for a moment after it, also when it fails', async () => {
    const id = randomUUID()
    await expect(trackEnvironmentOperation(id, async () => {
      expect(environmentsInOperation().has(id)).toBe(true)
      throw new Error('boom')
    })).rejects.toThrow('boom')
    expect(environmentsInOperation().has(id)).toBe(true)
    expect(environmentsInOperation(Date.now() + OPERATION_SETTLE_MS + 1).has(id)).toBe(false)
  })

  it('does not hold alerts back for a request that was turned down before it touched the app', async () => {
    const id = randomUUID()
    await expect(trackEnvironmentOperation(id, () => {
      throw new FleetBackupError('Type confirm to replace this environment’s data.', 400)
    })).rejects.toThrow('Type confirm')
    expect(environmentsInOperation().has(id)).toBe(false)
    await expect(trackEnvironmentOperation(id, () => {
      throw new FleetBackupError('Restore compose up failed.', 500)
    })).rejects.toThrow('compose up failed')
    expect(environmentsInOperation().has(id)).toBe(true)
  })

  it('writes a duration in words', () => {
    expect([20_000, 15 * MINUTE, 90 * MINUTE, 5 * HOUR, 47 * HOUR, 49 * HOUR].map(lasted))
      .toEqual(['1 minute', '15 minutes', '90 minutes', '5 hours', '47 hours', '2 days'])
  })
})
