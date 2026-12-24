import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb } from '../../server/database'
import { migrateDatabase, migrationsFolder } from '../../server/database/migrate'
import { environmentBackups, environments, operatorEvents } from '../../server/database/schema'
import { seedRegistry } from '../../server/database/seed'
import { deactivateProductInstance } from '../../server/services/account-lifecycle'
import { backupRegisteredEnvironment } from '../../server/services/fleet-backup'
import { runAlertCheck, type AlertCheckDeps } from '../../server/services/operator-alerts'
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
