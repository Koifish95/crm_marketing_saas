import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, eventHandler, toWebHandler, type EventHandler } from 'h3'
import { eq } from 'drizzle-orm'
import { setUseDbForTests } from '../../server/database'
import { salesActivities, users } from '../../server/database/schema'
import { convertLead, createLead, createNote, getLead, listActivities, listNotes, recordLeadCall } from '../../server/services/sales'
import { leadWebsiteMessage, submitKeyedLead, submitPublicIntake, writePublicIntakeConfig } from '../../server/services/public-intake'
import { TEST_ADMIN_EMAIL, openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
let adminId = 0
let viewerId = 0

beforeEach(async () => {
  dbHandle = await openTestDatabase()
  setUseDbForTests(dbHandle.db)
  const [admin] = await dbHandle.db.select().from(users).where(eq(users.email, TEST_ADMIN_EMAIL))
  adminId = admin!.id
  const stamp = new Date()
  const [viewer] = await dbHandle.db.insert(users).values({
    email: 'reader@local', username: 'reader', displayName: 'Reader', role: 'VIEWER', createdAt: stamp, updatedAt: stamp,
  }).returning()
  viewerId = viewer!.id
})

afterEach(async () => {
  setUseDbForTests(undefined)
  await dbHandle.close()
})

const newLead = (stage: 'new' | 'contacted' | 'qualified' = 'new') =>
  createLead(dbHandle.db, { displayName: 'Casey Sample', phone: '801-555-0100', stage })

describe('one-press call results', () => {
  it.each([
    ['reached', 'Reached them'],
    ['left_message', 'Left a message'],
    ['no_answer', 'No answer'],
  ])('%s saves a completed call for today, a history note, and moves New to Contacted', async (outcome, label) => {
    const lead = await newLead()
    const before = Date.now()
    const result = await recordLeadCall(dbHandle.db, lead.id, outcome, adminId)
    expect(result.lead.stage).toBe('contacted')
    expect((await getLead(dbHandle.db, lead.id)).stage).toBe('contacted')
    const activities = await listActivities(dbHandle.db, { leadId: lead.id })
    expect(activities).toHaveLength(1)
    expect(activities[0]).toMatchObject({ type: 'call', status: 'completed', outcome, ownerUserId: adminId })
    expect(activities[0]!.completedAt!.getTime()).toBeGreaterThanOrEqual(before)
    expect(activities[0]!.dueAt!.getTime()).toBeGreaterThanOrEqual(before)
    const notes = await listNotes(dbHandle.db, 'lead', lead.id)
    expect(notes.map(note => note.body)).toEqual([`Call: ${label}. Moved from New to Contacted.`])
  })

  it('leaves later stages alone, including Converted', async () => {
    const qualified = await newLead('qualified')
    expect((await recordLeadCall(dbHandle.db, qualified.id, 'reached', adminId)).lead.stage).toBe('qualified')
    expect((await listNotes(dbHandle.db, 'lead', qualified.id))[0]!.body).toBe('Call: Reached them.')
    const converted = await newLead()
    await convertLead(dbHandle.db, converted.id, adminId)
    expect((await recordLeadCall(dbHandle.db, converted.id, 'no_answer', adminId)).lead.stage).toBe('converted')
  })

  it('saves nothing when any part fails', async () => {
    const lead = await newLead()
    await expect(recordLeadCall(dbHandle.db, lead.id, 'meeting_held', adminId)).rejects.toThrow(/Reached them/)
    await expect(recordLeadCall(dbHandle.db, lead.id + 999, 'reached', adminId)).rejects.toThrow(/not found/)
    // The note is the last write, so this fails after the activity and the stage were written.
    await dbHandle.client.execute(`CREATE TRIGGER refuse_note BEFORE INSERT ON sales_notes BEGIN SELECT RAISE(ABORT, 'refused'); END`)
    await expect(recordLeadCall(dbHandle.db, lead.id, 'reached', adminId)).rejects.toThrow()
    expect(await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.leadId, lead.id))).toEqual([])
    expect((await getLead(dbHandle.db, lead.id)).stage).toBe('new')
  })
})

describe('call result route', () => {
  async function post(userId: number, leadId: number, body: unknown) {
    const handler = (await import('../../server/api/leads/[id]/call.post')).default as EventHandler
    const app = createApp()
    app.use(eventHandler((event) => {
      event.context.authUser = { id: userId }
    }))
    app.use(createRouter().post('/leads/:id/call', handler))
    const response = await toWebHandler(app)(new Request(`http://localhost/leads/${leadId}/call`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))
    return response.status
  }

  it('refuses a person without Manage Sales and saves nothing', async () => {
    const lead = await newLead()
    expect(await post(viewerId, lead.id, { outcome: 'reached' })).toBe(403)
    expect(await post(0, lead.id, { outcome: 'reached' })).toBe(401)
    expect(await listActivities(dbHandle.db, { leadId: lead.id })).toEqual([])
    expect((await getLead(dbHandle.db, lead.id)).stage).toBe('new')
  })

  it('accepts the three results from a person with Manage Sales and refuses others', async () => {
    const lead = await newLead()
    for (const outcome of ['reached', 'left_message', 'no_answer']) {
      expect(await post(adminId, lead.id, { outcome })).toBe(200)
    }
    expect(await post(adminId, lead.id, { outcome: 'no_show' })).toBe(400)
    expect(await post(adminId, lead.id + 999, { outcome: 'reached' })).toBe(404)
    expect(await listActivities(dbHandle.db, { leadId: lead.id })).toHaveLength(3)
  })
})

describe('website message on a lead', () => {
  it('reads the keyed website form message, and nothing when none was sent', async () => {
    const sent = await submitKeyedLead(dbHandle.db, { name: 'Robin Sample', phone: '801-555-0101', message: 'Haul a couch.\nGround floor.' })
    expect(await leadWebsiteMessage(dbHandle.db, sent.id)).toBe('Haul a couch.\nGround floor.')
    const blank = await submitKeyedLead(dbHandle.db, { name: 'Jo Sample', phone: '801-555-0102' })
    expect(await leadWebsiteMessage(dbHandle.db, blank.id)).toBeNull()
  })

  it('reads the public form message but not the system notes around it', async () => {
    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, adminId)
    const submit = async (idempotencyKey: string, message?: string) => {
      await submitPublicIntake(dbHandle.db, {
        idempotencyKey,
        values: { firstName: 'Sky', lastName: 'Sample', email: 'sky@example.com', message },
      })
      const rows = await dbHandle.client.execute('SELECT max(id) AS id FROM sales_leads')
      return Number(rows.rows[0]!.id)
    }
    const quiet = await submit('lead-message-1')
    const written = await submit('lead-message-2', 'Need two rooms painted.')
    const repeat = await submit('lead-message-3')
    // `quiet` now also carries the "Possible duplicate public inquiry" notes from the later two.
    expect(await leadWebsiteMessage(dbHandle.db, quiet)).toBeNull()
    expect(await leadWebsiteMessage(dbHandle.db, written)).toBe('Need two rooms painted.')
    expect(await leadWebsiteMessage(dbHandle.db, repeat)).toBeNull()
  })

  it('keeps a public form message that reads like a system note', async () => {
    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, adminId)
    const submit = async (message?: string) => {
      await submitPublicIntake(dbHandle.db, {
        values: { firstName: 'Sky', lastName: 'Sample', email: 'sky@example.com', message },
      })
      const rows = await dbHandle.client.execute('SELECT max(id) AS id FROM sales_leads')
      return Number(rows.rows[0]!.id)
    }
    const first = await submit('Email notification: please email me before arriving')
    const messages = [
      `Possible duplicate of Lead #${first} (I sent this twice)`,
      'Possible duplicate of Lead #9999 (not sure)',
      'Possible duplicate public inquiry created Lead #9999 (sorry)',
    ]
    for (const message of messages) {
      expect(await leadWebsiteMessage(dbHandle.db, await submit(message))).toBe(message)
    }
    expect(await leadWebsiteMessage(dbHandle.db, await submit())).toBeNull()
    expect(await leadWebsiteMessage(dbHandle.db, first)).toBe('Email notification: please email me before arriving')
  })

  it('a staff-made lead has none, whatever staff write in History', async () => {
    const lead = await newLead()
    await createNote(dbHandle.db, { recordKind: 'lead', recordId: lead.id, body: 'Website inquiry: typed by staff', authorUserId: adminId })
    expect(await leadWebsiteMessage(dbHandle.db, lead.id)).toBeNull()
  })
})
