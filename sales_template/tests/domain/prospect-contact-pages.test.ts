import { afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { salesProspectLookups, salesProspectRuns, salesProspects } from '../../server/database/schema'
import { writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { contactPageUrls, robotsAllowsHomepage, robotsAllowsPath } from '../../server/services/prospect-enrichment'
import {
  closeInterruptedRuns,
  CONTACT_PAGE_LOOKUPS_SINCE_MS,
  importRowToCandidate,
  ingestCandidates,
  recheckCandidates,
  RECHECK_RUN_STATE,
  startEmailRecheck,
} from '../../server/services/prospect-runs'
import { openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

// Pages by full address without the query; robots.txt by host.
function site(map: Record<string, string>, calls: string[] = [], robots: Record<string, string> = {}) {
  return (async (input: URL | string) => {
    const url = new URL(String(input))
    if (url.pathname === '/robots.txt') {
      const text = robots[url.hostname]
      return text == null ? new Response('', { status: 404 }) : new Response(text)
    }
    const key = `${url.hostname}${url.pathname}`
    calls.push(key)
    const html = map[key]
    return html == null ? new Response('', { status: 404 }) : new Response(html)
  }) as typeof fetch
}

function row(name: string, website: string) {
  return importRowToCandidate({ name, website, city: 'Sandy', state: 'UT' })!
}

describe('robots.txt for any path', () => {
  it('reads the longest matching rule for every crawler', () => {
    expect(robotsAllowsHomepage('User-agent: *\nDisallow: /')).toBe(false)
    expect(robotsAllowsHomepage('User-agent: *\nDisallow:')).toBe(true)
    expect(robotsAllowsPath('User-agent: *\nDisallow: /contact', '/contact-us')).toBe(false)
    expect(robotsAllowsPath('User-agent: *\nDisallow: /contact', '/')).toBe(true)
    expect(robotsAllowsPath('User-agent: *\nDisallow: /\nAllow: /contact', '/contact')).toBe(true)
    expect(robotsAllowsPath('User-agent: Googlebot\nDisallow: /', '/')).toBe(true)
    expect(robotsAllowsPath('User-agent: Googlebot\nUser-agent: *\nDisallow: /private', '/private/x')).toBe(false)
    expect(robotsAllowsPath('User-agent: *\nDisallow: /*.pdf$', '/contact')).toBe(false)
  })
})

describe('contact page links', () => {
  it('finds same-site contact links, else the usual paths', () => {
    const html = `
      <a href="/about">About</a>
      <a href="/reach-out"><span>Contact us</span></a>
      <a href="https://www.captain.example/contact-us#form">Get in touch</a>
      <a href="https://facebook.com/captain/contact">Facebook</a>
      <a href="/request-a-quote">Quote</a>`
    expect(contactPageUrls(html, 'https://captain.example/')).toEqual([
      'https://captain.example/reach-out',
      'https://www.captain.example/contact-us',
    ])
    expect(contactPageUrls('<a href="/services">Services</a>', 'https://captain.example/')).toEqual([
      'https://captain.example/contact',
      'https://captain.example/contact-us',
    ])
  })
})

describe('homepage lookup reads the contact page', () => {
  it('takes the address from the contact page when the homepage has none', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    const calls: string[] = []
    const fetchImpl = site({
      'captainplumbing.example/': '<h1>Captain Plumbing</h1><a href="/contact">Contact</a>',
      'captainplumbing.example/contact': '<p>Email: <a href="mailto:office@captainplumbing.example">office@captainplumbing.example</a></p>',
    }, calls)
    const result = await ingestCandidates(dbHandle.db, [row('Captain Plumbing', 'https://captainplumbing.example')], fetchImpl)
    expect(result.stored).toBe(1)
    expect(calls).toEqual(['captainplumbing.example/', 'captainplumbing.example/contact'])
    const [stored] = await dbHandle.db.select().from(salesProspects)
    expect(stored).toMatchObject({
      email: 'office@captainplumbing.example',
      emailEvidence: 'mailto',
      emailSourceUrl: 'https://captainplumbing.example/contact',
      outreachStatus: 'awaiting_approval',
    })
  })

  it('stays on the homepage when it already has an address, and respects robots.txt', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    const calls: string[] = []
    const fetchImpl = site({
      'rightway.example/': '<h1>Right Way Plumbing</h1><a href="mailto:hi@rightway.example">mail</a><a href="/contact">Contact</a>',
      'noentry.example/': '<h1>No Entry Roofing</h1><a href="/contact">Contact</a>',
      'noentry.example/contact': '<a href="mailto:hi@noentry.example">mail</a>',
    }, calls, { 'noentry.example': 'User-agent: *\nDisallow: /contact' })
    await ingestCandidates(dbHandle.db, [
      row('Right Way Plumbing', 'https://rightway.example'),
      row('No Entry Roofing', 'https://noentry.example'),
    ], fetchImpl)
    expect(calls).toEqual(['rightway.example/', 'noentry.example/'])
    const stored = Object.fromEntries((await dbHandle.db.select().from(salesProspects)).map(item => [item.name, item]))
    expect(stored['Right Way Plumbing']?.outreachStatus).toBe('awaiting_approval')
    expect(stored['No Entry Roofing']).toMatchObject({ email: null, outreachStatus: 'rejected' })
  })

  it('needs the business name on the homepage or the contact page', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    const fetchImpl = site({
      'parked.example/': '<h1>Domain for sale</h1>',
      'parked.example/contact': '<a href="mailto:sales@parked.example">mail</a>',
      'parked.example/contact-us': '',
    })
    await ingestCandidates(dbHandle.db, [row('Bold Landscaping', 'https://parked.example')], fetchImpl)
    const [stored] = await dbHandle.db.select().from(salesProspects)
    expect(stored).toMatchObject({ email: null, outreachStatus: 'rejected' })
    const [lookup] = await dbHandle.db.select().from(salesProspectLookups)
    expect(lookup?.result).toBe('name_not_on_page')
  })
})

describe('looking set-aside businesses up again', () => {
  it('retries homepage-only lookups that found nothing, and leaves found ones alone', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    const homepageOnly = {
      'gnl.example/': '<h1>GNL Heating</h1><a href="/contact">Contact</a>',
      'kelly.example/': '<h1>Kelly Carpet</h1><a href="mailto:kelly@kelly.example">mail</a>',
    }
    await ingestCandidates(dbHandle.db, [row('GNL Heating', 'https://gnl.example'), row('Kelly Carpet', 'https://kelly.example')], site(homepageOnly))
    // Make the lookups look like they were done before contact pages were read.
    const before = new Date(CONTACT_PAGE_LOOKUPS_SINCE_MS - 60_000)
    await dbHandle.db.update(salesProspectLookups).set({ result: 'no_email', email: null, emailEvidence: null, emailSourceUrl: null, lookedUpAt: before })
      .where(eq(salesProspectLookups.homepageUrl, 'https://gnl.example/'))
    await dbHandle.db.update(salesProspectLookups).set({ lookedUpAt: before })
      .where(eq(salesProspectLookups.homepageUrl, 'https://kelly.example/'))

    const candidates = await recheckCandidates(dbHandle.db)
    expect(candidates.map(candidate => candidate.name)).toEqual(['GNL Heating'])

    const calls: string[] = []
    const { run, task } = await startEmailRecheck(dbHandle.db, {
      fetchImpl: site({ ...homepageOnly, 'gnl.example/contact': '<p>GNL Heating · <a href="mailto:service@gnl.example">service@gnl.example</a></p>' }, calls),
    })
    expect(run.stateCode).toBe(RECHECK_RUN_STATE)
    await task
    expect(calls).toEqual(['gnl.example/', 'gnl.example/contact'])
    const [done] = await dbHandle.db.select().from(salesProspectRuns).where(eq(salesProspectRuns.id, run.id))
    expect(done).toMatchObject({ status: 'done', storedCount: 1, rejectedCount: 0 })
    expect(done?.detail).toContain('1 set-aside business checked again')
    const [gnl] = await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.name, 'GNL Heating'))
    expect(gnl).toMatchObject({ email: 'service@gnl.example', outreachStatus: 'awaiting_approval' })
    const lookups = await dbHandle.db.select().from(salesProspectLookups)
    expect(lookups).toHaveLength(2)

    // Nothing left to check: the button says so instead of running empty.
    await expect(startEmailRecheck(dbHandle.db)).rejects.toThrow(/No set-aside business/)
  })
})

describe('runs interrupted by a restart', () => {
  it('closes rows left running so the next run can start', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    await dbHandle.db.insert(salesProspectRuns).values({ stateCode: 'UT', status: 'running', storedCount: 0, rejectedCount: 0, startedAt: new Date() })
    expect(await closeInterruptedRuns(dbHandle.db)).toBe(1)
    const [closed] = await dbHandle.db.select().from(salesProspectRuns)
    expect(closed).toMatchObject({ status: 'failed' })
    expect(closed?.error).toMatch(/restarted/)
    expect(await closeInterruptedRuns(dbHandle.db)).toBe(0)
  })
})

describe('look for emails again retries sites that did not load', () => {
  it('tries a failed site again on request, but not during an ordinary import', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true }, null)
    const calls: string[] = []
    // First pass: the site is down.
    await ingestCandidates(dbHandle.db, [row('Roof Doctor', 'https://roofdoctor.example')], site({}, calls))
    expect(calls).toEqual(['roofdoctor.example/'])
    // An import of the same business does not hammer a site that just failed.
    await ingestCandidates(dbHandle.db, [row('Roof Doctor', 'https://roofdoctor.example')], site({}, calls))
    expect(calls).toEqual(['roofdoctor.example/'])
    // The owner asks to look again, and the site is back.
    const { task } = await startEmailRecheck(dbHandle.db, {
      fetchImpl: site({ 'roofdoctor.example/': '<h1>The Roof Doctor</h1><a href="mailto:jobs@roofdoctor.example">mail</a>' }, calls),
    })
    await task
    expect(calls).toEqual(['roofdoctor.example/', 'roofdoctor.example/'])
    const [stored] = await dbHandle.db.select().from(salesProspects)
    expect(stored).toMatchObject({ email: 'jobs@roofdoctor.example', outreachStatus: 'awaiting_approval' })
  })
})

describe('what still blocks the first send', () => {
  it('names each missing piece in plain words', async () => {
    const { baseProspectDeskConfig, mailboxMissing } = await import('../../shared/utils/prospect-desk')
    const ready = { ...baseProspectDeskConfig(), smtpHost: 'smtp.gmail.com', imapHost: 'imap.gmail.com', mailboxUsername: 'x@gmail.com', mailboxPassword: 'p', postalAddress: 'PO Box 1' }
    expect(mailboxMissing(ready)).toEqual([])
    expect(mailboxMissing({ ...ready, postalAddress: '' })).toEqual(['the postal address'])
    expect(mailboxMissing({ ...ready, mailboxPassword: '', postalAddress: '' })).toEqual(['the mailbox password', 'the postal address'])
  })
})
