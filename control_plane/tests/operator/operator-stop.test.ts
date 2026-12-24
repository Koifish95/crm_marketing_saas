import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { environmentBackups, environments, operatorAlertProblems, operatorEvents } from '../../server/database/schema'
import { seedRegistry } from '../../server/database/seed'
import { deactivateProductInstance } from '../../server/services/account-lifecycle'
import { backupRegisteredEnvironment } from '../../server/services/fleet-backup'
import { environmentsInOperation } from '../../server/services/environment-operations'
import { observeRegisteredEnvironments } from '../../server/services/observe'
import { alertState, runAlertCheck, type AlertCheckDeps } from '../../server/services/operator-alerts'
import { adoptEarlierStops, clearOperatorStop, startByOperator, stopByOperator, stopsStoredSince } from '../../server/services/operator-stop'
import { listRegisteredEnvironments } from '../../server/services/registry'
import type { FleetEnvironment } from '../../shared/utils/fleet'
import { environmentAttention } from '../../shared/utils/operator-filters'

const { stop, inspect, observeContainer, observeStop, snapshot, writeZip } = vi.hoisted(() => ({
  stop: vi.fn(),
  inspect: vi.fn(),
  observeContainer: vi.fn(),
  observeStop: vi.fn(),
  snapshot: vi.fn(),
  writeZip: vi.fn(),
}))

vi.mock('../../server/services/docker-relaunch', async importOriginal => ({
  ...await importOriginal<typeof import('../../server/services/docker-relaunch')>(),
  stopRegisteredEnvironment: stop,
}))
vi.mock('../../server/services/docker-runtime', async importOriginal => ({
  ...await importOriginal<typeof import('../../server/services/docker-runtime')>(),
  inspectRegisteredContainer: inspect,
  observeRegisteredContainer: observeContainer,
  observeRequestedStop: observeStop,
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
let url = ''
let connection: ReturnType<typeof createDb>
let row: Awaited<ReturnType<typeof listRegisteredEnvironments>>[number]
const read = async () => (await listRegisteredEnvironments(connection.db)).find(item => item.id === row.id)!

beforeEach(async () => {
  root = join(tmpdir(), `cp-operator-stop-${randomUUID()}`)
  mkdirSync(root, { recursive: true })
  url = `file:${join(root, 'cp.sqlite').replaceAll('\\', '/')}`
  await migrateDatabase(url)
  await seedRegistry(url)
  connection = createDb(url)
  row = (await listRegisteredEnvironments(connection.db))[0]!
  stop.mockReset()
  inspect.mockReset().mockReturnValue('stopped')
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
    await startByOperator(connection.db, row.id, () => undefined)
    expect((await read()).operatorStoppedAt).toBeNull()
    await deactivateProductInstance(connection.db, row.productInstance.id)
    expect((await read()).operatorStoppedAt).toBeTruthy()
  })

  it('takes its turn when Stop is pressed during a restore, so the mark and the app always agree', async () => {
    for (const before of ['2026-12-20T03:00:00.000Z', null]) {
      for (const fails of [false, true]) {
        await connection.db.update(environments).set({ operatorStoppedAt: before }).where(eq(environments.id, row.id))
        let app = 'stopped'
        stop.mockImplementation(() => {
          app = 'stopped'
        })
        let finish: (() => void) | undefined
        const restore = startByOperator(connection.db, row.id, async () => {
          await new Promise<void>((resolve) => {
            finish = resolve
          })
          // The last step of a restore starts the app.
          app = 'running'
          if (fails) {
            throw new Error('not healthy')
          }
        }).catch(() => undefined)
        const stopped = stopByOperator(connection.db, row)
        await vi.waitFor(() => expect(finish).toBeDefined())
        expect((await read()).operatorStoppedAt).toBe(before)
        expect(environmentsInOperation().has(row.id)).toBe(true)
        finish!()
        await Promise.all([restore, stopped])
        expect(app).toBe('stopped')
        const { operatorStoppedAt } = await read()
        expect(operatorStoppedAt).toBeTruthy()
        expect(operatorStoppedAt).not.toBe(before)
      }
    }
  })

  it('is cleared when the work failed after it had started the app', async () => {
    await connection.db.update(environments).set({ operatorStoppedAt: '2026-12-20T03:00:00.000Z' }).where(eq(environments.id, row.id))
    inspect.mockReturnValue('running')
    await expect(startByOperator(connection.db, row.id, () => {
      throw new Error('not healthy')
    })).rejects.toThrow('not healthy')
    expect((await read()).operatorStoppedAt).toBeNull()
  })

  it('is kept when the app could not be started again', async () => {
    const at = '2026-12-20T03:00:00.000Z'
    await connection.db.update(environments).set({ operatorStoppedAt: at }).where(eq(environments.id, row.id))
    await expect(startByOperator(connection.db, row.id, () => {
      throw new Error('compose up failed')
    })).rejects.toThrow('compose up failed')
    expect((await read()).operatorStoppedAt).toBe(at)
  })

  it('is not left behind by a stop that failed, so a later crash is an outage', async () => {
    for (const before of [null, '2026-12-20T03:00:00.000Z']) {
      await connection.db.update(environments).set({ operatorStoppedAt: before }).where(eq(environments.id, row.id))
      stop.mockImplementationOnce(() => {
        throw new Error('Docker did not answer')
      })
      await expect(stopByOperator(connection.db, row)).rejects.toThrow('Docker did not answer')
      expect((await read()).operatorStoppedAt).toBe(before)
    }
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
          observe: async () => adoptEarlierStops(
            connection.db,
            [{ ...await stored(), lifecycleStatus: 'provisioned', headline: 'x', runtime: 'stopped', status: 'stopped' as const }],
            await stopsStoredSince(connection.db),
            () => stoppedAt,
          ),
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
      await connection.db.update(environments).set({ operatorStoppedAt: null }).where(eq(environments.id, prod.id))
      await connection.db.delete(operatorAlertProblems)
      sent.mockClear()
      await twoChecks(stoppedAt)
      expect((await stored()).operatorStoppedAt).toBeNull()
      expect(sent).toHaveBeenCalledOnce()
    }
  })

  it('is taken from Docker by every page that shows the environments, also before the first check', async () => {
    const since = Date.parse((await alertState(connection.db))!.operatorStopsSince!)
    const before = new Date(since - 86_400_000).toISOString()
    observeContainer.mockResolvedValue('stopped')
    observeStop.mockResolvedValue(before)
    const seen = (await observeRegisteredEnvironments(connection.db)).find(item => item.id === row.id)!
    expect(seen).toMatchObject({ status: 'stopped', operatorStoppedAt: before })
    expect((await read()).operatorStoppedAt).toBe(before)
    expect(environmentAttention(seen as FleetEnvironment).filter(alert => alert.kind === 'outage')).toEqual([])
  })

  it('is not guessed from the event log by the migration, so a crash after a later restore or upgrade is an outage', async () => {
    const prod = (await listRegisteredEnvironments(connection.db)).find(item => item.type === 'PROD')!
    // Back to the database as it was before migration 0011.
    for (const statement of [
      'DROP TABLE operator_alert_emails',
      'ALTER TABLE environments DROP COLUMN operator_stopped_at',
      'ALTER TABLE environments DROP COLUMN backup_failed_at',
      'ALTER TABLE operator_alert_state DROP COLUMN operator_stops_since',
      'DELETE FROM operator_alert_state',
      'DELETE FROM __drizzle_migrations WHERE created_at > 1798070400000',
    ]) {
      await connection.client.execute(statement)
    }
    // A restore and a hostname relaunch started the app again without an event.
    for (const action of ['environment.stop', 'product.deactivate']) {
      await connection.db.insert(operatorEvents).values({
        id: randomUUID(),
        action,
        createdAt: '2026-12-01T00:00:00.000Z',
        environmentId: prod.id,
        productInstanceId: prod.productInstance.id,
        summary: action,
      })
    }
    connection.client.close()
    await migrateDatabase(url)
    connection = createDb(url)

    const stored = (await listRegisteredEnvironments(connection.db)).find(item => item.id === prod.id)!
    expect(stored.operatorStoppedAt).toBeNull()
    expect((await alertState(connection.db))!.operatorStopsSince).toBeTruthy()
    const stopped = { ...stored, status: 'stopped' } as unknown as FleetEnvironment
    const since = '2026-12-24T00:00:00.000Z'
    const [crashed] = await adoptEarlierStops(connection.db, [stopped], since, () => null)
    expect(crashed!.operatorStoppedAt).toBeNull()
    const [requested] = await adoptEarlierStops(connection.db, [stopped], since, () => '2026-12-01T00:00:00.000Z')
    expect(requested!.operatorStoppedAt).toBe('2026-12-01T00:00:00.000Z')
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
