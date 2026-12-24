import { afterEach, describe, expect, it } from 'vitest'
import { createApp, eventHandler, toWebHandler, type EventHandler } from 'h3'
import { eq } from 'drizzle-orm'
import { createManagedUser } from '@crm/core/server/services/users'
import { setUseDbForTests } from '../../server/database'
import { salesLeads, users } from '../../server/database/schema'
import { salesDashboard } from '../../server/services/reporting'
import { createLead, listWaitingNewLeads, updateLead } from '../../server/services/sales'
import { submitKeyedLead } from '../../server/services/public-intake'
import { writeLeadScreeningSettings } from '../../server/services/lead-screening'
import { TEST_ADMIN_EMAIL, openTestDatabase } from '../helpers/db'
import '../../shared/utils/access-rights'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  setUseDbForTests(undefined)
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).where(eq(users.email, TEST_ADMIN_EMAIL))
  return admin!.id
}

/** Seed data includes a New lead. Park existing New leads so the fixture is the only waiting set. */
async function parkSeededNewLeads() {
  const rows = await dbHandle!.db.select().from(salesLeads)
  for (const row of rows) {
    if (row.stage === 'new') {
      await updateLead(dbHandle!.db, row.id, { stage: 'contacted' })
    }
  }
}

async function stampCreatedAt(id: number, iso: string) {
  await dbHandle!.db.update(salesLeads).set({ createdAt: new Date(iso) }).where(eq(salesLeads.id, id))
}

async function callDashboard(userId: number) {
  const { default: handler } = await import('../../server/api/dashboard.get')
  const app = createApp()
  app.use(eventHandler((event) => {
    event.context.authUser = { id: userId }
  }))
  app.use('/api/dashboard', handler as EventHandler)
  const response = await toWebHandler(app)(new Request('http://localhost/api/dashboard?preset=this_month'))
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : null }
}

describe('Waiting new leads on the dashboard', () => {
  it('lists uncontacted new leads oldest first and stops at five', async () => {
    dbHandle = await openTestDatabase()
    await parkSeededNewLeads()
    const owner = await ownerId()
    const names = ['Oldest', 'Second', 'Third', 'Fourth', 'Fifth', 'Newest']
    for (const [index, name] of names.entries()) {
      const lead = await createLead(dbHandle.db, {
        displayName: `${name} Waiter`,
        phone: `801-555-01${10 + index}`,
        ownerUserId: owner,
      })
      await stampCreatedAt(lead.id, `2026-12-${String(10 + index).padStart(2, '0')}T12:00:00Z`)
    }
    const contacted = await createLead(dbHandle.db, {
      displayName: 'Already called',
      phone: '801-555-0199',
      ownerUserId: owner,
    })
    await updateLead(dbHandle.db, contacted.id, { stage: 'contacted' })

    const waiting = await listWaitingNewLeads(dbHandle.db)
    expect(waiting.total).toBe(6)
    expect(waiting.items).toHaveLength(5)
    expect(waiting.items.map(row => row.displayName)).toEqual([
      'Oldest Waiter',
      'Second Waiter',
      'Third Waiter',
      'Fourth Waiter',
      'Fifth Waiter',
    ])
    expect(waiting.items.some(row => row.displayName === 'Newest Waiter')).toBe(false)
    expect(waiting.items.some(row => row.displayName === 'Already called')).toBe(false)

    const report = await salesDashboard(dbHandle.db, { preset: 'this_month' })
    expect(report.waitingLeads?.items.map(row => row.displayName)).toEqual(waiting.items.map(row => row.displayName))
    expect(report.waitingLeads?.total).toBe(6)
  })

  it('leaves out suspicious and spam leads the same way a Real filter does', async () => {
    dbHandle = await openTestDatabase()
    await parkSeededNewLeads()
    await writeLeadScreeningSettings(dbHandle.db, {
      serviceAreaZipPrefixes: ['84'],
      serviceAreaStates: ['UT'],
    }, null)
    await submitKeyedLead(dbHandle.db, {
      name: 'Real Caller',
      email: 'real-caller@example.com',
      phone: '801-555-0101',
      message: 'Service needed: Hauling\nPlease call me about a couch.',
      service: 'Hauling',
      source: 'website',
    })
    await submitKeyedLead(dbHandle.db, {
      name: 'Far Away',
      email: 'far-away@example.com',
      phone: '307-555-0102',
      message: 'Hello, I\'d like to know if you are available for Demolition and Hauling, please kindly reply, Thank you.',
      source: 'website',
    })
    await submitKeyedLead(dbHandle.db, {
      name: 'Pitch Seller',
      email: 'pitch@example.com',
      phone: '555-555-0103',
      message: 'We provide a receptionist answering service and more leads for your business.',
      source: 'website',
    })

    const waiting = await listWaitingNewLeads(dbHandle.db)
    expect(waiting.items.map(row => row.displayName)).toEqual(['Real Caller'])
    expect(waiting.items[0]?.askedAbout).toBe('Hauling')
    expect(waiting.total).toBe(1)
  })

  it('does not return waiting-lead data to a Viewer, and does return it to Staff', async () => {
    dbHandle = await openTestDatabase()
    setUseDbForTests(dbHandle.db)
    await parkSeededNewLeads()
    const owner = await ownerId()
    await createLead(dbHandle.db, {
      displayName: 'Waiting Pat',
      phone: '801-555-0144',
      ownerUserId: owner,
    })
    const viewer = await createManagedUser(dbHandle.db, {
      displayName: 'Board reader',
      email: 'board-reader@example.com',
      username: 'board-reader',
      role: 'VIEWER',
      password: 'Reader1!',
    })
    const staff = await createManagedUser(dbHandle.db, {
      displayName: 'Sales staff',
      email: 'sales-staff@example.com',
      username: 'sales-staff',
      role: 'STAFF',
      password: 'Staffer1!',
    })
    await dbHandle.db.update(users).set({ mustChangePassword: false }).where(eq(users.id, staff.id))
    await dbHandle.db.update(users).set({ mustChangePassword: false }).where(eq(users.id, viewer.id))

    const hidden = await salesDashboard(dbHandle.db, { includeWaitingLeads: false })
    expect(hidden.waitingLeads).toBeUndefined()

    const viewerDash = await callDashboard(viewer.id)
    expect(viewerDash.status).toBe(200)
    expect(viewerDash.body).not.toHaveProperty('waitingLeads')
    expect(viewerDash.body?.current).toBeTruthy()

    const staffDash = await callDashboard(staff.id)
    expect(staffDash.status).toBe(200)
    const waiting = staffDash.body?.waitingLeads as { total: number, items: Array<{ displayName: string }> }
    expect(waiting.total).toBe(1)
    expect(waiting.items[0]?.displayName).toBe('Waiting Pat')
  })
})
