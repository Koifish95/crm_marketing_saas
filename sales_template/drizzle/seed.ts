import { and, eq, isNotNull } from 'drizzle-orm'
import { seedAccessFramework } from '@crm/core/server/services/access-rights'
import { hashStaffPassword } from '@crm/core/server/services/password'
import { isNonProductionAppEnv, readAppEnv } from '@crm/core/shared/utils/app-env'
import { isForbiddenBootstrapPassword, SHARED_BOOTSTRAP_PASSWORD_REFUSED } from '@crm/core/shared/utils/bootstrap-password'
import { createDb, getDatabaseUrl } from '../server/database'
import { salesAccounts, salesActivities, salesContacts, salesLeads, salesOpportunities, salesOpportunityLines, users, userRoles, userTypes, userTypeRoles } from '../server/database/schema'
import { SEEDED_USER_ROLES, SEEDED_USER_ROLE_RIGHTS } from '../shared/utils/access-rights'
import { loadLocalEnv } from '../server/utils/load-env'
import { utcNowMs } from '../shared/utils/time'
import { ensureSeededSources } from '../server/services/acquisition'
import { ensureSeededOffers } from '../server/services/commercial'

export const BOOTSTRAP_PASSWORD_REQUIRED
  = 'NUXT_AUTH_PASSWORD is required to seed an admin user. Seed will not invent a default password.'

loadLocalEnv()

export function getBootstrapAdmin(env: NodeJS.Dict<string | undefined> = process.env) {
  const appEnv = readAppEnv(env)
  const username = (env.NUXT_AUTH_USERNAME ?? 'admin').trim().toLowerCase()
  const email = (env.NUXT_AUTH_EMAIL ?? `${username}@local`).trim().toLowerCase()
  const password = env.NUXT_AUTH_PASSWORD?.trim() || undefined
  if (!password) {
    throw new Error(BOOTSTRAP_PASSWORD_REQUIRED)
  }
  const reset = env.NUXT_AUTH_RESET_PASSWORD === 'true'
  const mustChangePassword = env.NUXT_AUTH_MUST_CHANGE_PASSWORD === 'true'
  return { username, email, password, reset, mustChangePassword, appEnv }
}

export async function seedDatabase(
  databaseUrl = getDatabaseUrl(),
  env: NodeJS.Dict<string | undefined> = process.env,
) {
  const admin = getBootstrapAdmin(env)
  const { client, db } = createDb(databaseUrl)
  const createdAt = new Date(utcNowMs())

  try {
    await client.execute('PRAGMA foreign_keys = ON')

    // Existing customer environments still carry the shared value in their settings file, and this seed runs on
    // every container start. It must not stop them, and it must never write that value again.
    const refuseSharedPassword = admin.appEnv === 'production' && isForbiddenBootstrapPassword(admin.password)
    if (refuseSharedPassword) {
      const [established] = await db.select({ id: users.id }).from(users).where(isNotNull(users.passwordHash)).limit(1)
      if (!established || admin.reset) {
        throw new Error(SHARED_BOOTSTRAP_PASSWORD_REFUSED)
      }
    }

    const [existingAdmin] = await db.select().from(users).where(eq(users.email, admin.email)).limit(1)
    const current = existingAdmin
      ?? (await db.select().from(users).where(eq(users.username, admin.username)).limit(1))[0]
    const shouldSetPassword = !refuseSharedPassword && (!current || !current.passwordHash || admin.reset)
    const passwordHash = shouldSetPassword
      ? await hashStaffPassword(admin.password)
      : current?.passwordHash ?? null

    if (!current && !refuseSharedPassword) {
      await db.insert(users).values({
        email: admin.email,
        username: admin.username,
        displayName: 'Administrator',
        role: 'ADMIN',
        active: true,
        passwordHash,
        mustChangePassword: admin.mustChangePassword,
        sessionVersion: 0,
        createdAt,
        updatedAt: createdAt,
      })
    } else if (current && admin.reset) {
      await db.update(users).set({
        passwordHash,
        mustChangePassword: admin.mustChangePassword,
        updatedAt: createdAt,
      }).where(eq(users.id, current.id))
    } else if (current) {
      await db.update(users).set({
        username: current.username || admin.username,
        passwordHash: shouldSetPassword ? passwordHash : current.passwordHash,
        ...(shouldSetPassword ? { mustChangePassword: admin.mustChangePassword } : {}),
        updatedAt: createdAt,
      }).where(eq(users.id, current.id))
    }

    await seedAccessFramework(db, {
      userRoles: SEEDED_USER_ROLES,
      roleRights: SEEDED_USER_ROLE_RIGHTS,
    })
    await ensureSeededSources(db)
    await ensureSeededOffers(db)

    const [staffType] = await db.select().from(userTypes).where(eq(userTypes.code, 'STAFF')).limit(1)
    const [salesRole] = await db.select().from(userRoles).where(eq(userRoles.code, 'SALES_USER')).limit(1)
    if (staffType && salesRole) {
      const [existing] = await db.select().from(userTypeRoles).where(eq(userTypeRoles.userTypeId, staffType.id)).limit(1)
      if (!existing) {
        await db.insert(userTypeRoles).values({
          userTypeId: staffType.id,
          userRoleId: salesRole.id,
          createdAt,
        })
      }
    }

    const [viewerType] = await db.select().from(userTypes).where(eq(userTypes.code, 'VIEWER')).limit(1)
    const [readerRole] = await db.select().from(userRoles).where(eq(userRoles.code, 'SALES_READER')).limit(1)
    if (viewerType && readerRole) {
      const [existing] = await db.select().from(userTypeRoles).where(and(
        eq(userTypeRoles.userTypeId, viewerType.id),
        eq(userTypeRoles.userRoleId, readerRole.id),
      )).limit(1)
      if (!existing) {
        await db.insert(userTypeRoles).values({
          userTypeId: viewerType.id,
          userRoleId: readerRole.id,
          createdAt,
        })
      }
    }

    const companies = await db.select().from(salesAccounts).limit(1)
    if (companies.length === 0 && isNonProductionAppEnv(admin.appEnv)) {
      await db.insert(salesAccounts).values({
        name: 'Northwind Advisors',
        notes: 'Demo company for local Sales development. Not Strategic Insights data.',
        active: true,
        lifecycle: 'prospect',
        createdAt,
        updatedAt: createdAt,
      })
      const [account] = await db.select().from(salesAccounts).limit(1)
      const [owner] = await db.select().from(users).limit(1)
      if (account && owner) {
        await db.insert(salesContacts).values([
          {
            accountId: account.id,
            firstName: 'Alex',
            lastName: 'Rivera',
            email: 'alex@northwind.example',
            phone: '555-0100',
            title: 'Managing Partner',
            createdAt,
            updatedAt: createdAt,
          },
          {
            accountId: account.id,
            firstName: 'Jordan',
            lastName: 'Chen',
            email: 'jordan@northwind.example',
            phone: '555-0101',
            title: 'Operations Lead',
            createdAt,
            updatedAt: createdAt,
          },
        ])
        const [contact] = await db.select().from(salesContacts).limit(1)
        await db.insert(salesOpportunities).values({
          accountId: account.id,
          primaryContactId: contact?.id ?? null,
          name: 'Advisory retainer',
          amountCents: 1200000,
          mrrCents: 0,
          stage: 'proposal_quote',
          ownerUserId: owner.id,
          notes: 'Demo one-time estimated value stored as a commercial line.',
          createdAt,
          updatedAt: createdAt,
        })
        const [opportunity] = await db.select().from(salesOpportunities).limit(1)
        if (opportunity) {
          await db.insert(salesOpportunityLines).values({
            opportunityId: opportunity.id,
            offerId: null,
            description: opportunity.name,
            quantity: 1,
            pricingType: 'one_time',
            unitPriceCents: 1200000,
            createdAt,
            updatedAt: createdAt,
          })
        }
        await db.insert(salesActivities).values({
          accountId: account.id,
          contactId: contact?.id ?? null,
          opportunityId: opportunity?.id ?? null,
          ownerUserId: owner.id,
          type: 'call',
          status: 'open',
          description: 'Schedule discovery call',
          dueAt: new Date(utcNowMs() + 86_400_000),
          completedAt: null,
          createdAt,
          updatedAt: createdAt,
        })
        await db.insert(salesLeads).values({
          displayName: 'Casey Morgan',
          email: 'casey@example.com',
          phone: '555-0199',
          stage: 'new',
          ownerUserId: owner.id,
          createdAt,
          updatedAt: createdAt,
        })
      }
    }
  } finally {
    client.close()
  }
}

const invoked = process.argv[1]?.replaceAll('\\', '/').endsWith('/drizzle/seed.ts')
if (invoked) {
  seedDatabase().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
