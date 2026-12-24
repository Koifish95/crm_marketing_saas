import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, eventHandler, toWebHandler, type EventHandler } from 'h3'
import { eq } from 'drizzle-orm'
import { setUseDbForTests } from '../../server/database'
import { salesAccounts, salesContacts, salesOpportunities, users } from '../../server/database/schema'
import {
  convertLead,
  createActivity,
  createCompany,
  createLead,
  createOpportunity,
  getActivity,
  getLead,
  listActivities,
  listNotes,
  listOpportunities,
  updateActivity,
} from '../../server/services/sales'
import { submitKeyedLead } from '../../server/services/public-intake'
import { TEST_ADMIN_EMAIL, openTestDatabase } from '../helpers/db'
import '../../shared/utils/access-rights'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
let adminId = 0
let otherId = 0

beforeEach(async () => {
  dbHandle = await openTestDatabase()
  setUseDbForTests(dbHandle.db)
  const [admin] = await dbHandle.db.select().from(users).where(eq(users.email, TEST_ADMIN_EMAIL))
  adminId = admin!.id
  const stamp = new Date()
  const [other] = await dbHandle.db.insert(users).values({
    email: 'other-convert@local', username: 'other-convert', displayName: 'Other', role: 'STAFF', createdAt: stamp, updatedAt: stamp,
  }).returning()
  otherId = other!.id
})

afterEach(async () => {
  setUseDbForTests(undefined)
  await dbHandle.close()
})

const DUE = Date.UTC(2030, 0, 15, 17)
const newLead = (email = 'casey-convert@example.com') => createLead(dbHandle.db, { displayName: 'Casey Sample', email })
const followUp = (leadId: number, description = 'Call about the gutters') =>
  createActivity(dbHandle.db, { leadId, ownerUserId: otherId, type: 'call', description, dueAt: DUE })

async function counts() {
  return {
    companies: (await dbHandle.db.select().from(salesAccounts)).length,
    contacts: (await dbHandle.db.select().from(salesContacts)).length,
    opportunities: (await dbHandle.db.select().from(salesOpportunities)).length,
  }
}

describe('open activities when a lead converts', () => {
  it('move to the opportunity and company, keep owner and due date, and stay on the lead', async () => {
    const lead = await newLead()
    const open = await followUp(lead.id)
    const done = await followUp(lead.id, 'First call')
    await updateActivity(dbHandle.db, done.id, { completed: true, outcome: 'reached' })

    const { opportunity, company } = await convertLead(dbHandle.db, lead.id, adminId)

    const moved = await getActivity(dbHandle.db, open.id)
    expect(moved).toMatchObject({
      opportunityId: opportunity.id, accountId: company.id, leadId: lead.id, ownerUserId: otherId, status: 'open',
    })
    expect(moved.dueAt?.getTime()).toBe(DUE)
    const listed = (await listOpportunities(dbHandle.db)).find(row => row.id === opportunity.id)
    expect(listed?.nextActivity?.id).toBe(open.id)
    const onLead = (await listActivities(dbHandle.db, { leadId: lead.id })).map(row => row.id)
    expect(new Set(onLead)).toEqual(new Set([open.id, done.id]))
    expect((await getActivity(dbHandle.db, done.id)).opportunityId).toBeNull()
    expect((await listNotes(dbHandle.db, 'lead', lead.id)).map(row => row.body))
      .toContain('Moved to the opportunity when converted: Call about the gutters')
  })

  it('leaves work of another opportunity or another lead where it is', async () => {
    const lead = await newLead()
    const company = await createCompany(dbHandle.db, { name: 'Elsewhere Co' })
    const elsewhere = await createOpportunity(dbHandle.db, { accountId: company.id, name: 'Elsewhere', ownerUserId: adminId })
    const taken = await createActivity(dbHandle.db, {
      leadId: lead.id, opportunityId: elsewhere.id, ownerUserId: adminId, description: 'Other deal', dueAt: DUE,
    })
    const stranger = await followUp((await newLead('stranger@example.com')).id)
    await convertLead(dbHandle.db, lead.id, adminId)
    expect(await getActivity(dbHandle.db, taken.id)).toEqual(taken)
    expect(await getActivity(dbHandle.db, stranger.id)).toEqual(stranger)
  })

  it('changes nothing when any part of the convert fails', async () => {
    const lead = await newLead()
    const open = await followUp(lead.id)
    const before = await counts()
    // The history note is the last write, so everything else was already written.
    await dbHandle.client.execute(`CREATE TRIGGER refuse_note BEFORE INSERT ON sales_notes BEGIN SELECT RAISE(ABORT, 'refused'); END`)
    await expect(convertLead(dbHandle.db, lead.id, adminId)).rejects.toThrow()
    expect(await counts()).toEqual(before)
    expect(await getLead(dbHandle.db, lead.id)).toEqual(lead)
    expect(await getActivity(dbHandle.db, open.id)).toEqual(open)
  })

  it('makes one opportunity when converted twice at the same moment', async () => {
    const lead = await newLead()
    const open = await followUp(lead.id)
    const before = await counts()
    const results = await Promise.allSettled([
      convertLead(dbHandle.db, lead.id, adminId),
      convertLead(dbHandle.db, lead.id, adminId),
    ])
    const won = results.filter(row => row.status === 'fulfilled')
    expect(won).toHaveLength(1)
    expect(await counts()).toEqual({
      companies: before.companies + 1, contacts: before.contacts + 1, opportunities: before.opportunities + 1,
    })
    expect((await getActivity(dbHandle.db, open.id)).opportunityId).toBe(won[0]!.value.opportunity.id)
    expect((await listNotes(dbHandle.db, 'lead', lead.id)).filter(row => row.body.startsWith('Moved to'))).toHaveLength(1)
    await expect(convertLead(dbHandle.db, lead.id, adminId)).rejects.toThrow(/already converted/)
  })
})

describe('what the customer asked for on the opportunity', () => {
  async function getOpportunityPage(id: number) {
    const handler = (await import('../../server/api/opportunities/[id].get')).default as EventHandler
    const app = createApp()
    app.use(eventHandler((event) => {
      event.context.authUser = { id: adminId }
    }))
    app.use(createRouter().get('/opportunities/:id', handler))
    const response = await toWebHandler(app)(new Request(`http://localhost/opportunities/${id}`))
    return await response.json() as { sourceLead: unknown }
  }

  it('is read from the source lead, and reading it moves no activity left on an earlier lead', async () => {
    const { id } = await submitKeyedLead(dbHandle.db, {
      name: 'Robin Sample', phone: '801-555-0101', message: 'The gutters overflow.', service: 'Gutter repair', timeline: 'This week',
    })
    const { opportunity } = await convertLead(dbHandle.db, id, adminId)
    // An open activity still on the converted lead, as before this change.
    const old = await followUp(id)
    expect((await getOpportunityPage(opportunity.id)).sourceLead).toEqual({
      id, websiteMessage: 'The gutters overflow.', jobService: 'Gutter repair', jobAddress: null, jobZip: null, jobTimeline: 'This week',
    })
    expect(await getActivity(dbHandle.db, old.id)).toEqual(old)
  })

  it('is empty without a source lead', async () => {
    const company = await createCompany(dbHandle.db, { name: 'Outbound Co' })
    const opportunity = await createOpportunity(dbHandle.db, { accountId: company.id, name: 'Outbound', ownerUserId: adminId })
    expect((await getOpportunityPage(opportunity.id)).sourceLead).toBeNull()
  })
})
