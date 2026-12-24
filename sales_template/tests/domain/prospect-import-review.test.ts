import { afterEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { salesProspectMessages, salesProspects, users } from '../../server/database/schema'
import { writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { createFixtureMailbox } from '../../server/services/prospect-mailbox'
import { listDeskProspects, runProspectTick, startProspectSending } from '../../server/services/prospect-outreach'
import { startProspectImport } from '../../server/services/prospect-runs'
import { markProspectDoNotContact, promoteProspect, skipProspect } from '../../server/services/prospects'
import { parseProspectImport } from '../../shared/utils/prospect-import'
import { openTestDatabase } from '../helpers/db'

vi.mock('../../server/database', async importOriginal => ({
  ...(await importOriginal<typeof import('../../server/database')>()),
  useDb: () => dbHandle!.db,
}))

vi.mock('h3', async importOriginal => ({
  ...(await importOriginal<typeof import('h3')>()),
  readBody: async (event: { _body?: unknown }) => event._body,
}))

const MONDAY = Date.parse('2026-10-05T16:00:00.000Z')

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined
const originalFetch = globalThis.fetch

afterEach(async () => {
  globalThis.fetch = originalFetch
  vi.unstubAllGlobals()
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

async function enableDesk() {
  await writeProspectDeskConfig(dbHandle!.db, {
    enabled: true,
    postalAddress: '1 Main St, Columbus, OH 43085',
    unsubscribeLine: 'Reply stop and I will not email you again.',
    smtpHost: 'smtp.example.com',
    imapHost: 'imap.example.com',
    mailboxUsername: 'scott@example.com',
    mailboxPassword: 'secret-value',
    fromName: 'Scott',
    dailyCap: 5,
    minutesBetweenSends: 15,
  }, null)
  await startProspectSending(dbHandle!.db, null)
}

function mockNetwork(pages: Record<string, string> = {}) {
  const calls: string[] = []
  const fetchImpl = (async (input: URL | string) => {
    const url = new URL(String(input))
    calls.push(url.href)
    if (url.pathname === '/robots.txt') {
      return new Response('', { status: 404 })
    }
    const html = pages[url.hostname]
    return html == null ? new Response('', { status: 500 }) : new Response(html)
  }) as typeof fetch
  globalThis.fetch = (async () => {
    throw new Error('network mocked')
  }) as typeof fetch
  return { fetchImpl, calls }
}

describe('invalid prospect imports stay local', () => {
  it('rejects a missing header, a nameless row, and an empty paste without opening the network', () => {
    const { calls } = mockNetwork()
    expect(parseProspectImport('').errors[0]).toMatch(/header/)
    expect(parseProspectImport('Green Acres,Lehi').errors[0]).toMatch(/first row/)
    const skipped = parseProspectImport('name,city\n,Lehi\nOak Lawn,Orem')
    expect(skipped.rows).toEqual([{ name: 'Oak Lawn', city: 'Orem' }])
    expect(skipped.errors).toEqual(['Row 2 has no name and was skipped.'])
    expect(calls).toEqual([])
  })

  it('the import API returns 400 for an invalid list and stores nothing', async () => {
    dbHandle = await openTestDatabase()
    await enableDesk()
    mockNetwork()
    const handler = (await import('../../server/api/prospects/import.post')).default
    const event = {
      context: { authUser: { id: await ownerId() } },
      path: '/api/prospects/import',
      _body: { text: 'website,city\nhttps://oak.example,Lehi' },
    }
    await expect(handler(event as never)).rejects.toMatchObject({ statusCode: 400 })
    expect(await dbHandle.db.select().from(salesProspects)).toHaveLength(0)
  })
})

describe('imported skip and do-not-contact records never send', () => {
  it('imports with a mocked homepage lookup, then skip and do-not-contact block approval, promotion, and the tick', async () => {
    dbHandle = await openTestDatabase()
    await enableDesk()
    const { fetchImpl, calls } = mockNetwork({
      'oaklawn.example': '<h1>Oak Lawn Care</h1><a href="mailto:hello@oaklawn.example">mail</a>',
      'skipme.example': '<h1>Skip Me Plumbing</h1><a href="mailto:desk@skipme.example">mail</a>',
      'blockme.example': '<h1>Block Me Roofing</h1><a href="mailto:office@blockme.example">mail</a>',
    })
    const { run, task } = await startProspectImport(dbHandle.db, [
      { name: 'Oak Lawn Care', website: 'https://oaklawn.example', city: 'Lehi', state: 'UT' },
      { name: 'Skip Me Plumbing', website: 'https://skipme.example', city: 'Orem', state: 'UT' },
      { name: 'Block Me Roofing', website: 'https://blockme.example', city: 'Provo', state: 'UT' },
      { name: '', city: 'Lehi', state: 'UT' },
    ], { defaultState: 'UT', fetchImpl })
    await task
    expect(run.stateCode).toBe('IMPORT')
    expect(calls.some(url => url.includes('oaklawn.example'))).toBe(true)

    const stored = await dbHandle.db.select().from(salesProspects)
    const byName = Object.fromEntries(stored.map(row => [row.name, row]))
    expect(byName['Oak Lawn Care']).toMatchObject({ outreachStatus: 'awaiting_approval', email: 'hello@oaklawn.example' })
    expect(byName['Skip Me Plumbing']?.outreachStatus).toBe('awaiting_approval')
    expect(byName['Block Me Roofing']?.outreachStatus).toBe('awaiting_approval')

    await skipProspect(dbHandle.db, byName['Skip Me Plumbing']!.id)
    await markProspectDoNotContact(dbHandle.db, byName['Block Me Roofing']!.id)

    const [skipped] = await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.id, byName['Skip Me Plumbing']!.id))
    const [blocked] = await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.id, byName['Block Me Roofing']!.id))
    expect(skipped).toMatchObject({ status: 'skipped', outreachStatus: 'stopped' })
    expect(blocked).toMatchObject({ status: 'do_not_contact', outreachStatus: 'stopped' })

    const waiting = await listDeskProspects(dbHandle.db, 'awaiting_approval')
    expect(waiting.map(row => row.name)).toEqual(['Oak Lawn Care'])

    await expect(promoteProspect(dbHandle.db, blocked!.id, await ownerId())).rejects.toThrow(/do not contact/i)

    const mailbox = createFixtureMailbox()
    expect((await runProspectTick(dbHandle.db, { nowMs: MONDAY, mailbox })).sent).toBe(0)
    expect(mailbox.sent).toHaveLength(0)
    expect(await dbHandle.db.select().from(salesProspectMessages)).toHaveLength(0)
  })
})
