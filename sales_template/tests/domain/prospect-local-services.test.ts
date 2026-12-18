import { afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { upsertAppSetting } from '@crm/core/server/services/app-settings'
import { salesOpportunities, salesProspectRuns, salesProspects, users } from '../../server/database/schema'
import { readProspectDeskConfig, writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { overpassQueryForState, prospectsFromOverpassDocument } from '../../server/services/prospect-discovery'
import { importRowToCandidate, IMPORT_RUN_STATE, ingestCandidates, ingestProgressDetail, startProspectImport, type IngestProgressState } from '../../server/services/prospect-runs'
import { opportunityName, promoteProspect } from '../../server/services/prospects'
import { pageMentionsBusiness } from '../../server/services/prospect-enrichment'
import {
  baseProspectDeskConfig,
  normalizeProspectDeskConfig,
  PROSPECT_DESK_SETTING_KEY,
  qualificationFailure,
  renderProspectTemplate,
  unknownTemplateTokens,
  US_STATE_CODES,
} from '../../shared/utils/prospect-desk'
import { DEFAULT_PROSPECT_CATEGORIES, overpassFiltersFor } from '../../shared/utils/prospect-categories'
import { parseProspectImport } from '../../shared/utils/prospect-import'
import { openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

async function enableDesk(extra: Record<string, unknown> = {}) {
  return writeProspectDeskConfig(dbHandle!.db, { enabled: true, ...extra }, null)
}

function pages(map: Record<string, string>, calls: string[] = []) {
  return (async (input: URL | string) => {
    const url = new URL(String(input))
    if (url.pathname === '/robots.txt') {
      return new Response('', { status: 404 })
    }
    calls.push(url.hostname)
    const html = map[url.hostname]
    return html == null ? new Response('', { status: 500 }) : new Response(html)
  }) as typeof fetch
}

const LEGACY_PRACTICE = US_STATE_CODES.filter(code => !['UT', 'ID', 'WY', 'CO', 'NM', 'AZ', 'NV'].includes(code))

const LEGACY_TEMPLATES = [
  {
    subject: 'A note for {{academy}}',
    body: 'Hello,\n\nI help martial arts academies keep track of intro classes and the follow-up after them. If that is useful for {{academy}} in {{city}}, I can show you how it works.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Re: {{academy}}',
    body: 'Hello,\n\nI wrote last week about intro follow-up for {{academy}}. I will not keep writing if this is not useful.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Last note for {{academy}}',
    body: 'Hello,\n\nThis is my last email about {{academy}}. If you want a look at the intro follow-up, reply to this note. Otherwise I will leave you alone.\n\n{{address}}\n\n{{unsubscribe}}',
  },
]

describe('business categories', () => {
  it('builds the map search from the chosen categories only', () => {
    const query = overpassQueryForState('UT', ['landscaping', 'cleaning'])
    expect(query).toContain('area["ISO3166-2"="US-UT"]')
    expect(query).toContain('nwr["craft"~"(^(gardener|landscaper)$)|(^(cleaning|window_cleaner)$)",i](area.searchArea);')
    expect(query).toContain('cleaning')
    expect(query).not.toContain('karate')
    expect(() => overpassQueryForState('UT', [])).toThrow(/category/)
    // The pnpm prospect:discover default is unchanged.
    expect(overpassQueryForState('UT')).toContain('karate')
    expect(overpassFiltersFor(['plumbing', 'plumbing'])).toHaveLength(2)
  })

  it('searches each tag key once, however many categories are chosen', () => {
    const filters = overpassFiltersFor(DEFAULT_PROSPECT_CATEGORIES)
    // craft, office and name: three passes over the state instead of one per selector.
    expect(filters).toHaveLength(3)
    expect(filters.filter(line => line.includes('nwr["name"'))).toHaveLength(1)
    expect(filters.join('\n')).toContain('(plumbing|plumber|drain)')
    expect(overpassFiltersFor(['plumbing'])).toEqual([
      '  nwr["craft"~"^plumber$",i](area.searchArea);',
      '  nwr["name"~"plumbing|plumber|drain",i](area.searchArea);',
    ])
  })

  it('keeps places that match a chosen category and labels them with it', () => {
    const parsed = prospectsFromOverpassDocument({
      elements: [
        { type: 'node', id: 1, tags: { 'name': 'Green Acres', 'craft': 'gardener', 'addr:city': 'Lehi', 'website': 'https://greenacres.example' } },
        { type: 'node', id: 2, tags: { 'name': 'Sparkle Maid Service', 'addr:city': 'Orem' } },
        { type: 'node', id: 3, tags: { name: 'Cuts', shop: 'hairdresser' } },
        { type: 'node', id: 4, tags: { name: 'Wasatch Karate', sport: 'karate' } },
        { type: 'node', id: 5, tags: { name: 'Lawn Care Cafe', amenity: 'cafe' } },
      ],
    }, { query: 'US-UT openstreetmap landscaping,cleaning', defaultState: 'UT', categories: ['landscaping', 'cleaning'] })
    expect(parsed.prospects.map(row => [row.name, row.discipline, row.state])).toEqual([
      ['Green Acres', 'Landscaping and lawn care', 'UT'],
      ['Sparkle Maid Service', 'Cleaning', 'UT'],
    ])
    expect(parsed.skipped).toEqual(['node/3', 'node/4', 'node/5'])
    const salons = prospectsFromOverpassDocument({ elements: [{ type: 'node', id: 3, tags: { name: 'Cuts', shop: 'hairdresser' } }] }, {
      query: 'q',
      categories: ['beauty'],
    })
    expect(salons.prospects).toHaveLength(1)
  })

  it('does not treat a shared trade word as the business named on a page', () => {
    expect(pageMentionsBusiness('<title>Green Acres | Lawn Care</title>', 'Green Acres Landscaping')).toBe(true)
    expect(pageMentionsBusiness('<title>Best Landscaping Services</title>', 'Green Acres Landscaping')).toBe(false)
  })
})

describe('desk settings for local services', () => {
  it('defaults to every state, local service categories and the new emails', () => {
    const config = baseProspectDeskConfig()
    expect(config.practiceStates).toContain('UT')
    expect(config.practiceStates).toHaveLength(50)
    expect(config.targetCategories).toEqual(DEFAULT_PROSPECT_CATEGORIES)
    expect(config.templates[0].subject).toBe('Quote requests at {{business}}')
    expect(config.opportunityLabel).toBe('')
  })

  it('upgrades the old martial arts defaults and keeps what the owner changed', () => {
    const legacy = normalizeProspectDeskConfig({ practiceStates: LEGACY_PRACTICE, templates: LEGACY_TEMPLATES })
    expect(legacy.practiceStates).toContain('UT')
    expect(legacy.templates[0].subject).toBe('Quote requests at {{business}}')
    expect(legacy.targetCategories).toEqual(DEFAULT_PROSPECT_CATEGORIES)

    const edited = normalizeProspectDeskConfig({
      practiceStates: ['ut', 'ID', 'ZZ'],
      targetCategories: ['roofing', 'nope', 'roofing'],
      templates: [{ subject: 'Hi {{business}}', body: 'Mine' }, LEGACY_TEMPLATES[1], LEGACY_TEMPLATES[2]],
      opportunityLabel: '  Website + Sales CRM  ',
    })
    expect(edited.practiceStates).toEqual(['UT', 'ID'])
    expect(edited.targetCategories).toEqual(['roofing'])
    expect(edited.templates[0].subject).toBe('Hi {{business}}')
    expect(edited.templates[1].subject).toBe('Re: {{academy}}')
    expect(edited.opportunityLabel).toBe('Website + Sales CRM')
    expect(normalizeProspectDeskConfig({ targetCategories: [] }).targetCategories).toEqual(DEFAULT_PROSPECT_CATEGORIES)
  })

  it('reads a saved martial arts configuration as local services', async () => {
    dbHandle = await openTestDatabase()
    const legacy = { ...baseProspectDeskConfig(), enabled: true, practiceStates: LEGACY_PRACTICE, templates: LEGACY_TEMPLATES } as Record<string, unknown>
    delete legacy.targetCategories
    delete legacy.opportunityLabel
    await upsertAppSetting(dbHandle.db, PROSPECT_DESK_SETTING_KEY, JSON.stringify(legacy), null)
    const config = await readProspectDeskConfig(dbHandle.db)
    expect(config.enabled).toBe(true)
    expect(config.practiceStates).toContain('UT')
    expect(config.targetCategories).toEqual(DEFAULT_PROSPECT_CATEGORIES)
    expect(config.templates[2].subject).toBe('Closing the loop')
  })

  it('fills {{business}} and the older {{academy}} the same way', () => {
    const values = { business: 'Green Acres', city: 'Lehi', address: '1 Main', unsubscribe: 'Reply stop' }
    expect(renderProspectTemplate('{{business}} / {{academy}} in {{city}}', values)).toBe('Green Acres / Green Acres in Lehi')
    expect(unknownTemplateTokens([{ subject: '{{business}}', body: '{{academy}} {{name}}' }])).toEqual(['{{name}}'])
  })

  it('names a promoted opportunity from the settings label', () => {
    expect(opportunityName('Green Acres')).toBe('Green Acres')
    expect(opportunityName('Green Acres', 'Website + Sales CRM')).toBe('Green Acres — Website + Sales CRM')
  })
})

describe('qualification of businesses the owner adds', () => {
  it('trusts a typed-in address, website or not, and still needs a city and state', () => {
    const base = { name: 'Sparkle Maids', city: 'Orem', state: 'UT', email: 'sparklemaids@gmail.com', emailEvidence: 'manual' }
    expect(qualificationFailure(base)).toBeNull()
    expect(qualificationFailure({ ...base, website: 'https://other.example' })).toBeNull()
    expect(qualificationFailure({ ...base, city: '' })).toBe('missing_city')
    expect(qualificationFailure({ ...base, state: '' })).toBe('missing_state')
    expect(qualificationFailure({ ...base, email: 'nope' })).toBe('missing_email')
    // Found on a page, the same free-mail address still needs evidence.
    expect(qualificationFailure({ ...base, website: 'https://sparkle.example', emailEvidence: 'page' })).toBe('email_not_on_site')
  })
})

describe('import parsing', () => {
  it('reads a spreadsheet copy (tabs) with friendly column names', () => {
    const { rows, errors } = parseProspectImport('Business\tWebsite\tE-mail\tTown\tState\tTrade\nGreen Acres\tgreenacres.example\t\tLehi\tUT\tlandscaping\n\tno-name.example\n')
    expect(rows).toEqual([{ name: 'Green Acres', website: 'greenacres.example', city: 'Lehi', state: 'UT', category: 'landscaping' }])
    expect(errors).toEqual(['Row 3 has no name and was skipped.'])
  })

  it('reads CSV with quoted commas, quotes and line breaks', () => {
    const { rows } = parseProspectImport('name,email,notes\n"Smith, Jones & Co",info@sj.example,"Said ""call in spring""\nsecond line"\r\nBob\'s Hauling,bob@gmail.com,\n')
    expect(rows).toEqual([
      { name: 'Smith, Jones & Co', email: 'info@sj.example', notes: 'Said "call in spring"\nsecond line' },
      { name: 'Bob\'s Hauling', email: 'bob@gmail.com' },
    ])
  })

  it('needs a header with a name column', () => {
    expect(parseProspectImport('Green Acres,Lehi').errors[0]).toMatch(/first row/)
    expect(parseProspectImport('  ').errors[0]).toMatch(/header/)
  })
})

describe('prospect import', () => {
  it('refuses while the desk is off', async () => {
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: false }, null)
    await expect(startProspectImport(dbHandle.db, [{ name: 'X' }])).rejects.toThrow(/off/)
  })

  it('stores, looks up, dedupes and waits for approval; a second import adds a typed-in email', async () => {
    dbHandle = await openTestDatabase()
    await enableDesk()
    const calls: string[] = []
    const fetchImpl = pages({ 'greenacres.example': '<h1>Green Acres</h1><a href="mailto:hello@greenacres.example">mail</a>' }, calls)
    const rows = [
      { name: 'Green Acres', website: 'https://greenacres.example', city: 'Lehi', category: 'landscaping' },
      { name: 'Sparkle Maids', email: 'SparkleMaids@gmail.com', city: 'Orem', state: 'UT', phone: '801-555-0101' },
      { name: 'No Contact Co', city: 'Provo' },
      { name: 'Green Acres', website: 'https://www.greenacres.example/contact', city: 'Lehi' },
    ]
    const { run, task } = await startProspectImport(dbHandle.db, rows, { defaultState: 'UT', fetchImpl })
    expect(run.stateCode).toBe(IMPORT_RUN_STATE)
    await task
    const [done] = await dbHandle.db.select().from(salesProspectRuns).where(eq(salesProspectRuns.id, run.id))
    expect(done?.status).toBe('done')
    expect(done?.storedCount).toBe(2)
    expect(done?.rejectedCount).toBe(1)
    expect(done?.detail).toContain('4 in the list')
    expect(done?.detail).toContain('1 already known')
    expect(calls).toEqual(['greenacres.example'])

    const stored = await dbHandle.db.select().from(salesProspects)
    const byName = Object.fromEntries(stored.map(row => [row.name, row]))
    expect(stored).toHaveLength(3)
    expect(byName['Green Acres']).toMatchObject({ state: 'UT', email: 'hello@greenacres.example', emailEvidence: 'mailto', outreachStatus: 'awaiting_approval', discipline: 'Landscaping and lawn care' })
    expect(byName['Sparkle Maids']).toMatchObject({ email: 'sparklemaids@gmail.com', emailEvidence: 'manual', outreachStatus: 'awaiting_approval', website: null })
    expect(byName['No Contact Co']).toMatchObject({ outreachStatus: 'rejected', rejectionReason: 'missing_website' })

    const again = await startProspectImport(dbHandle.db, [
      { name: 'No Contact Co', city: 'Provo', email: 'owner@nocontact.example' },
      { name: 'Sparkle Maids', city: 'Orem', state: 'UT' },
    ], { defaultState: 'UT', fetchImpl })
    await again.task
    const [second] = await dbHandle.db.select().from(salesProspectRuns).where(eq(salesProspectRuns.id, again.run.id))
    expect(second?.detail).toContain('1 already known')
    expect(second?.detail).toContain('1 updated')
    const [fixed] = await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.name, 'No Contact Co'))
    expect(fixed).toMatchObject({ email: 'owner@nocontact.example', emailEvidence: 'manual', outreachStatus: 'awaiting_approval', rejectionReason: null })
  })

  it('reports progress while it works, so the page is not a silent "running"', async () => {
    dbHandle = await openTestDatabase()
    await enableDesk()
    const seen: IngestProgressState[] = []
    const candidates = [
      importRowToCandidate({ name: 'One Lawn', email: 'one@gmail.com', city: 'Lehi', state: 'UT' })!,
      importRowToCandidate({ name: 'Two Maids', email: 'two@gmail.com', city: 'Orem', state: 'UT' })!,
    ]
    await ingestCandidates(dbHandle.db, candidates, pages({}), progress => void seen.push(progress))
    expect(seen[0]).toMatchObject({ done: 0, total: 2, stored: 0 })
    expect(seen.at(-1)).toMatchObject({ done: 2, total: 2, stored: 2, rejected: 0 })
    expect(ingestProgressDetail({ done: 3, total: 40, stored: 1, rejected: 1, lookedUp: 2 })).toBe('Checking place 3 of 40; 2 websites checked for an email so far.')
    expect(ingestProgressDetail({ done: 1, total: 5, stored: 0, rejected: 0, lookedUp: 0 })).toBe('Checking place 1 of 5.')
  })

  it('keys a row by its domain, else by name and place', () => {
    expect(importRowToCandidate({ name: 'A', website: 'https://www.a.example/x' })?.externalId).toBe('import:a.example')
    expect(importRowToCandidate({ name: 'A Co', city: 'Lehi' }, 'UT')?.externalId).toMatch(/^import:/)
    expect(importRowToCandidate({ name: '  ' })).toBeNull()
  })

  it('names a promoted import from the opportunity label', async () => {
    dbHandle = await openTestDatabase()
    await enableDesk({ opportunityLabel: 'Website + Sales CRM' })
    const { task } = await startProspectImport(dbHandle.db, [{ name: 'Sparkle Maids', email: 'sparkle@gmail.com', city: 'Orem', state: 'UT' }])
    await task
    const [row] = await dbHandle.db.select().from(salesProspects)
    const promoted = await promoteProspect(dbHandle.db, row!.id, await ownerId())
    const [opportunity] = await dbHandle.db.select().from(salesOpportunities).where(eq(salesOpportunities.id, promoted.salesOpportunityId!))
    expect(opportunity?.name).toBe('Sparkle Maids — Website + Sales CRM')
  })
})
