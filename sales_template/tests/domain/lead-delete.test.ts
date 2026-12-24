import { randomUUID } from 'node:crypto'
import { readFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, createRouter, eventHandler, toWebHandler, type EventHandler } from 'h3'
import { createClient } from '@libsql/client'
import { eq } from 'drizzle-orm'
import { setUseDbForTests } from '../../server/database'
import { salesActivities, salesLeads, salesNotes, users } from '../../server/database/schema'
import {
  convertLead,
  createActivity,
  createCompany,
  createLead,
  createNote,
  createOpportunity,
  deleteLead,
  getLead,
  listActivities,
  listLeads,
  listNotes,
  listWaitingNewLeads,
  recordLeadCall,
  restoreLead,
  updateActivity,
  updateLead,
} from '../../server/services/sales'
import { isKnownSpamSender, setLeadScreening, writeLeadScreeningSettings } from '../../server/services/lead-screening'
import { runSuspiciousDigest } from '../../server/services/lead-digest'
import { salesDashboard } from '../../server/services/reporting'
import { submitKeyedLead, submitPublicIntake, writePublicIntakeConfig } from '../../server/services/public-intake'
import { TEST_ADMIN_EMAIL, openTestDatabase } from '../helpers/db'
import '../../shared/utils/access-rights'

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
    email: 'reader-delete@local', username: 'reader-delete', displayName: 'Reader', role: 'VIEWER', createdAt: stamp, updatedAt: stamp,
  }).returning()
  viewerId = viewer!.id
})

afterEach(async () => {
  setUseDbForTests(undefined)
  await dbHandle.close()
})

const newLead = (name = 'Casey Sample', email = 'casey-delete@example.com') =>
  createLead(dbHandle.db, { displayName: name, email, phone: '801-555-0190' })

async function applyMigrationSql(client: ReturnType<typeof createClient>, tag: string) {
  const sql = readFileSync(new URL(`../../drizzle/migrations/${tag}.sql`, import.meta.url), 'utf8')
  for (const statement of sql.split('--> statement-breakpoint')) {
    const trimmed = statement.trim()
    if (trimmed) {
      await client.execute(trimmed)
    }
  }
}

describe('lead delete migration', () => {
  it('adds nullable deleted columns to a database that already holds leads', async () => {
    const file = join(tmpdir(), `sales-migrate-${randomUUID()}.sqlite`)
    const client = createClient({ url: `file:${file}` })
    try {
      await client.execute('PRAGMA foreign_keys = ON')
      const journal = JSON.parse(readFileSync(new URL('../../drizzle/migrations/meta/_journal.json', import.meta.url), 'utf8')) as {
        entries: Array<{ tag: string }>
      }
      for (const entry of journal.entries) {
        if (entry.tag === '0014_sales_lead_deleted') {
          break
        }
        await applyMigrationSql(client, entry.tag)
      }
      const now = Date.now()
      await client.execute({
        sql: 'INSERT INTO sales_leads (display_name, email, stage, screening, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        args: ['Existing Lead', 'existing@example.com', 'contacted', 'suspicious', now, now],
      })
      await applyMigrationSql(client, '0014_sales_lead_deleted')
      const rows = await client.execute('SELECT display_name, stage, screening, deleted_at, deleted_by_user_id FROM sales_leads')
      expect(rows.rows).toHaveLength(1)
      expect(rows.rows[0]).toMatchObject({
        display_name: 'Existing Lead',
        stage: 'contacted',
        screening: 'suspicious',
        deleted_at: null,
        deleted_by_user_id: null,
      })
      const indexes = await client.execute(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'sales_leads_deleted_at_idx'`)
      expect(indexes.rows).toHaveLength(1)
      const foreignKeys = await client.execute('PRAGMA foreign_key_list(sales_leads)')
      expect(foreignKeys.rows.some(row => row.from === 'deleted_by_user_id' && row.table === 'users')).toBe(true)
    } finally {
      client.close()
      try {
        unlinkSync(file)
      } catch {
        // Windows may keep a lock briefly.
      }
    }
  })
})

describe('delete and restore a lead', () => {
  it('marks the lead deleted, keeps the row, notes and activities, and leaves stage and screening', async () => {
    const lead = await newLead()
    await createNote(dbHandle.db, { recordKind: 'lead', recordId: lead.id, body: 'Called once.', authorUserId: adminId })
    const activity = await createActivity(dbHandle.db, {
      leadId: lead.id,
      ownerUserId: adminId,
      type: 'call',
      description: 'Follow up',
      dueAt: Date.now() + 86_400_000,
    })
    const before = await getLead(dbHandle.db, lead.id)
    const deleted = await deleteLead(dbHandle.db, lead.id, adminId)
    expect(deleted.deletedAt).not.toBeNull()
    expect(deleted.deletedByUserId).toBe(adminId)
    expect(deleted.stage).toBe(before.stage)
    expect(deleted.screening).toBe(before.screening)

    const [row] = await dbHandle.db.select().from(salesLeads).where(eq(salesLeads.id, lead.id))
    expect(row).toBeTruthy()
    expect(row!.deletedAt).not.toBeNull()
    const notes = await listNotes(dbHandle.db, 'lead', lead.id)
    expect(notes.some(note => note.body === 'Called once.')).toBe(true)
    expect(notes.some(note => note.body.startsWith('Deleted by '))).toBe(true)
    const activities = await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.id, activity.id))
    expect(activities).toHaveLength(1)
    expect(activities[0]!.status).toBe('open')
    expect((await dbHandle.db.select().from(salesNotes).where(eq(salesNotes.recordId, lead.id))).length).toBeGreaterThan(0)
  })

  it('does nothing and is not an error when delete or restore is repeated', async () => {
    const lead = await newLead()
    await deleteLead(dbHandle.db, lead.id, adminId)
    const first = await getLead(dbHandle.db, lead.id)
    await deleteLead(dbHandle.db, lead.id, adminId)
    const second = await getLead(dbHandle.db, lead.id)
    expect(second.deletedAt?.getTime()).toBe(first.deletedAt?.getTime())
    expect((await listNotes(dbHandle.db, 'lead', lead.id)).filter(note => note.body.startsWith('Deleted by '))).toHaveLength(1)

    await restoreLead(dbHandle.db, lead.id, adminId)
    await restoreLead(dbHandle.db, lead.id, adminId)
    expect((await getLead(dbHandle.db, lead.id)).deletedAt).toBeNull()
    expect((await listNotes(dbHandle.db, 'lead', lead.id)).filter(note => note.body.startsWith('Restored by '))).toHaveLength(1)
  })

  it('refuses to delete a converted lead and names the opportunity', async () => {
    const lead = await newLead()
    const converted = await convertLead(dbHandle.db, lead.id, adminId)
    await expect(deleteLead(dbHandle.db, lead.id, adminId)).rejects.toThrow(/became an opportunity/)
    expect((await getLead(dbHandle.db, lead.id)).deletedAt).toBeNull()
    expect(converted.opportunity.id).toBeGreaterThan(0)
  })

  it('refuses edits, stage, screening, convert, calls and new activities until restore', async () => {
    const lead = await newLead()
    await deleteLead(dbHandle.db, lead.id, adminId)
    await expect(updateLead(dbHandle.db, lead.id, { displayName: 'Nope' })).rejects.toThrow(/deleted/)
    await expect(updateLead(dbHandle.db, lead.id, { stage: 'contacted' })).rejects.toThrow(/deleted/)
    await expect(setLeadScreening(dbHandle.db, lead.id, 'spam', adminId)).rejects.toThrow(/deleted/)
    await expect(convertLead(dbHandle.db, lead.id, adminId)).rejects.toThrow(/deleted/)
    await expect(recordLeadCall(dbHandle.db, lead.id, 'reached', adminId)).rejects.toThrow(/deleted/)
    await expect(createActivity(dbHandle.db, {
      leadId: lead.id,
      ownerUserId: adminId,
      description: 'Should not save',
      dueAt: Date.now(),
    })).rejects.toThrow(/deleted/)
    await expect(createNote(dbHandle.db, {
      recordKind: 'lead',
      recordId: lead.id,
      body: 'Should not save',
      authorUserId: adminId,
    })).rejects.toThrow(/deleted/)
    await restoreLead(dbHandle.db, lead.id, adminId)
    expect((await updateLead(dbHandle.db, lead.id, { displayName: 'Casey Restored' })).displayName).toBe('Casey Restored')
  })

  it('hides deleted leads from the default list and from search, and can show only or include them', async () => {
    const keep = await newLead('Keep Visible', 'keep-visible@example.com')
    const gone = await newLead('Gone Away', 'gone-away@example.com')
    await deleteLead(dbHandle.db, gone.id, adminId)
    expect((await listLeads(dbHandle.db, { search: 'Gone' })).map(row => row.id)).toEqual([])
    expect((await listLeads(dbHandle.db, { search: 'Keep' })).map(row => row.id)).toEqual([keep.id])
    expect((await listLeads(dbHandle.db, { deleted: 'only', search: 'Gone' })).map(row => row.id)).toEqual([gone.id])
    const both = await listLeads(dbHandle.db, { deleted: 'include', search: 'example.com' })
    expect(both.map(row => row.id)).toEqual(expect.arrayContaining([keep.id, gone.id]))
    expect((await listLeads(dbHandle.db, { search: 'example.com' })).map(row => row.id)).not.toContain(gone.id)
  })

  it('leaves deleted leads out of waiting leads, stage counts, the digest and open activity queues', async () => {
    await writeLeadScreeningSettings(dbHandle.db, {
      serviceAreaZipPrefixes: ['84'],
      serviceAreaStates: ['UT'],
      digestHour: 0,
      digestTimeZone: 'UTC',
    }, null)
    const waiting = await createLead(dbHandle.db, { displayName: 'Waiting Gone', email: 'waiting-gone@example.com' })
    const suspicious = await submitKeyedLead(dbHandle.db, {
      name: 'Far Away',
      email: 'far-delete@example.com',
      phone: '307-555-0102',
      message: 'Hello, I\'d like to know if you are available for Demolition and Hauling, please kindly reply, Thank you.',
      source: 'website',
    })
    const lead = await newLead('Queue Gone', 'queue-gone@example.com')
    const leadOnly = await createActivity(dbHandle.db, {
      leadId: lead.id,
      ownerUserId: adminId,
      description: 'Lead only task',
      dueAt: Date.now() - 86_400_000,
    })
    const company = await createCompany(dbHandle.db, { name: 'Shared Work Co' })
    const opportunity = await createOpportunity(dbHandle.db, {
      accountId: company.id,
      name: 'Shared work',
      ownerUserId: adminId,
    })
    const shared = await createActivity(dbHandle.db, {
      leadId: lead.id,
      opportunityId: opportunity.id,
      ownerUserId: adminId,
      description: 'Shared with opportunity',
      dueAt: Date.now() - 86_400_000,
    })

    await deleteLead(dbHandle.db, waiting.id, adminId)
    await deleteLead(dbHandle.db, suspicious.id, adminId)
    await deleteLead(dbHandle.db, lead.id, adminId)

    expect((await listWaitingNewLeads(dbHandle.db)).items.some(row => row.id === waiting.id)).toBe(false)
    const dashboard = await salesDashboard(dbHandle.db, { preset: 'this_month' })
    expect(dashboard.current.leadsByStage.new).toBe(
      (await listLeads(dbHandle.db, { stage: 'new', screening: 'all' })).filter(row => row.screening !== 'spam').length,
    )
    expect((await listActivities(dbHandle.db, { queue: 'overdue' })).some(row => row.id === leadOnly.id)).toBe(false)
    expect((await listActivities(dbHandle.db, { queue: 'overdue' })).some(row => row.id === shared.id)).toBe(true)
    expect((await listActivities(dbHandle.db, { leadId: lead.id })).some(row => row.id === leadOnly.id)).toBe(true)
    expect((await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.id, leadOnly.id)))[0]!.status).toBe('open')

    const sent: unknown[] = []
    const digest = await runSuspiciousDigest(dbHandle.db, {
      nowMs: Date.now(),
      config: { apiKey: 'k', from: 'Nuxxion <n@example.com>', to: ['admin@example.com'], origin: 'https://example.com', appName: 'Test' },
      fetchImpl: (async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body))
        return new Response('{}', { status: 200 })
      }) as unknown as typeof fetch,
    })
    expect(digest).toMatchObject({ ran: true, sent: 0 })
    expect(sent).toHaveLength(0)

    await restoreLead(dbHandle.db, lead.id, adminId)
    expect((await listActivities(dbHandle.db, { queue: 'overdue' })).some(row => row.id === leadOnly.id)).toBe(true)
    expect(shared.id).toBeGreaterThan(0)
  })

  it('does not save a completion when scheduling the next activity would attach it to a deleted lead', async () => {
    const lead = await newLead('Shared Follow Up', 'shared-follow@example.com')
    const company = await createCompany(dbHandle.db, { name: 'Follow Up Co' })
    const opportunity = await createOpportunity(dbHandle.db, {
      accountId: company.id,
      name: 'Follow up work',
      ownerUserId: adminId,
    })
    const shared = await createActivity(dbHandle.db, {
      leadId: lead.id,
      opportunityId: opportunity.id,
      ownerUserId: adminId,
      type: 'call',
      description: 'Shared call',
      dueAt: Date.now() - 86_400_000,
    })
    const leadOnly = await createActivity(dbHandle.db, {
      leadId: lead.id,
      ownerUserId: adminId,
      type: 'call',
      description: 'Lead only call',
      dueAt: Date.now() - 86_400_000,
    })
    await deleteLead(dbHandle.db, lead.id, adminId)

    await expect(updateActivity(dbHandle.db, shared.id, {
      completed: true,
      outcome: 'no_answer',
      nextActivity: {
        type: 'call',
        description: 'Try again',
        dueAt: Date.now() + 86_400_000,
      },
    })).rejects.toThrow(/deleted/)
    const [sharedAfter] = await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.id, shared.id))
    expect(sharedAfter!.status).toBe('open')
    expect(sharedAfter!.completedAt).toBeNull()
    expect((await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.leadId, lead.id))).length).toBe(2)

    await expect(updateActivity(dbHandle.db, leadOnly.id, {
      completed: true,
      outcome: 'no_answer',
    })).rejects.toThrow(/deleted/)
    const [leadOnlyAfter] = await dbHandle.db.select().from(salesActivities).where(eq(salesActivities.id, leadOnly.id))
    expect(leadOnlyAfter!.status).toBe('open')

    const completed = await updateActivity(dbHandle.db, shared.id, {
      completed: true,
      outcome: 'no_answer',
    })
    expect(completed.status).toBe('completed')
  })

  it('keeps counting deleted leads in period, source, campaign and conversion figures', async () => {
    const { createCampaign } = await import('../../server/services/acquisition')
    const campaign = await createCampaign(dbHandle.db, { name: 'Spring gutters', status: 'active' })
    const kept = await createLead(dbHandle.db, {
      displayName: 'Counted Still',
      email: 'counted-still@example.com',
      campaignId: campaign.id,
    })
    const converted = await createLead(dbHandle.db, {
      displayName: 'Converted Still',
      email: 'converted-still@example.com',
      campaignId: campaign.id,
    })
    await convertLead(dbHandle.db, converted.id, adminId)
    const before = await salesDashboard(dbHandle.db, { preset: 'this_month' })
    await deleteLead(dbHandle.db, kept.id, adminId)
    const after = await salesDashboard(dbHandle.db, { preset: 'this_month' })
    expect(after.period.newLeads).toBe(before.period.newLeads)
    expect(after.period.leadToOpportunity).toBe(before.period.leadToOpportunity)
    expect(after.period.deletedLeadsCounted).toBe(true)
    expect(after.sources.reduce((sum, row) => sum + row.leads, 0)).toBe(before.sources.reduce((sum, row) => sum + row.leads, 0))
    expect(after.campaigns.find(row => row.id === campaign.id)?.leads).toBe(
      before.campaigns.find(row => row.id === campaign.id)?.leads,
    )
  })

  it('creates a new lead when a deleted person writes again, points at the earlier lead, and still honours the idempotency key', async () => {
    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, adminId)
    const first = await submitKeyedLead(dbHandle.db, {
      name: 'Robin Return',
      email: 'robin-return@example.com',
      phone: '801-555-0177',
      message: 'Please haul a sofa.',
      source: 'website',
    }, 'robin-key-1')
    await deleteLead(dbHandle.db, first.id, adminId)
    const replay = await submitKeyedLead(dbHandle.db, {
      name: 'Robin Return',
      email: 'robin-return@example.com',
      phone: '801-555-0177',
      message: 'Please haul a sofa.',
      source: 'website',
    }, 'robin-key-1')
    expect(replay.replay).toBe(true)
    expect(replay.id).toBe(first.id)

    const again = await submitKeyedLead(dbHandle.db, {
      name: 'Robin Return',
      email: 'robin-return@example.com',
      phone: '801-555-0177',
      message: 'Writing again about the sofa.',
      source: 'website',
    }, 'robin-key-2')
    expect(again.replay).toBe(false)
    expect(again.id).not.toBe(first.id)
    const created = await getLead(dbHandle.db, again.id)
    expect(created.possibleDuplicateLeadId).toBe(first.id)
    expect((await getLead(dbHandle.db, first.id)).deletedAt).not.toBeNull()

    const publicFirst = await submitPublicIntake(dbHandle.db, {
      idempotencyKey: 'public-return-0001',
      values: { firstName: 'Avery', lastName: 'Return', email: 'avery-return@example.com' },
    })
    expect(publicFirst.replay).toBe(false)
    const publicLead = (await listLeads(dbHandle.db, { search: 'Avery Return' }))[0]!
    await deleteLead(dbHandle.db, publicLead.id, adminId)
    await submitPublicIntake(dbHandle.db, {
      idempotencyKey: 'public-return-0002',
      values: { firstName: 'Avery', lastName: 'Return', email: 'avery-return@example.com' },
    })
    const publicAgain = (await listLeads(dbHandle.db, { search: 'Avery Return' }))[0]!
    expect(publicAgain.possibleDuplicateLeadId).toBe(publicLead.id)
  })

  it('still treats a deleted spam lead as a known spam sender', async () => {
    const spam = await submitKeyedLead(dbHandle.db, {
      name: 'Pitch Seller',
      email: 'pitch-delete@example.com',
      phone: '555-555-0199',
      message: 'We provide a receptionist answering service and more leads for your business.',
      source: 'website',
    })
    expect((await getLead(dbHandle.db, spam.id)).screening).toBe('spam')
    await deleteLead(dbHandle.db, spam.id, adminId)
    expect(await isKnownSpamSender(dbHandle.db, { email: 'pitch-delete@example.com' })).toBe(true)
    const again = await submitKeyedLead(dbHandle.db, {
      name: 'Pitch Seller',
      email: 'pitch-delete@example.com',
      message: 'Just checking in.',
      source: 'website',
    })
    expect((await getLead(dbHandle.db, again.id)).screening).toBe('spam')
  })
})

describe('delete and restore routes', () => {
  async function post(path: string, userId: number, leadId: number) {
    const handler = (await import(path)).default as EventHandler
    const app = createApp()
    app.use(eventHandler((event) => {
      event.context.authUser = { id: userId }
    }))
    const route = path.includes('restore') ? '/leads/:id/restore' : '/leads/:id/delete'
    app.use(createRouter().post(route, handler))
    const response = await toWebHandler(app)(new Request(`http://localhost/leads/${leadId}/${path.includes('restore') ? 'restore' : 'delete'}`, {
      method: 'POST',
    }))
    return response.status
  }

  it('refuses a person without Manage Sales', async () => {
    const lead = await newLead()
    expect(await post('../../server/api/leads/[id]/delete.post', viewerId, lead.id)).toBe(403)
    expect(await post('../../server/api/leads/[id]/delete.post', 0, lead.id)).toBe(401)
    expect((await getLead(dbHandle.db, lead.id)).deletedAt).toBeNull()
  })

  it('lets Manage Sales delete and restore', async () => {
    const lead = await newLead()
    expect(await post('../../server/api/leads/[id]/delete.post', adminId, lead.id)).toBe(200)
    expect((await getLead(dbHandle.db, lead.id)).deletedAt).not.toBeNull()
    expect(await post('../../server/api/leads/[id]/restore.post', adminId, lead.id)).toBe(200)
    expect((await getLead(dbHandle.db, lead.id)).deletedAt).toBeNull()
  })
})
