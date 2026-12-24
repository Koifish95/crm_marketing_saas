import { and, eq } from 'drizzle-orm'
import type { Database } from '../database'
import { environments } from '../database/schema'
import { stopRegisteredEnvironment } from './docker-relaunch'
import { trackEnvironmentOperation } from './environment-operations'

/**
 * Docker reports a crashed container and a stopped one the same way, so a stop from the Control Plane
 * is stored. A container that is stopped without this mark is an outage.
 */
export function stopByOperator(db: Database, row: { id: string } & Parameters<typeof stopRegisteredEnvironment>[0]) {
  return trackEnvironmentOperation(row.id, async () => {
    // Stored first: a restart in between must not turn the stop into an outage.
    await db.update(environments).set({ operatorStoppedAt: new Date().toISOString() }).where(eq(environments.id, row.id))
    return stopRegisteredEnvironment(row)
  })
}

/** The environment is meant to run again. With `seen`, only that stop is cleared, not a newer one. */
export async function clearOperatorStop(db: Database, id: string, seen?: string) {
  await db.update(environments).set({ operatorStoppedAt: null })
    .where(and(eq(environments.id, id), seen ? eq(environments.operatorStoppedAt, seen) : undefined))
}
