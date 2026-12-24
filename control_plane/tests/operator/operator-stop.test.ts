import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb } from '../../server/database'
import { migrateDatabase, migrationsFolder } from '../../server/database/migrate'
import { environmentBackups, environments, operatorAlertProblems, operatorEvents } from '../../server/database/schema'
import { seedRegistry } from '../../server/database/seed'
import { deactivateProductInstance } from '../../server/services/account-lifecycle'
import { backupRegisteredEnvironment } from '../../server/services/fleet-backup'
import { alertState, runAlertCheck, type AlertCheckDeps } from '../../server/services/operator-alerts'
import { clearOperatorStop, stopByOperator } from '../../server/services/operator-stop'
import { listRegisteredEnvironments } from '../../server/services/registry'

const { stop, snapshot, writeZip } = vi.hoisted(() => ({ stop: vi.fn(), snapshot: vi.fn(), writeZip: vi.fn() }))

vi.mock('../../server/services/docker-relaunch', async importOriginal => ({
  ...await importOriginal<typeof import('../../server/services/docker-relaunch')>(),
  stopRegisteredEnvironment: stop,
}))
vi.mock('../../server/services/fleet-backup-snapshot', () => ({
  snapshotRegisteredEnvironment: snapshot,
  restoreSnapshotToEnvironment: vi.fn(),
}))
vi.mock('../../server/services/fleet-backup-zip', async importOriginal => ({
  ...await importOriginal<typeof import('../../server/services/fleet-backup-zip')>(),
  writeFleetBackupZip: writeZip,
}))

let root = ''
let connection: ReturnType<typeof createDb>
let row: Awaited<ReturnType<typeof listRegisteredEnvironments>>[number]
const read = async () => (await listRegisteredEnvironments(connection.db)).find(item => item.id === row.id)!

beforeEach(async () => {
  root = join(tmpdir(), `cp-operator-stop-${randomUUID()}`)
  mkdirSync(root, { recursive: true })
  const url = `file:${join(root, 'cp.sqlite').replaceAll('\\', '/')}`
  await migrateDatabase(url)
  await seedRegistry(url)
  connection = createDb(url)
  row = (await listRegisteredEnvironments(connection.db))[0]!
  stop.mockReset()
  snapshot.mockReset()
  writeZip.mockReset()
})

afterEach(() => {
  connection.client.close()
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {
    // Windows can hold the sqlite file for a moment.
  }
})

describe('operator stop', () => {
  it('is stored by a stop and by deactivating the product, and cleared again', async () => {
    await stopByOperator(connection.db, row)
    const { operatorStoppedAt } = await read()
    expect(operatorStoppedAt).toBeTruthy()
    await clearOperatorStop(connection.db, row.id, 'an older stop')
    expect((await read()).operatorStoppedAt).toBe(operatorStoppedAt)
    await clearOperatorStop(connection.db, row.id)
    expect((await read()).operatorStoppedAt).toBeNull()
    await deactivateProductInstance(connection.db, row.productInstance.id)
    expect((await read()).operatorStoppedAt).toBeTruthy()
  })

  it('is cleared by the check once the container runs again', async () => {
    const at = '2026-12-20T03:00:00.000Z'
    await connection.db.update(environments).set({ operatorStoppedAt: at }).where(eq(environments.id, row.id))
    const deps = (runtime: string) => ({
      now: () => Date.parse(at),
      observe: async () => [{ ...await read(), runtime, status: runtime === 'running' ? 'healthy' : 'stopped' }],
      requestedStop: () => null,
      probePublic: null,
      certificates: () => [],
      nightlyOffhost: () => null,
      disk: async () => ({ warning: null, low: false }),
      inOperation: () => new Set<string>(),
      env: {},
      send: async () => ({ sent: true }),
    }) as unknown as AlertCheckDeps
    await runAlertCheck(connection.db, deps('stopped'))
    expect((await read()).operatorStoppedAt).toBe(at)
    await runAlertCheck(connection.db, deps('running'))
    expect((await read()).operatorStoppedAt).toBeNull()
  })

  it('is taken from Docker for a bulk stop made before stops were stored, and only for that', async () => {
    const prod = (await listRegisteredEnvironments(connection.db)).find(item => item.type === 'PROD')!
    const since = Date.parse((await alertState(connection.db))!.operatorStopsSince!)
    expect(Math.abs(Date.now() - since)).toBeLessThan(60_000)
    const stored = async () => (await listRegisteredEnvironments(connection.db)).find(item => item.id === prod.id)!
    const sent = vi.fn(async () => ({ sent: true }))
    const twoChecks = async (stoppedAt: string | null) => {
      for (const minutes of [5, 10]) {
        await runAlertCheck(connection.db, {
          now: () => since + minutes * 60_000,
          observe: async () => [{ ...await stored(), lifecycleStatus: 'provisioned', headline: 'x', runtime: 'stopped', status: 'stopped' }],
          requestedStop: () => stoppedAt,
          probePublic: null,
          certificates: () => [],
          nightlyOffhost: () => null,
          disk: async () => ({ warning: null, low: false }),
          inOperation: () => new Set<string>(),
          env: { OPERATOR_ALERT_EMAIL: 'ops@example.com', RESEND_API_KEY: 'x' },
          send: sent,
        } as unknown as AlertCheckDeps)
      }
    }
    const before = new Date(since - 86_400_000).toISOString()
    await twoChecks(before)
    expect((await stored()).operatorStoppedAt).toBe(before)
    expect(sent).not.toHaveBeenCalled()

    // Stopped on the host after the migration, and a stop Docker cannot explain: both are outages.
    for (const stoppedAt of [new Date(since + 60_000).toISOString(), null]) {
      await clearOperatorStop(connection.db, prod.id)
      await connection.db.delete(operatorAlertProblems)
      sent.mockClear()
      await twoChecks(stoppedAt)
      expect((await stored()).operatorStoppedAt).toBeNull()
      expect(sent).toHaveBeenCalledOnce()
    }
  })

  it('is taken from the event log for stops made before the migration', async () => {
    const sql = readFileSync(join(migrationsFolder(), '0011_operator_alert_delivery.sql'), 'utf8')
      .split('--> statement-breakpoint').find(part => part.includes('UPDATE `environments`'))!
    const event = (action: string, createdAt: string) => connection.db.insert(operatorEvents)
      .values({ id: randomUUID(), action, createdAt, environmentId: row.id, summary: action })
    await event('environment.stop', '2026-12-01T00:00:00.000Z')
    await connection.client.execute(sql)
    expect((await read()).operatorStoppedAt).toBe('2026-12-01T00:00:00.000Z')
    await event('environment.start', '2026-12-02T00:00:00.000Z')
    await connection.client.execute(sql)
    expect((await read()).operatorStoppedAt).toBeNull()
  })
})

describe('failed backup', () => {
  it('is stored, keeps its reason for the caller, and is cleared by the next good backup', async () => {
    snapshot.mockImplementationOnce(() => {
      throw new Error('disk full')
    })
    await expect(backupRegisteredEnvironment(connection.db, row.id, root)).rejects.toThrow('disk full')
    expect((await read()).backupFailedAt).toBeTruthy()
    expect(await connection.db.select().from(environmentBackups)).toEqual([])

    const dest = join(root, 'snapshot')
    mkdirSync(dest)
    snapshot.mockReturnValue({ dest, sqlitePath: 'x', sqliteFilename: 'crm.sqlite', uploadsDir: 'y' })
    writeZip.mockResolvedValue({ bytes: 1 })
    await backupRegisteredEnvironment(connection.db, row.id, root)
    expect((await read()).backupFailedAt).toBeNull()
    expect(await connection.db.select().from(environmentBackups)).toHaveLength(1)
  })
})
