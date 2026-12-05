import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, toWebHandler } from 'h3'
import { eq } from 'drizzle-orm'
import { setUseDbForTests } from '../../server/database'
import { salesLeads, salesNotes } from '../../server/database/schema'
import {
  addressFromMessage,
  alertDelivery,
  leadNotifyConfigForDb,
  isKnownSpamSender,
  readLeadScreeningSettings,
  screenLead,
  setLeadScreening,
  stateFromAddress,
  writeLeadScreeningSettings,
  type LeadScreeningSettings,
} from '../../server/services/lead-screening'
import { digestDueDate, runSuspiciousDigest } from '../../server/services/lead-digest'
import { listLeads } from '../../server/services/sales'
import { salesDashboard } from '../../server/services/reporting'
import { resetPublicRateLimit } from '../../server/utils/rate-limit'
import type { LeadNotifyConfig } from '../../server/services/lead-notify'
import { openTestDatabase } from '../helpers/db'

const UTAH: LeadScreeningSettings = {
  serviceAreaZipPrefixes: ['84'],
  serviceAreaStates: ['UT'],
  digestHour: 7,
  digestTimeZone: 'America/Denver',
}

/** The Top Tier website's message shape (QuoteController). */
function siteMessage(service: string, address: string, timeline: string, description: string) {
  return `Service needed: ${service}\nService address: ${address}\nPreferred timeline: ${timeline}\nProject description:\n${description}`
}

// The 12 Top Tier PROD leads of 2026-10-29 → 2026-12-04, rewritten without personal details.
// Each keeps the signals that decided its tier in the review with Scott.
const CASES: Array<{ n: number, what: string, message: string, repeat?: boolean, tier: 'real' | 'suspicious' | 'spam' }> = [
  { n: 1, what: 'owner test', tier: 'real', message: siteMessage('excavation', '100 S 100 W, Roy Utah ', 'asap', 'This is a test.') },
  { n: 2, what: 'customer test', tier: 'real', message: siteMessage('excavation', '200 W 200 N, Clinton 84015-0000', 'asap', 'Needing my whole property scraped') },
  {
    n: 3,
    what: 'out-of-state consultation scam',
    tier: 'suspicious',
    message: siteMessage('foundations', '1 Market Street, San Francisco, CA Zip code : 94105, san francisco 94105', 'asap', 'Hello, I would like to arrange a consultation regarding an upcoming construction project. I have the preliminary designs and structural sketches ready for review. Please have the appropriate team contact me by email at their earliest convenience. Best regards, Owner | Example Co www.example.com'),
  },
  {
    n: 4,
    what: 'AI receptionist pitch',
    tier: 'spam',
    message: siteMessage('hauling', 'N/A, ', '', 'Hey, I was looking at your business. Someone calls you after hours, or the call ends up in voicemail. A receptionist that answers 24/7 fixes that.'),
  },
  { n: 5, what: 'same seller', tier: 'spam', message: siteMessage('hauling', 'N/A, ', '', 'Hello, it\'s me again. I sent a note about getting you new jobs and a 24/7 receptionist. Did you see it?') },
  {
    n: 6,
    what: 'funding pitch',
    tier: 'spam',
    message: siteMessage('excavation', '1 Park Ave S, New York 10001', 'asap', 'Hi, you guys do concrete contracting right? There might be a very interesting conversation we could have about backing you guys. Could I give you a call today?'),
  },
  { n: 7, what: 'same seller', tier: 'spam', message: siteMessage('hauling', 'N/A, ', '', 'Just checking in one more time to see if you\'re interested in the offer. I could set it up for free, then you can test it out. Can I send a quick 5-minute video explaining how?') },
  { n: 8, what: 'same seller', tier: 'spam', message: siteMessage('hauling', 'N/A, ', '', 'Hi, I recorded a quick video explaining how we can help you install a receptionist that works 24/7. Just asking for your permission to send it over.') },
  {
    n: 9,
    what: 'the real customer',
    tier: 'real',
    message: siteMessage('landscaping', '300 South 3000 West, Syracuse 84075', 'flexible', 'We\'re looking to have roadbase installed to function as a parking lot. We\'re building a facility and need a road from the driveway out to the building.'),
  },
  { n: 10, what: 'same seller, no pitch words of its own', tier: 'spam', repeat: true, message: siteMessage('hauling', 'N/A, ', '', 'Hi, you could hear exactly how it handles a caller before you decide. Please let me know.') },
  { n: 11, what: 'out-of-state demolition scam', tier: 'suspicious', message: siteMessage('demolition', '19 Hills Rd, Sheridan 82801', '1-2-weeks', 'Hello, I\'d like to know if you are available for Demolition and Hauling, please kindly reply, Thank you.') },
  {
    n: 12,
    what: 'lead-finding software pitch',
    tier: 'spam',
    message: siteMessage('excavation', '244 5th Ave, New York 10001', '', 'Hi, What if you could discover new customers without spending hours searching online? Meet Examplebird. Our system monitors websites to find opportunities.'),
  },
]

describe('lead screening rules', () => {
  for (const item of CASES) {
    it(`lead ${item.n} (${item.what}) is ${item.tier}`, () => {
      const result = screenLead({ message: item.message }, { settings: UTAH, knownSpamSender: item.repeat })
      expect(result.tier).toBe(item.tier)
      if (item.tier !== 'real') {
        expect(result.reasons.length).toBeGreaterThan(0)
      }
    })
  }

  it('reads the service address the website sends', () => {
    expect(addressFromMessage(CASES[8]!.message)).toBe('300 South 3000 West, Syracuse 84075')
    expect(addressFromMessage(CASES[3]!.message)).toBe('N/A')
    expect(addressFromMessage('No labels here')).toBeUndefined()
  })

  it('does not read a street name as a state', () => {
    expect(stateFromAddress('123 Washington Blvd, Ogden')).toBeNull()
    expect(stateFromAddress('123 Main St, Roy Utah')).toBe('UT')
    expect(stateFromAddress('9 Elm St, Reno, NV 89501')).toBe('NV')
  })

  it('treats an in-area lead without a ZIP or state as real', () => {
    const result = screenLead({ message: siteMessage('hauling', '123 Washington Blvd, Ogden', 'asap', 'Need a dumpster load hauled away.') }, { settings: UTAH })
    expect(result.tier).toBe('real')
  })

  it('never calls a customer offering a video of the job spam', () => {
    const result = screenLead({ message: siteMessage('hauling', '1 Main St, Layton 84041', 'asap', 'I can send a quick video of the yard if that helps.') }, { settings: UTAH })
    expect(result.tier).toBe('real')
  })

  it('makes two weak pitch phrases suspicious, never spam', () => {
    const result = screenLead({ message: 'Just following up. Are you interested? Happy to book a call.' }, { settings: UTAH })
    expect(result.tier).toBe('suspicious')
  })

  it('skips the area check when no service area is set', () => {
    const result = screenLead({ message: CASES[10]!.message.replace('kindly ', '') }, {})
    expect(result.tier).toBe('real')
  })
})

describe('lead screening with the database', () => {
  const KEY = 'test-only-intake-key-not-a-real-secret'
  let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
  let handle: (request: Request) => Promise<Response>

  beforeEach(async () => {
    dbHandle = await openTestDatabase()
    setUseDbForTests(dbHandle.db)
    process.env.LEAD_INTAKE_KEY = KEY
    const { default: handler } = await import('../../server/api/public/lead-intake.post')
    const app = createApp()
    app.use('/api/public/lead-intake', handler)
    const web = toWebHandler(app)
    handle = request => web(request)
    await writeLeadScreeningSettings(dbHandle.db, UTAH, null)
  })

  afterEach(async () => {
    resetPublicRateLimit()
    delete process.env.LEAD_INTAKE_KEY
    setUseDbForTests(undefined)
    await dbHandle.close()
  })

  async function send(body: Record<string, string>) {
    const res = await handle(new Request('http://localhost/api/public/lead-intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-intake-key': KEY },
      body: JSON.stringify({ source: 'website', ...body }),
    }))
    expect(res.status).toBe(200)
    return (await res.json() as { id: number }).id
  }

  async function lead(id: number) {
    const [row] = await dbHandle.db.select().from(salesLeads).where(eq(salesLeads.id, id))
    return row!
  }

  async function notes(id: number) {
    return (await dbHandle.db.select().from(salesNotes)).filter(note => note.recordKind === 'lead' && note.recordId === id).map(note => note.body)
  }

  it('stores the tier at intake, notes why, and emails only real leads', async () => {
    const real = await send({ name: 'Real Person', email: 'real@example.com', phone: '801-555-0101', message: CASES[8]!.message })
    const suspicious = await send({ name: 'Far Away', email: 'far@example.com', phone: '307-555-0102', message: CASES[10]!.message })
    const spam = await send({ name: 'Seller', email: 'seller@example.com', phone: '555-555-0103', message: CASES[3]!.message })

    expect((await lead(real)).screening).toBe('real')
    expect((await lead(suspicious)).screening).toBe('suspicious')
    expect((await lead(spam)).screening).toBe('spam')

    expect(await notes(spam)).toContain('Email notification: not sent, because the lead was screened as Spam.')
    expect((await notes(suspicious)).some(body => body.includes('next daily digest'))).toBe(true)
    expect((await notes(real)).some(body => body.startsWith('Screened as Real'))).toBe(true)
    // Nothing is dropped: every lead is saved, spam included.
    expect((await listLeads(dbHandle.db, { screening: 'all' })).length).toBeGreaterThanOrEqual(3)
  })

  it('stores job details sent as fields and screens by the real ZIP', async () => {
    const inside = await send({ name: 'Short Form', phone: '801-555-0110', zip: '84037', service: 'Excavation', timeline: 'ASAP', message: 'Dig out a small backyard area for a patio.' })
    const row = await lead(inside)
    expect(row).toMatchObject({ jobZip: '84037', jobService: 'Excavation', jobTimeline: 'ASAP', jobAddress: null, screening: 'real' })

    const outside = await send({ name: 'Far Form', phone: '415-555-0111', zip: '94110', message: 'Need some concrete work done.' })
    expect((await lead(outside)).screening).toBe('suspicious')
    expect((await lead(outside)).screeningReasons).toContain('outside the service area (94110)')

    // The older single-message format still works, read from the "Service address:" line.
    const legacy = await send({ name: 'Old Form', phone: '801-555-0112', message: CASES[8]!.message })
    expect((await lead(legacy)).jobZip).toBeNull()
    expect((await lead(legacy)).screening).toBe('real')
  })

  it('sends a repeat sender to spam, by email or phone', async () => {
    const first = await send({ name: 'Seller', email: 'Seller@Example.com', phone: '(555) 555-0199', message: CASES[3]!.message })
    expect((await lead(first)).screening).toBe('spam')
    const again = await send({ name: 'Seller', email: 'seller@example.com', message: CASES[9]!.message })
    expect((await lead(again)).screening).toBe('spam')
    const byPhone = await send({ name: 'Seller', phone: '555.555.0199', message: 'Following up.' })
    expect((await lead(byPhone)).screening).toBe('spam')
  })

  it('lets staff move a lead; moving out of spam stops the repeat-sender match', async () => {
    const id = await send({ name: 'Seller', email: 'pitch@example.com', message: CASES[3]!.message })
    expect(await isKnownSpamSender(dbHandle.db, { email: 'pitch@example.com' })).toBe(true)
    const moved = await setLeadScreening(dbHandle.db, id, 'real', 1)
    expect(moved.screening).toBe('real')
    expect(moved.screeningSetByUserId).toBe(1)
    expect((await notes(id))).toContain('Screening moved from Spam to Real.')
    expect(await isKnownSpamSender(dbHandle.db, { email: 'pitch@example.com' })).toBe(false)
    await expect(setLeadScreening(dbHandle.db, id, 'junk', 1)).rejects.toThrow('Unknown screening tier.')
  })

  it('hides spam from the default list and from report counts, but keeps it', async () => {
    const real = await send({ name: 'Real Person', email: 'real2@example.com', message: CASES[8]!.message })
    const spam = await send({ name: 'Seller', email: 'seller2@example.com', message: CASES[3]!.message })
    const visible = (await listLeads(dbHandle.db, { screening: 'visible' })).map(row => row.id)
    expect(visible).toContain(real)
    expect(visible).not.toContain(spam)
    expect((await listLeads(dbHandle.db, { screening: 'spam' })).map(row => row.id)).toEqual([spam])
    const dashboard = await salesDashboard(dbHandle.db, { preset: 'this_month' })
    const all = await listLeads(dbHandle.db, { screening: 'all' })
    expect(dashboard.current.leadsByStage.new).toBe(all.filter(row => row.stage === 'new' && row.screening !== 'spam').length)
  })

  it('normalizes the settings', async () => {
    const saved = await writeLeadScreeningSettings(dbHandle.db, {
      serviceAreaZipPrefixes: ['84', 'x1', '84'],
      serviceAreaStates: ['utah', 'ZZ'],
      digestHour: 99,
      digestTimeZone: 'Not/AZone',
    }, null)
    expect(saved).toEqual({ serviceAreaZipPrefixes: ['84'], serviceAreaStates: ['UT'], digestHour: 7, digestTimeZone: 'America/Denver', alertRecipients: [] })
    expect(await readLeadScreeningSettings(dbHandle.db)).toEqual(saved)
  })

  it('sends lead emails to the saved recipients first, in any environment', async () => {
    const env = { APP_ENV: 'dev', RESEND_API_KEY: 'test-key', NUXT_AUTH_EMAIL: 'customer@example.com' }
    expect(await leadNotifyConfigForDb(dbHandle.db, env)).toBeNull()
    await writeLeadScreeningSettings(dbHandle.db, { alertRecipients: ['Owner@Work.example', 'not-an-email', 'owner@work.example', 'me@example.com'] }, null)
    const settings = await readLeadScreeningSettings(dbHandle.db)
    expect(settings.alertRecipients).toEqual(['owner@work.example', 'me@example.com'])
    expect((await leadNotifyConfigForDb(dbHandle.db, env))?.to).toEqual(['owner@work.example', 'me@example.com'])
    expect(alertDelivery(settings, env)).toEqual({ to: ['owner@work.example', 'me@example.com'], source: 'settings', emailConfigured: true })
    expect(alertDelivery({ ...settings, alertRecipients: [] }, { ...env, APP_ENV: 'production' })).toEqual({ to: ['customer@example.com'], source: 'admin', emailConfigured: true })
    expect(alertDelivery({ ...settings, alertRecipients: [] }, env)).toEqual({ to: [], source: 'none', emailConfigured: true })
  })

  describe('daily digest', () => {
    const config: LeadNotifyConfig = { apiKey: 'test-key', from: 'Nuxxion <n@example.com>', to: ['admin@example.com'], origin: 'https://example.com', appName: 'Test Sales' }
    // 2026-12-05 07:10 in Utah (MST, UTC-7) is 14:10 UTC.
    const at0710 = Date.UTC(2026, 11, 5, 14, 10)
    const at0650 = Date.UTC(2026, 11, 5, 13, 50)

    function fakeFetch(sent: Array<Record<string, unknown>>, ok = true) {
      return (async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body) as Record<string, unknown>)
        return new Response(ok ? '{}' : 'nope', { status: ok ? 200 : 500 })
      }) as unknown as typeof fetch
    }

    it('is due once a day at the local hour', () => {
      expect(digestDueDate(at0650, UTAH, null)).toBeNull()
      expect(digestDueDate(at0710, UTAH, null)).toBe('2026-12-05')
      expect(digestDueDate(at0710, UTAH, '2026-12-05')).toBeNull()
    })

    it('sends suspicious leads once, then marks them; spam and real are never included', async () => {
      const suspicious = await send({ name: 'Far Away', email: 'far2@example.com', message: CASES[10]!.message })
      await send({ name: 'Seller', email: 'seller3@example.com', message: CASES[3]!.message })
      await send({ name: 'Real Person', email: 'real3@example.com', message: CASES[8]!.message })
      const sent: Array<Record<string, unknown>> = []

      expect(await runSuspiciousDigest(dbHandle.db, { nowMs: at0650, config, fetchImpl: fakeFetch(sent) })).toEqual({ ran: false, reason: 'not_due' })
      expect(await runSuspiciousDigest(dbHandle.db, { nowMs: at0710, config, fetchImpl: fakeFetch(sent) })).toEqual({ ran: true, sent: 1 })
      expect(sent).toHaveLength(1)
      expect(sent[0]!.subject).toBe('1 suspicious lead to review')
      expect(String(sent[0]!.text)).toContain('Far Away')
      expect(String(sent[0]!.text)).toContain('kindly')
      expect(String(sent[0]!.text)).not.toContain('Seller')
      expect((await lead(suspicious)).digestedAt).not.toBeNull()

      // Same day again: nothing more.
      expect(await runSuspiciousDigest(dbHandle.db, { nowMs: at0710 + 60_000, config, fetchImpl: fakeFetch(sent) })).toEqual({ ran: false, reason: 'not_due' })
      expect(sent).toHaveLength(1)
    })

    it('retries when the email provider fails, and leaves leads unmarked', async () => {
      const suspicious = await send({ name: 'Far Away', email: 'far3@example.com', message: CASES[10]!.message })
      const sent: Array<Record<string, unknown>> = []
      const failed = await runSuspiciousDigest(dbHandle.db, { nowMs: at0710, config, fetchImpl: fakeFetch(sent, false) })
      expect(failed).toMatchObject({ ran: true, sent: 0 })
      expect((await lead(suspicious)).digestedAt).toBeNull()
      expect(await runSuspiciousDigest(dbHandle.db, { nowMs: at0710 + 300_000, config, fetchImpl: fakeFetch(sent) })).toEqual({ ran: true, sent: 1 })
    })

    it('does nothing when email is not configured', async () => {
      expect(await runSuspiciousDigest(dbHandle.db, { nowMs: at0710, config: null })).toEqual({ ran: false, reason: 'not_configured' })
    })
  })
})
