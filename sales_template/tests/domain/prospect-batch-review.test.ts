import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { upsertAppSetting } from '@crm/core/server/services/app-settings'
import { salesProspects, users } from '../../server/database/schema'
import { readProspectDeskConfig, writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { createFixtureMailbox } from '../../server/services/prospect-mailbox'
import { listDeskProspects, prospectDeskSummary, prospectSendingHold, resumeProspectSending, runProspectTick, startProspectSending } from '../../server/services/prospect-outreach'
import { approveProspect, approveProspects, createManualProspect } from '../../server/services/prospects'
import { PROSPECT_DESK_SETTING_KEY, SENDING_HELD_REASON, baseProspectDeskConfig, type ProspectDeskConfig } from '../../shared/utils/prospect-desk'
import { openTestDatabase } from '../helpers/db'

vi.mock('../../server/database', async importOriginal => ({
  ...(await importOriginal<typeof import('../../server/database')>()),
  useDb: () => dbHandle!.db,
}))

const MONDAY = Date.parse('2026-10-05T16:00:00.000Z')
const DAY = 86_400_000
const ADDRESS = '1 Example St, Lehi, UT 84043'

const READY: Partial<ProspectDeskConfig> = {
  enabled: true,
  postalAddress: ADDRESS,
  smtpHost: 'smtp.example.com',
  imapHost: 'imap.example.com',
  mailboxUsername: 'owner@example.com',
  mailboxPassword: 'made-up',
  secondTouchDays: 3,
  thirdTouchDays: 9,
}

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

beforeEach(async () => {
  dbHandle = await openTestDatabase()
})

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

const save = (input: Partial<ProspectDeskConfig>) => writeProspectDeskConfig(dbHandle!.db, input, null)
const tick = (mailbox = createFixtureMailbox(), nowMs = MONDAY) => runProspectTick(dbHandle!.db, { nowMs, mailbox })

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

async function add(name: string) {
  const host = `${name.toLowerCase().replaceAll(' ', '-')}.example`
  const { prospect } = await createManualProspect(dbHandle!.db, {
    name, website: `https://${host}`, city: 'Lehi', state: 'UT', email: `info@${host}`, source: 'openstreetmap', externalId: name,
  })
  return prospect.id
}

async function approved(name: string) {
  const id = await add(name)
  await approveProspect(dbHandle!.db, id, await ownerId())
  return id
}

// A desk row as saved before the start-sending step existed.
async function legacyRow(overrides: Partial<ProspectDeskConfig>) {
  const { sendingStarted: _new, ...config } = { ...baseProspectDeskConfig(), ...READY, ...overrides }
  await upsertAppSetting(dbHandle!.db, PROSPECT_DESK_SETTING_KEY, JSON.stringify(config), null)
}

describe('batch review', () => {
  it('shows all three touches word for word as they are later sent', async () => {
    await save({ ...READY, fromName: 'Scott' })
    const id = await add('Oak Lawn')
    const [item] = await listDeskProspects(dbHandle!.db, 'awaiting_approval')
    expect(item).toMatchObject({ name: 'Oak Lawn', city: 'Lehi', review: { to: 'info@oak-lawn.example', blockedReason: null } })
    const touches = item!.review!.touches
    expect(touches.map(touch => [touch.step, touch.daysAfterFirst])).toEqual([[1, 0], [2, 3], [3, 9]])
    for (const touch of touches) {
      expect(touch.body).toContain(ADDRESS)
      expect(touch.body).toContain('Reply stop and I will not email you again.')
      expect(`${touch.subject}${touch.body}`).not.toContain('{{')
    }
    expect(touches[0]!.body).toContain('Oak Lawn in Lehi')

    await approveProspect(dbHandle!.db, id, await ownerId())
    await startProspectSending(dbHandle!.db, null)
    const mailbox = createFixtureMailbox()
    for (const day of [0, 3, 9]) {
      expect((await tick(mailbox, MONDAY + day * DAY)).sent).toBe(1)
    }
    expect(mailbox.sent.map(mail => ({ to: mail.to, subject: mail.subject, body: mail.text })))
      .toEqual(touches.map(touch => ({ to: item!.review!.to, subject: touch.subject, body: touch.body })))
    expect(mailbox.sent[0]).toMatchObject({ fromName: 'Scott', fromAddress: 'owner@example.com' })
  })

  it('blocks a missing city, an unknown token, a missing email and a missing address, and refuses to approve them', async () => {
    await save(READY)
    const good = await add('Good Lawn')
    const noCity = await add('No City Lawn')
    const noEmail = await add('No Email Lawn')
    await dbHandle!.db.update(salesProspects).set({ city: null }).where(eq(salesProspects.id, noCity))
    await dbHandle!.db.update(salesProspects).set({ email: null }).where(eq(salesProspects.id, noEmail))
    const reasons = async () => new Map((await listDeskProspects(dbHandle!.db, 'awaiting_approval')).map(row => [row.id, row.review!.blockedReason]))

    const first = await reasons()
    expect(first.get(good)).toBeNull()
    expect(first.get(noCity)).toBe('No city is saved, and touch 1 uses {{city}}.')
    expect(first.get(noEmail)).toBe('No email address is saved.')
    await expect(approveProspect(dbHandle!.db, noCity, await ownerId())).rejects.toThrow('No city is saved')

    // Settings refuse unknown tokens now, but a row saved earlier can still hold one, in any touch.
    const templates = baseProspectDeskConfig().templates
    templates[2] = { subject: 'Bye', body: 'Hi {{owner}} {{address}}' }
    await legacyRow({ templates })
    expect((await reasons()).get(good)).toBe('Touch 3 has a placeholder that cannot be filled in: {{owner}}.')
    expect(await approveProspects(dbHandle!.db, [good], await ownerId())).toEqual({ approved: [], skipped: [good] })

    await legacyRow({ postalAddress: '' })
    expect((await reasons()).get(good)).toContain('The postal address is empty.')

    await legacyRow({})
    expect(await approveProspects(dbHandle!.db, [good, noCity, noEmail], await ownerId())).toEqual({ approved: [good], skipped: [noCity, noEmail] })
  })
})

describe('start-sending hold', () => {
  it.each([
    ['the first postal address', { postalAddress: '' }, { postalAddress: ADDRESS }],
    ['the mailbox password', { mailboxPassword: '' }, { mailboxPassword: 'made-up' }],
    ['turning the desk on', { enabled: false }, { enabled: true }],
  ])('saving %s holds sending until Start sending', async (_name, before, change) => {
    await save(READY)
    await approved('Held Lawn')
    await legacyRow(before)
    await save(change)
    const mailbox = createFixtureMailbox()
    expect(await tick(mailbox)).toMatchObject({ sent: 0, blockReason: SENDING_HELD_REASON })
    expect(await prospectSendingHold(dbHandle!.db)).toEqual({ held: true, approved: 1, inSequence: 0 })
    const summary = await prospectDeskSummary(dbHandle!.db, MONDAY)
    expect(summary).toMatchObject({ blockReason: SENDING_HELD_REASON, sending: { held: true, approved: 1 } })

    // Another save, even one that claims to start, does not start it.
    await save({ dailyCap: 6, sendingStarted: true })
    expect((await tick(mailbox)).sent).toBe(0)

    expect(await startProspectSending(dbHandle!.db, null)).toMatchObject({ held: false })
    expect((await tick(mailbox)).sent).toBe(1)
  })

  it('counts exactly the businesses the sender will email, even when a later touch cannot be filled in', async () => {
    await save(READY)
    await approved('Later Token Lawn')
    const rejected = await approved('Fails Rules Lawn')
    await dbHandle!.db.update(salesProspects).set({ email: 'info@elsewhere.example' }).where(eq(salesProspects.id, rejected))
    const templates = baseProspectDeskConfig().templates
    templates[2] = { subject: 'Bye', body: 'Hi {{owner}} {{address}}' }
    await legacyRow({ templates, senderPaused: true })
    await resumeProspectSending(dbHandle!.db, null)
    const hold = () => prospectSendingHold(dbHandle!.db)
    expect(await hold()).toEqual({ held: true, approved: 1, inSequence: 0 })

    await startProspectSending(dbHandle!.db, null)
    const mailbox = createFixtureMailbox()
    expect((await tick(mailbox)).sent).toBe(1)
    expect((await tick(mailbox, MONDAY + 3_600_000)).sent).toBe(0)
    expect(mailbox.sent.map(mail => mail.to)).toEqual(['info@later-token-lawn.example'])
    expect(await hold()).toMatchObject({ approved: 0, inSequence: 1 })

    // Touch 3 cannot be filled in, so after touch 2 nothing more goes out and nothing is counted.
    expect((await tick(mailbox, MONDAY + 3 * DAY)).sent).toBe(1)
    expect(await hold()).toMatchObject({ approved: 0, inSequence: 0 })
    expect((await tick(mailbox, MONDAY + 9 * DAY)).sent).toBe(0)
  })

  it('leaves out an approved business whose first touch cannot be filled in', async () => {
    await save(READY)
    await approved('First Token Lawn')
    const templates = baseProspectDeskConfig().templates
    templates[0] = { subject: 'Hello', body: 'Hi {{owner}} {{address}}' }
    await legacyRow({ templates })
    expect((await prospectSendingHold(dbHandle!.db)).approved).toBe(0)
    expect((await tick()).sent).toBe(0)
  })

  it('holds again after a pause is resumed, and after the desk is turned off and on', async () => {
    await save(READY)
    await startProspectSending(dbHandle!.db, null)
    await approved('Resume Lawn')
    await legacyRow({ senderPaused: true, senderPausedReason: '2 bounces' })
    await expect(startProspectSending(dbHandle!.db, null)).rejects.toThrow('2 bounces')
    await resumeProspectSending(dbHandle!.db, null)
    expect(await tick()).toMatchObject({ sent: 0, blockReason: SENDING_HELD_REASON })
    await startProspectSending(dbHandle!.db, null)
    await save({ enabled: false })
    await save({ enabled: true })
    expect((await tick()).sent).toBe(0)
  })

  it('refuses to start before everything is in place', async () => {
    await save({ ...READY, postalAddress: '' })
    await expect(startProspectSending(dbHandle!.db, null)).rejects.toThrow('postal address')
    expect((await prospectSendingHold(dbHandle!.db)).held).toBe(false)
  })

  it('keeps an environment that was already sending on, through later saves', async () => {
    await save(READY)
    await approved('Live Lawn')
    await legacyRow({})
    expect((await readProspectDeskConfig(dbHandle!.db)).sendingStarted).toBe(true)
    await save({ dailyCap: 7, fromName: 'Nuxxion' })
    expect((await prospectSendingHold(dbHandle!.db)).held).toBe(false)
    expect((await tick()).sent).toBe(1)
  })

  it('lets only MANAGE_SALES start sending', async () => {
    await save(READY)
    const stamp = new Date(MONDAY)
    const [viewer] = await dbHandle!.db.insert(users).values({
      email: 'viewer@local', username: 'viewer', displayName: 'Viewer', role: 'STAFF', createdAt: stamp, updatedAt: stamp,
    }).returning()
    const start = (await import('../../server/api/prospects/start.post')).default
    await expect(start({ context: { authUser: { id: viewer!.id } }, path: '/api/prospects/start' } as never)).rejects.toMatchObject({ statusCode: 403 })
    expect((await prospectSendingHold(dbHandle!.db)).held).toBe(true)
  })
})
