// Settings API routes behind the Sales settings pages (issue #12): who may save, what is
// refused, and that the saved mailbox password survives a save with a blank password field.
// Real auth and access-right checks run; outgoing email is a stubbed fetch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, eventHandler, toWebHandler, type EventHandler } from 'h3'
import { eq } from 'drizzle-orm'
import { setUseDbForTests } from '../../server/database'
import { users } from '../../server/database/schema'
import { readLeadScreeningSettings, writeLeadScreeningSettings } from '../../server/services/lead-screening'
import { readProposalLetterhead } from '../../server/services/proposal-letterhead'
import { readProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { readPublicIntakeConfig } from '../../server/services/public-intake'
import { prospectSettingsPayload, screeningErrors, screeningPayload, statesToText } from '../../app/utils/sales-settings'
import { TEST_ADMIN_EMAIL, openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
let adminId = 0
let viewerId = 0
const sent: unknown[] = []

beforeEach(async () => {
  dbHandle = await openTestDatabase()
  setUseDbForTests(dbHandle.db)
  const [admin] = await dbHandle.db.select().from(users).where(eq(users.email, TEST_ADMIN_EMAIL))
  adminId = admin!.id
  const stamp = new Date('2026-12-18T12:00:00Z')
  const [viewer] = await dbHandle.db.insert(users).values({
    email: 'reader@local', username: 'reader', displayName: 'Reader', role: 'VIEWER', createdAt: stamp, updatedAt: stamp,
  }).returning()
  viewerId = viewer!.id
  sent.length = 0
  process.env.RESEND_API_KEY = 'test-only-resend-key'
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body))
    return new Response('{}', { status: 200 })
  }))
})

afterEach(async () => {
  vi.unstubAllGlobals()
  delete process.env.RESEND_API_KEY
  setUseDbForTests(undefined)
  await dbHandle.close()
})

async function call(handler: EventHandler, method: string, userId: number, body?: unknown) {
  const app = createApp()
  app.use(eventHandler((event) => {
    event.context.authUser = { id: userId }
  }))
  app.use('/route', handler)
  const response = await toWebHandler(app)(new Request('http://localhost/route', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) as Record<string, unknown> : null }
}

const ROUTES = {
  'intake.get': () => import('../../server/api/settings/intake.get'),
  'intake.patch': () => import('../../server/api/settings/intake.patch'),
  'lead-screening.patch': () => import('../../server/api/settings/lead-screening.patch'),
  'lead-screening/test-email.post': () => import('../../server/api/settings/lead-screening/test-email.post'),
  'proposals.patch': () => import('../../server/api/settings/proposals.patch'),
  'prospects.get': () => import('../../server/api/settings/prospects.get'),
  'prospects.patch': () => import('../../server/api/settings/prospects.patch'),
} as const

const route = async (path: keyof typeof ROUTES) => (await ROUTES[path]()).default as EventHandler

describe('settings routes: permissions', () => {
  it('refuses every settings save and the test email to a person without Manage Sales', async () => {
    const before = {
      prospects: await readProspectDeskConfig(dbHandle.db),
      intake: await readPublicIntakeConfig(dbHandle.db),
      screening: await readLeadScreeningSettings(dbHandle.db),
      letterhead: await readProposalLetterhead(dbHandle.db),
    }
    const attempts: Array<[keyof typeof ROUTES, unknown]> = [
      ['prospects.patch', { dailyCap: 40, enabled: !before.prospects.enabled }],
      ['intake.patch', { enabled: !before.intake.enabled }],
      ['lead-screening.patch', { alertRecipients: ['intruder@example.com'] }],
      ['proposals.patch', { businessName: 'Changed by reader' }],
      ['lead-screening/test-email.post', {}],
    ]
    for (const [path, body] of attempts) {
      const result = await call(await route(path), path.endsWith('post') ? 'POST' : 'PATCH', viewerId, body)
      expect(result.status, path).toBe(403)
    }
    expect(await readProspectDeskConfig(dbHandle.db)).toEqual(before.prospects)
    expect(await readPublicIntakeConfig(dbHandle.db)).toEqual(before.intake)
    expect(await readLeadScreeningSettings(dbHandle.db)).toEqual(before.screening)
    expect(await readProposalLetterhead(dbHandle.db)).toEqual(before.letterhead)
    expect(sent).toEqual([])
  })

  it('refuses a signed-out request', async () => {
    const result = await call(await route('intake.get'), 'GET', 0)
    expect(result.status).toBe(401)
  })

  it('lets an administrator read and save', async () => {
    const result = await call(await route('proposals.patch'), 'PATCH', adminId, { businessName: 'Synthetic Hauling Co' })
    expect(result.status).toBe(200)
    expect((await readProposalLetterhead(dbHandle.db)).businessName).toBe('Synthetic Hauling Co')
  })
})

describe('settings routes: invalid input is refused and nothing changes', () => {
  it('lead screening: bad ZIP prefix, bad hour, unknown time zone, bad address', async () => {
    const before = await readLeadScreeningSettings(dbHandle.db)
    const patch = await route('lead-screening.patch')
    for (const body of [
      { serviceAreaZipPrefixes: ['84a'] },
      { digestHour: 24 },
      { digestTimeZone: 'Mars/Olympus' },
      { alertRecipients: ['not-an-email'] },
    ]) {
      const result = await call(patch, 'PATCH', adminId, body)
      expect(result.status, JSON.stringify(body)).toBe(400)
    }
    expect(await readLeadScreeningSettings(dbHandle.db)).toEqual(before)
  })

  it('lead screening: states the form accepts are stored exactly as sent', async () => {
    const draft = { zipPrefixes: '84', states: 'ut, id NV', digestHour: 7, digestTimeZone: 'America/Denver', recipients: [] }
    expect(screeningErrors(draft)).toEqual({})
    const body = screeningPayload(draft)
    expect((await call(await route('lead-screening.patch'), 'PATCH', adminId, body)).status).toBe(200)
    expect((await readLeadScreeningSettings(dbHandle.db)).serviceAreaStates).toEqual(body.serviceAreaStates)
    expect(screeningErrors({ ...draft, states: 'UT XX' }).states).toContain('XX')
  })

  it('public intake: empty button label and unknown field', async () => {
    const before = await readPublicIntakeConfig(dbHandle.db)
    const patch = await route('intake.patch')
    expect((await call(patch, 'PATCH', adminId, { submitLabel: '   ' })).status).toBe(400)
    expect((await call(patch, 'PATCH', adminId, { fields: [{ id: 'favoriteColor', label: 'x', visible: true, required: false, order: 1 }] })).status).toBe(400)
    expect(await readPublicIntakeConfig(dbHandle.db)).toEqual(before)
  })

  it('prospect desk: unknown template placeholder', async () => {
    const before = await readProspectDeskConfig(dbHandle.db)
    const templates = before.templates.map((template, index) => index === 1 ? { ...template, body: 'Hi {{owner}}' } : template)
    const result = await call(await route('prospects.patch'), 'PATCH', adminId, { templates })
    expect(result.status).toBe(400)
    expect(await readProspectDeskConfig(dbHandle.db)).toEqual(before)
  })

  it('letterhead: blank business name', async () => {
    const before = await readProposalLetterhead(dbHandle.db)
    expect((await call(await route('proposals.patch'), 'PATCH', adminId, { businessName: '' })).status).toBe(400)
    expect(await readProposalLetterhead(dbHandle.db)).toEqual(before)
  })
})

describe('settings routes: masked mailbox password', () => {
  it('never returns the password, and a page save with a blank password keeps it', async () => {
    const patch = await route('prospects.patch')
    const get = await route('prospects.get')
    const first = await call(patch, 'PATCH', adminId, { mailboxUsername: 'desk@example.test', mailboxPassword: 'synthetic-secret-1' })
    expect(first.status).toBe(200)
    expect(first.body).not.toHaveProperty('mailboxPassword')
    expect(first.body?.passwordSet).toBe(true)

    const loaded = await call(get, 'GET', adminId)
    expect(loaded.body).not.toHaveProperty('mailboxPassword')
    expect(JSON.stringify(loaded.body)).not.toContain('synthetic-secret-1')

    // Exactly what the page sends after editing another field and leaving the password blank.
    const config = loaded.body as never as Parameters<typeof prospectSettingsPayload>[0]['form']
    const body = prospectSettingsPayload({ form: { ...config, fromName: 'Synthetic Sender' }, statesText: statesToText(config.practiceStates) }, '')
    expect(body).not.toHaveProperty('mailboxPassword')
    expect(body).not.toHaveProperty('passwordSet')
    const saved = await call(patch, 'PATCH', adminId, body)
    expect(saved.status).toBe(200)
    expect(saved.body?.passwordSet).toBe(true)
    const stored = await readProspectDeskConfig(dbHandle.db)
    expect(stored.mailboxPassword).toBe('synthetic-secret-1')
    expect(stored.fromName).toBe('Synthetic Sender')

    // A typed password replaces it.
    await call(patch, 'PATCH', adminId, prospectSettingsPayload({ form: config, statesText: 'UT' }, 'synthetic-secret-2'))
    expect((await readProspectDeskConfig(dbHandle.db)).mailboxPassword).toBe('synthetic-secret-2')
  })
})

describe('settings routes: test delivery stays mocked and limited to saved addresses', () => {
  it('sends only to saved addresses through the stubbed provider', async () => {
    await writeLeadScreeningSettings(dbHandle.db, { alertRecipients: ['owner@example.test'] }, null)
    const post = await route('lead-screening/test-email.post')
    const ok = await call(post, 'POST', adminId, { to: ['owner@example.test'] })
    expect(ok.status).toBe(200)
    expect(sent).toHaveLength(1)
    const refused = await call(post, 'POST', adminId, { to: ['stranger@example.test'] })
    expect(JSON.stringify(refused.body)).not.toContain('"sent":true')
    expect(sent).toHaveLength(1)
  })
})
