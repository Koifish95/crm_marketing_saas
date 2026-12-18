/**
 * UI-11 closeout (issue #15): cross-page regression checks for the Sales redesign.
 *
 * 1. Route manifest: every page keeps the layout and guards recorded in Sales-UI.md,
 *    and Sales-UI.md lists every page file exactly once.
 * 2. Every internal link or redirect written in Sales pages, components and layouts
 *    resolves to a real Sales page (no dead destinations after the redesign).
 * 3. One end-to-end journey through the services behind the pages: public intake →
 *    lead → convert → opportunity → lines → proposal → activity → Won → handoff, plus
 *    the Lost outcome.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addOpportunityLine, listOffers } from '../../server/services/commercial'
import { createDraftProposal, getProposalBundle, issueProposal } from '../../server/services/proposals'
import { submitPublicIntake, writePublicIntakeConfig } from '../../server/services/public-intake'
import { salesDashboard } from '../../server/services/reporting'
import {
  convertLead,
  createActivity,
  getOpportunity,
  listActivities,
  listLeads,
  listOpportunities,
  markOpportunityLost,
  markOpportunityWon,
  opportunityServeHandoff,
  updateActivity,
  updateLead,
} from '../../server/services/sales'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'

const root = process.cwd()
const pagesDir = join(root, 'app/pages')
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n')

function walk(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full, ext) : ext.test(name) ? [full] : []
  })
}

const pageFiles = walk(pagesDir, /\.vue$/).map(file => relative(pagesDir, file).replace(/\\/g, '/')).sort()

/** Nuxt file route → path pattern: `leads/[id].vue` → `/leads/:id`. */
function routeFor(file: string) {
  const parts = file.replace(/\.vue$/, '').split('/')
  if (parts.at(-1) === 'index') {
    parts.pop()
  }
  return `/${parts.map(part => part.replace(/^\[(.+)\]$/, ':$1')).join('/')}`
}

const routes = pageFiles.map(routeFor)

function resolves(path: string) {
  const clean = path.replace(/[?#].*$/, '').replace(/\/$/, '') || '/'
  const segments = clean.split('/')
  return routes.some((route) => {
    const want = route.split('/')
    return want.length === segments.length && want.every((part, i) => part.startsWith(':') || part === segments[i])
  })
}

type Guard = { layout: string | null, middleware: string[] }

const STAFF = ['auth', 'sales']
const ADMIN = ['auth', 'admin']
const DESK = ['auth', 'sales', 'prospect-desk']

/** The route inventory in Sales-UI.md, as data. Changing a guard or layout must update both. */
const MANIFEST: Record<string, Guard> = {
  'index.vue': { layout: null, middleware: [] },
  'login.vue': { layout: 'auth', middleware: ['guest'] },
  'account/index.vue': { layout: 'internal', middleware: ['auth'] },
  'account/password.vue': { layout: 'auth', middleware: ['auth'] },
  'dashboard.vue': { layout: 'internal', middleware: ['auth'] },
  'prospects/index.vue': { layout: 'internal', middleware: DESK },
  'prospects/[id].vue': { layout: 'internal', middleware: DESK },
  'prospects/import.vue': { layout: 'internal', middleware: DESK },
  'companies/index.vue': { layout: 'internal', middleware: STAFF },
  'companies/[id].vue': { layout: 'internal', middleware: STAFF },
  'contacts/index.vue': { layout: 'internal', middleware: STAFF },
  'contacts/[id].vue': { layout: 'internal', middleware: STAFF },
  'leads/index.vue': { layout: 'internal', middleware: STAFF },
  'leads/[id].vue': { layout: 'internal', middleware: STAFF },
  'opportunities/index.vue': { layout: 'internal', middleware: STAFF },
  'opportunities/[id].vue': { layout: 'internal', middleware: STAFF },
  'activities/index.vue': { layout: 'internal', middleware: STAFF },
  'offers/index.vue': { layout: 'internal', middleware: STAFF },
  'offers/[id].vue': { layout: 'internal', middleware: STAFF },
  'proposals/index.vue': { layout: 'internal', middleware: STAFF },
  'proposals/[id]/r/[revisionId].vue': { layout: 'internal', middleware: STAFF },
  'campaigns/index.vue': { layout: 'internal', middleware: STAFF },
  'campaigns/[id].vue': { layout: 'internal', middleware: STAFF },
  'inquire.vue': { layout: 'default', middleware: [] },
  't/[token].vue': { layout: 'default', middleware: [] },
  'users.vue': { layout: 'internal', middleware: ADMIN },
  'security.vue': { layout: 'internal', middleware: ADMIN },
  'settings/index.vue': { layout: 'internal', middleware: ADMIN },
  'settings/access.vue': { layout: 'internal', middleware: ADMIN },
  'settings/intake.vue': { layout: 'internal', middleware: ADMIN },
  'settings/screening.vue': { layout: 'internal', middleware: ADMIN },
  'settings/proposals.vue': { layout: 'internal', middleware: ADMIN },
  'settings/prospects.vue': { layout: 'internal', middleware: ADMIN },
}

function pageMeta(file: string): Guard {
  const source = read(join(pagesDir, file))
  const block = source.match(/definePageMeta\(\{([\s\S]*?)\}\)/)?.[1] ?? ''
  const layout = block.match(/layout:\s*'([^']+)'/)?.[1] ?? null
  const single = block.match(/middleware:\s*'([^']+)'/)?.[1]
  const list = block.match(/middleware:\s*\[([^\]]*)\]/)?.[1]
  const middleware = single ? [single] : list ? [...list.matchAll(/'([^']+)'/g)].map(m => m[1]!) : []
  return { layout, middleware }
}

describe('Sales route manifest (UI-11)', () => {
  it('has exactly the 33 inventoried pages', () => {
    expect(pageFiles).toEqual(Object.keys(MANIFEST).sort())
    expect(pageFiles).toHaveLength(33)
  })

  for (const [file, guard] of Object.entries(MANIFEST)) {
    it(`${routeFor(file)} keeps layout ${guard.layout ?? 'none'} and guards [${guard.middleware.join(', ')}]`, () => {
      expect(pageMeta(file)).toEqual(guard)
    })
  }

  it('every middleware a page names exists', () => {
    const known = new Set(readdirSync(join(root, 'app/middleware')).map(name => name.replace(/\.ts$/, '')))
    for (const guard of Object.values(MANIFEST)) {
      for (const name of guard.middleware) {
        expect(known.has(name), name).toBe(true)
      }
    }
  })

  it('/ only redirects: to /dashboard when signed in, else /login, replacing history', () => {
    const source = read(join(pagesDir, 'index.vue'))
    expect(source).toMatch(/\/dashboard/)
    expect(source).toMatch(/\/login/)
    expect(source).toMatch(/replace:\s*true/)
  })

  it('Sales-UI.md lists every page file exactly once in the route inventory', () => {
    const note = read(join(root, '../crm_saas_vault/Sales-UI.md'))
    const inventory = note.split('## Route inventory')[1]?.split('\n## ')[0] ?? ''
    for (const file of pageFiles) {
      const cell = `| \`${file}\` |`
      const count = inventory.split(cell).length - 1
      expect(count, file).toBe(1)
    }
  })
})

describe('Sales internal destinations resolve (UI-11)', () => {
  const sources = [
    ...walk(join(root, 'app'), /\.(vue|ts)$/),
    ...walk(join(root, 'lib'), /\.ts$/),
  ].filter(file => !file.includes(`${join('app', 'pages', 'api')}`))

  const targets = new Map<string, string>()
  const patterns = [
    /\bto="(\/[^"]*)"/g,
    /:to="`(\/[^`]*)`"/g,
    /\bto:\s*'(\/[^']*)'/g,
    /\bto:\s*`(\/[^`]*)`/g,
    /navigateTo\(\s*'(\/[^']*)'/g,
    /navigateTo\(\s*`(\/[^`]*)`/g,
    /path:\s*'(\/[^']*)'/g,
    /href="(\/[^"]*)"/g,
  ]
  for (const file of sources) {
    const source = read(file)
    for (const pattern of patterns) {
      for (const match of source.matchAll(pattern)) {
        const raw = match[1]!
        // `/api/...` downloads are server routes, not pages.
        if (raw.startsWith('/api/') || raw.startsWith('/_')) {
          continue
        }
        const path = raw.replace(/\$\{[^}]+\}/g, 'x')
        targets.set(path, relative(root, file).replace(/\\/g, '/'))
      }
    }
  }

  it('finds the main navigation and record links', () => {
    for (const expected of ['/dashboard', '/login', '/account', '/account/password', '/opportunities/x', '/proposals/x/r/x', '/settings/screening']) {
      expect([...targets.keys()].some(path => path.replace(/[?#].*$/, '') === expected), expected).toBe(true)
    }
  })

  it('every link, redirect and registry destination is a Sales page', () => {
    const dead = [...targets].filter(([path]) => !resolves(path)).map(([path, file]) => `${path} (${file})`)
    expect(dead).toEqual([])
  })
})

describe('Sales journey: intake → lead → opportunity → proposal → outcome (UI-11)', () => {
  let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
  let artifactDir: string

  beforeEach(async () => {
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    artifactDir = mkdtempSync(join(tmpdir(), 'sales-journey-'))
    process.env.SALES_PROPOSALS_DIR = artifactDir
    dbHandle = await openTestDatabase()
  })

  afterEach(async () => {
    const { rmSync } = await import('node:fs')
    await dbHandle.close()
    rmSync(artifactDir, { recursive: true, force: true })
    delete process.env.SALES_PROPOSALS_DIR
  })

  async function actor() {
    const [admin] = await dbHandle.db.select().from(users).limit(1)
    return admin!.id
  }

  it('walks a public inquiry through to Won and the serve handoff', async () => {
    const db = dbHandle.db
    const me = await actor()

    // Public intake defaults off: the inquiry page refuses until an admin turns it on.
    await expect(submitPublicIntake(db, { values: { firstName: 'Journey', lastName: 'Fixture', email: 'journey@example.test' } }))
      .rejects.toThrow()
    await writePublicIntakeConfig(db, { enabled: true }, me)
    const intake = await submitPublicIntake(db, {
      idempotencyKey: 'journey-1',
      values: { firstName: 'Journey', lastName: 'Fixture', email: 'journey@example.test', phone: '555-0199' },
    })
    expect(intake.ok).toBe(true)
    const replay = await submitPublicIntake(db, {
      idempotencyKey: 'journey-1',
      values: { firstName: 'Journey', lastName: 'Fixture', email: 'journey@example.test' },
    })
    expect(replay.replay).toBe(true)

    const leads = await listLeads(db)
    const lead = leads.find(row => row.email === 'journey@example.test')
    expect(lead).toBeTruthy()
    expect(leads.filter(row => row.email === 'journey@example.test')).toHaveLength(1)

    await updateLead(db, lead!.id, { stage: 'contacted' })
    const converted = await convertLead(db, lead!.id, me)
    expect(converted.lead.stage).toBe('converted')
    const opportunityId = converted.opportunity.id
    expect(converted.opportunity.stage).toBe('working')
    expect((await listOpportunities(db, { accountId: converted.company.id })).map(row => row.id)).toContain(opportunityId)

    const offers = await listOffers(db)
    const monthly = offers.find(row => row.pricingType === 'monthly')!
    const setup = offers.find(row => row.pricingType === 'one_time')!
    await addOpportunityLine(db, { opportunityId, offerId: monthly.id })
    await addOpportunityLine(db, { opportunityId, offerId: setup.id })

    const draft = await createDraftProposal(db, opportunityId, me)
    expect(draft.current.status).toBe('draft')
    const issued = await issueProposal(db, draft.proposal.id, me)
    expect(issued.current.status).toBe('issued')
    expect(issued.snapshotLines).toHaveLength(2)
    expect((await getProposalBundle(db, draft.proposal.id)).revisions.length).toBeGreaterThanOrEqual(1)

    const call = await createActivity(db, {
      opportunityId,
      ownerUserId: me,
      type: 'call',
      description: 'Walk through the proposal',
      dueAt: Date.now() - 3_600_000,
    })
    const done = await updateActivity(db, call.id, {
      completed: true,
      outcome: 'reached',
      notes: 'Reviewed the proposal.',
      nextActivity: { type: 'task', description: 'Wait for signature', dueAt: Date.now() + 86_400_000 },
    })
    expect(done.status).toBe('completed')
    const open = await listActivities(db, { opportunityId, queue: 'upcoming' })
    expect(open.map(row => row.id)).toContain(done.nextActivity!.id)

    const won = await markOpportunityWon(db, opportunityId)
    expect(won.stage).toBe('won')
    expect(won.mrrCents).toBe(monthly.defaultUnitPriceCents)
    expect(won.amountCents).toBe(setup.defaultUnitPriceCents)
    expect((await getOpportunity(db, opportunityId)).stage).toBe('won')
    const handoff = await opportunityServeHandoff(db, opportunityId)
    expect(handoff.lines).toHaveLength(2)

    const dashboard = await salesDashboard(db)
    expect(dashboard).toBeTruthy()
  })

  it('records a Lost outcome with its reason from a converted lead', async () => {
    const db = dbHandle.db
    const me = await actor()
    await writePublicIntakeConfig(db, { enabled: true }, me)
    await submitPublicIntake(db, { idempotencyKey: 'journey-lost', values: { firstName: 'Lost', lastName: 'Fixture', email: 'lost@example.test' } })
    const lead = (await listLeads(db)).find(row => row.email === 'lost@example.test')!
    const { opportunity } = await convertLead(db, lead.id, me)
    const lost = await markOpportunityLost(db, opportunity.id, { lossReason: 'budget' })
    expect(lost.stage).toBe('lost')
    expect(lost.lossReason).toBe('budget')
  })
})
