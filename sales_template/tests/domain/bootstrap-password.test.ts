import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { verifyStaffPassword } from '@crm/core/server/services/password'
import { SHARED_BOOTSTRAP_PASSWORD_REFUSED } from '@crm/core/shared/utils/bootstrap-password'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { users } from '../../server/database/schema'
import { seedDatabase } from '../../drizzle/seed'

const files: string[] = []

afterEach(() => {
  for (const file of files.splice(0)) {
    try {
      rmSync(file, { force: true })
    } catch {
      // Windows may keep a lock briefly.
    }
  }
})

const production = {
  APP_ENV: 'production',
  NUXT_AUTH_USERNAME: 'admin',
  NUXT_AUTH_EMAIL: 'admin@customer.local',
  NUXT_AUTH_PASSWORD: 'setup',
  NUXT_AUTH_MUST_CHANGE_PASSWORD: 'true',
  NUXT_AUTH_RESET_PASSWORD: 'false',
}

async function freshDatabase() {
  const file = join(tmpdir(), `sales-bootstrap-${randomUUID()}.sqlite`)
  files.push(file)
  await migrateDatabase(`file:${file}`)
  return `file:${file}`
}

async function readUsers(url: string) {
  const { client, db } = createDb(url)
  try {
    return await db.select().from(users)
  } finally {
    client.close()
  }
}

describe('production first password', () => {
  it.each(['true', 'false'])('refuses the shared value on a new database (forced change %s)', async (mustChange) => {
    const url = await freshDatabase()
    await expect(seedDatabase(url, { ...production, NUXT_AUTH_MUST_CHANGE_PASSWORD: mustChange }))
      .rejects.toThrow(SHARED_BOOTSTRAP_PASSWORD_REFUSED)
    expect(await readUsers(url)).toHaveLength(0)
  })

  it('tells an older environment that never finished setting up what to do, and seeds it after that', async () => {
    const url = await freshDatabase()
    await expect(seedDatabase(url, production))
      .rejects.toThrow('Set NUXT_AUTH_PASSWORD in the settings file of this environment to an own first password')
    await seedDatabase(url, { ...production, NUXT_AUTH_PASSWORD: 'OwnFirstPass1!' })
    const [admin] = await readUsers(url)
    expect(await verifyStaffPassword(admin!.passwordHash!, 'OwnFirstPass1!')).toBe(true)
    expect(admin?.mustChangePassword).toBe(true)
  })

  it('seeds an own password and forces the change', async () => {
    const url = await freshDatabase()
    await seedDatabase(url, { ...production, NUXT_AUTH_PASSWORD: 'UniquePass1!' })
    const [admin] = await readUsers(url)
    expect(admin?.username).toBe('admin')
    expect(admin?.mustChangePassword).toBe(true)
    expect(await verifyStaffPassword(admin!.passwordHash!, 'UniquePass1!')).toBe(true)
  })

  it('still starts an existing environment that has the shared value in its settings, and changes no sign-in', async () => {
    const url = await freshDatabase()
    // How environments made before this change were first seeded.
    await seedDatabase(url, { ...production, APP_ENV: 'dev' })
    const [before] = await readUsers(url)
    await seedDatabase(url, production)
    const after = await readUsers(url)
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({
      username: before!.username,
      email: before!.email,
      passwordHash: before!.passwordHash,
      mustChangePassword: before!.mustChangePassword,
    })
  })

  it('does not add a shared-password admin back when the existing one was renamed, and refuses a reset to it', async () => {
    const url = await freshDatabase()
    await seedDatabase(url, { ...production, APP_ENV: 'dev' })
    const { client, db } = createDb(url)
    await db.update(users).set({ username: 'owner', email: 'owner@customer.local' })
    client.close()
    await seedDatabase(url, production)
    expect((await readUsers(url)).map(row => row.username)).toEqual(['owner'])
    await expect(seedDatabase(url, { ...production, NUXT_AUTH_RESET_PASSWORD: 'true' }))
      .rejects.toThrow(SHARED_BOOTSTRAP_PASSWORD_REFUSED)
  })
})
