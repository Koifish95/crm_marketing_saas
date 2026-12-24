import { existsSync, readFileSync } from 'node:fs'
import { eq } from 'drizzle-orm'
import type { Database } from '../database'
import { environments } from '../database/schema'
import { isForbiddenBootstrapPassword } from '../../../packages/crm-core/lib/bootstrap-password'
import { recordOperatorEvent } from './operator-events'
import { provisionedEnvAbsolutePath, readEnvValue } from './provision-env'
import { getRegisteredEnvironment } from './registry'

export class FirstSignInError extends Error {
  statusCode: number

  constructor(message: string, statusCode = 409) {
    super(message)
    this.statusCode = statusCode
  }
}

async function requireReadyEnvironment(db: Database, id: string) {
  const row = await getRegisteredEnvironment(db, id)
  if (!row) {
    throw new FirstSignInError('Environment not registered.', 404)
  }
  if (row.lifecycleStatus !== 'ready') {
    throw new FirstSignInError(`Environment is ${row.lifecycleStatus}; the first sign-in is available on a ready environment.`)
  }
  return row
}

/** Reads the first password from the environment's own settings file. It is stored nowhere else. */
export async function readFirstPassword(db: Database, id: string, filesRoot = process.cwd()) {
  const row = await requireReadyEnvironment(db, id)
  if (row.firstSignIn !== 'generated') {
    throw new FirstSignInError('This environment started with the earlier shared first sign-in. There is no password to show.')
  }
  const envPath = provisionedEnvAbsolutePath(row.envFileLocal, filesRoot)
  const password = existsSync(envPath) ? readEnvValue(readFileSync(envPath, 'utf8'), 'NUXT_AUTH_PASSWORD') : ''
  if (!password || isForbiddenBootstrapPassword(password)) {
    throw new FirstSignInError('The settings file of this environment has no first password of its own.')
  }
  return { password }
}

/** Only hides the section in the Control Plane. Nothing in the environment changes. */
export async function markFirstSignInHandedOver(db: Database, id: string) {
  const row = await requireReadyEnvironment(db, id)
  const handedOverAt = row.firstSignInHandedOverAt ?? new Date().toISOString()
  if (!row.firstSignInHandedOverAt) {
    await db.update(environments).set({ firstSignInHandedOverAt: handedOverAt }).where(eq(environments.id, row.id))
    await recordOperatorEvent(db, {
      action: 'first-sign-in-handed-over',
      summary: `${row.slug} first sign-in marked as handed over`,
      customerId: row.customer.id,
      productInstanceId: row.productInstance.id,
      environmentId: row.id,
    })
  }
  return { handedOverAt }
}
