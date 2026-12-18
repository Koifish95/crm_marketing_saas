import { afterEach, describe, expect, it } from 'vitest'
import { salesDashboard } from '../../server/services/reporting'
import {
  createActivity,
  createCompany,
  createLead,
  createOpportunity,
  listActivities,
  updateActivity,
} from '../../server/services/sales'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'
import { activityQueueBucket } from '../../shared/utils/queue'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

describe('Daily work queues and dashboard', () => {
  it('treats Denver calendar days as the overdue and due-today boundary', () => {
    const nowMs = Date.parse('2026-12-18T18:00:00Z')
    expect(activityQueueBucket({
      status: 'open',
      dueAt: Date.parse('2026-12-18T06:30:00Z'),
      nowMs,
    })).toBe('overdue')
    expect(activityQueueBucket({
      status: 'open',
      dueAt: Date.parse('2026-12-18T15:00:00Z'),
      nowMs,
    })).toBe('due_today')
    expect(activityQueueBucket({
      status: 'open',
      dueAt: Date.parse('2026-12-19T15:00:00Z'),
      nowMs,
    })).toBe('upcoming')
  })

  it('reports zero overdue and due-today counts when nothing is due', async () => {
    dbHandle = await openTestDatabase()
    const report = await salesDashboard(dbHandle.db, {
      preset: 'this_month',
      nowMs: Date.parse('2026-01-01T18:00:00Z'),
    })
    expect(report.current.activities.overdue).toBe(0)
    expect(report.current.activities.dueToday).toBe(0)
    expect(report.work.overdue).toEqual([])
    expect(report.work.dueToday).toEqual([])
  })

  it('filters overdue and due-today queues, then completes a task with a follow-up', async () => {
    dbHandle = await openTestDatabase()
    const nowMs = Date.parse('2026-12-18T18:00:00Z')
    const company = await createCompany(dbHandle.db, { name: 'Queue Fixture Co' })
    const opportunity = await createOpportunity(dbHandle.db, {
      accountId: company.id,
      name: 'Queue fixture deal',
      ownerUserId: await ownerId(),
    })
    const lead = await createLead(dbHandle.db, {
      displayName: 'Queue Fixture Lead',
      email: 'queue-fixture@example.com',
      ownerUserId: await ownerId(),
    })
    const overdue = await createActivity(dbHandle.db, {
      opportunityId: opportunity.id,
      ownerUserId: await ownerId(),
      type: 'call',
      description: 'Overdue fixture call',
      dueAt: Date.parse('2026-12-17T18:00:00Z'),
    })
    const dueToday = await createActivity(dbHandle.db, {
      leadId: lead.id,
      ownerUserId: await ownerId(),
      type: 'email',
      description: 'Due today fixture email',
      dueAt: Date.parse('2026-12-18T16:00:00Z'),
    })
    const later = await createActivity(dbHandle.db, {
      opportunityId: opportunity.id,
      ownerUserId: await ownerId(),
      type: 'task',
      description: 'Upcoming fixture task',
      dueAt: Date.parse('2026-12-22T18:00:00Z'),
    })

    const overdueQueue = await listActivities(dbHandle.db, { queue: 'overdue', nowMs })
    expect(overdueQueue.map(row => row.id)).toContain(overdue.id)
    expect(overdueQueue.map(row => row.id)).not.toContain(dueToday.id)
    expect(overdueQueue.map(row => row.id)).not.toContain(later.id)

    const dueTodayQueue = await listActivities(dbHandle.db, { queue: 'due_today', nowMs })
    expect(dueTodayQueue.map(row => row.id)).toContain(dueToday.id)
    expect(dueTodayQueue.map(row => row.id)).not.toContain(overdue.id)

    const mine = await listActivities(dbHandle.db, { queue: 'overdue', ownerUserId: await ownerId(), nowMs })
    expect(mine.some(row => row.id === overdue.id)).toBe(true)

    const report = await salesDashboard(dbHandle.db, { preset: 'this_year', nowMs })
    expect(report.current.activities.overdue).toBeGreaterThan(0)
    expect(report.work.overdue.some(row => row.id === overdue.id && row.opportunityId === opportunity.id)).toBe(true)
    expect(report.work.dueToday.some(row => row.id === dueToday.id && row.leadId === lead.id && row.leadName === 'Queue Fixture Lead')).toBe(true)

    const completed = await updateActivity(dbHandle.db, overdue.id, {
      completed: true,
      outcome: 'no_answer',
      notes: 'No answer on the fixture call.',
      nextActivity: {
        type: 'call',
        description: 'Retry fixture call',
        dueAt: Date.parse('2026-12-19T18:00:00Z'),
      },
    })
    expect(completed.status).toBe('completed')
    expect(completed.nextActivity?.description).toBe('Retry fixture call')
    const after = await listActivities(dbHandle.db, { queue: 'overdue', nowMs })
    expect(after.some(row => row.id === overdue.id)).toBe(false)
  })
})
