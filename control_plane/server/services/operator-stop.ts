import { and, eq, isNull } from 'drizzle-orm'
import type { Database } from '../database'
import { environments } from '../database/schema'
import type { FleetEnvironment } from '../../shared/utils/fleet'
import { stopRegisteredEnvironment } from './docker-relaunch'
import { trackEnvironmentOperation } from './environment-operations'

/**
 * Docker reports a crashed container and a stopped one the same way, so a stop from the Control Plane
 * is stored. A container that is stopped without this mark is an outage.
 */
export function stopByOperator(db: Database, row: { id: string } & Parameters<typeof stopRegisteredEnvironment>[0]) {
  return trackEnvironmentOperation(row.id, async () => {
    // Stored first: a restart in between must not turn the stop into an outage.
    const before = await storedStop(db, row.id)
    const stoppedAt = new Date().toISOString()
    await db.update(environments).set({ operatorStoppedAt: stoppedAt }).where(eq(environments.id, row.id))
    try {
      return stopRegisteredEnvironment(row)
    } catch (error) {
      // It may still run, and a crash after this must be reported.
      await replaceStop(db, row.id, stoppedAt, before)
      throw error
    }
  })
}

/**
 * Runs work that starts the app again, then clears the stop that it ended.
 * A Stop pressed while the work was running is newer and stays stored.
 */
export async function startByOperator<T>(db: Database, id: string, work: () => T | Promise<T>): Promise<T> {
  const before = await storedStop(db, id)
  const result = await trackEnvironmentOperation(id, work)
  if (before) {
    await clearOperatorStop(db, id, before)
  }
  return result
}

/** Clears only the stop that was `seen`, not a newer one. */
export async function clearOperatorStop(db: Database, id: string, seen: string) {
  await replaceStop(db, id, seen, null)
}

async function storedStop(db: Database, id: string) {
  const [row] = await db.select({ at: environments.operatorStoppedAt }).from(environments).where(eq(environments.id, id)).limit(1)
  return row?.at ?? null
}

async function replaceStop(db: Database, id: string, seen: string, next: string | null) {
  await db.update(environments).set({ operatorStoppedAt: next })
    .where(and(eq(environments.id, id), eq(environments.operatorStoppedAt, seen)))
}

/**
 * For stops from before they were stored (`since`) Docker is asked. The event log cannot tell: bulk stops were
 * not in it, and neither was every action that starts the app again.
 * A later stop without a mark did not come from the Control Plane and stays an outage.
 */
export async function adoptEarlierStops(
  db: Database,
  rows: readonly FleetEnvironment[],
  since: string | null | undefined,
  requestedStop: (env: FleetEnvironment) => string | null,
) {
  const adopted: FleetEnvironment[] = []
  for (const env of rows) {
    const stoppedAt = since && env.status === 'stopped' && !env.operatorStoppedAt ? requestedStop(env) : null
    if (!since || !stoppedAt || Date.parse(stoppedAt) >= Date.parse(since)) {
      adopted.push(env)
      continue
    }
    await db.update(environments).set({ operatorStoppedAt: stoppedAt })
      .where(and(eq(environments.id, env.id), isNull(environments.operatorStoppedAt)))
    adopted.push({ ...env, operatorStoppedAt: stoppedAt })
  }
  return adopted
}
