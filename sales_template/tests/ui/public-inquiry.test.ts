import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, toWebHandler } from 'h3'
import { setUseDbForTests } from '../../server/database'
import { createCampaign, createTrackingLink, listSources, updateTrackingLink } from '../../server/services/acquisition'
import { listLeads } from '../../server/services/sales'
import { readPublicIntakeConfig, writePublicIntakeConfig } from '../../server/services/public-intake'
import { resetPublicRateLimit } from '../../server/utils/rate-limit'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'
import {
  publicInquiryAutocomplete,
  publicInquiryEmailLooksValid,
  publicInquiryErrorStatus,
  publicInquiryFieldType,
  publicInquiryLoadPath,
  publicInquiryStatusMessage,
  publicInquirySubmitBody,
  publicInquiryViewState,
  publicInquiryVisibleCopyLeaksSecret,
  validatePublicInquiry,
  PUBLIC_INQUIRY_EMAIL_INVALID,
  PUBLIC_INQUIRY_INVALID_LINK,
  PUBLIC_INQUIRY_LOAD_ERROR,
  type PublicInquiryField,
  type PublicInquiryPresentation,
} from '../../app/utils/public-inquiry'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

const fixtureFields: PublicInquiryField[] = [
  { id: 'firstName', label: 'First name', required: true, order: 10, helpText: '' },
  { id: 'lastName', label: 'Last name', required: true, order: 20, helpText: '' },
  { id: 'email', label: 'Email', required: true, order: 30, helpText: 'We reply here.' },
  { id: 'phone', label: 'Phone', required: false, order: 40, helpText: '' },
  { id: 'companyName', label: 'Company / business name', required: false, order: 50, helpText: '' },
  { id: 'message', label: 'What do you need?', required: false, order: 60, helpText: '' },
]

const enabledIntake: PublicInquiryPresentation = {
  enabled: true,
  introText: 'Tell us a little about yourself and we will follow up shortly.',
  helpText: 'Fixture help text for a long wrapping sentence about the inquiry form.',
  submitLabel: 'Send inquiry',
  thankYouText: 'Thanks. We received your inquiry and will follow up shortly.',
  unavailableText: 'This inquiry form is not accepting submissions right now.',
  honeypotField: 'website',
  fields: fixtureFields,
}

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>

afterEach(async () => {
  resetPublicRateLimit()
  setUseDbForTests(undefined)
  await dbHandle?.close()
})

async function ownerId() {
  const [admin] = await dbHandle.db.select().from(users).limit(1)
  return admin!.id
}

describe('public inquiry view helpers', () => {
  it('maps field types and autocomplete without changing the posted field ids', () => {
    expect(publicInquiryFieldType('email')).toBe('email')
    expect(publicInquiryFieldType('phone')).toBe('tel')
    expect(publicInquiryFieldType('message')).toBe('text')
    expect(publicInquiryAutocomplete('firstName')).toBe('given-name')
    expect(publicInquiryAutocomplete('companyName')).toBe('organization')
  })

  it('loads untracked intake from /inquire and tracked intake from the token path', () => {
    expect(publicInquiryLoadPath()).toBe('/api/public/intake')
    expect(publicInquiryLoadPath('')).toBe('/api/public/intake')
    expect(publicInquiryLoadPath('abc 123')).toBe('/api/public/tracking/abc%20123')
  })

  it('covers loading, invalid, unavailable, error, form and submitted states', () => {
    expect(publicInquiryViewState({ pending: true, hasIntake: false, loadError: null, submitted: false })).toBe('loading')
    expect(publicInquiryViewState({
      token: 'missing-token',
      pending: false,
      hasIntake: false,
      loadError: { statusCode: 404 },
      submitted: false,
    })).toBe('invalid-link')
    expect(publicInquiryViewState({
      pending: false,
      hasIntake: false,
      loadError: { statusCode: 500 },
      submitted: false,
    })).toBe('load-error')
    expect(publicInquiryViewState({
      pending: false,
      hasIntake: true,
      loadError: null,
      submitted: false,
      enabled: false,
    })).toBe('unavailable')
    expect(publicInquiryViewState({
      pending: false,
      hasIntake: true,
      loadError: null,
      submitted: true,
      enabled: true,
    })).toBe('submitted')
    expect(publicInquiryViewState({
      pending: false,
      hasIntake: true,
      loadError: null,
      submitted: false,
      enabled: true,
    })).toBe('form')
  })

  it('uses accessible status copy and keeps invalid-link text free of token or campaign names', () => {
    expect(publicInquiryStatusMessage('invalid-link')).toBe(PUBLIC_INQUIRY_INVALID_LINK)
    expect(publicInquiryStatusMessage('load-error')).toBe(PUBLIC_INQUIRY_LOAD_ERROR)
    expect(publicInquiryStatusMessage('unavailable', enabledIntake)).toBe(enabledIntake.unavailableText)
    expect(publicInquiryStatusMessage('submitted', enabledIntake, 'Thanks from the fixture.')).toBe('Thanks from the fixture.')
    expect(publicInquiryVisibleCopyLeaksSecret(PUBLIC_INQUIRY_INVALID_LINK, 'fixture-token-secret')).toBe(false)
    expect(publicInquiryVisibleCopyLeaksSecret(`Opened ${'fixture-token-secret'}`, 'fixture-token-secret')).toBe(true)
    expect(publicInquiryErrorStatus({ statusCode: 404 })).toBe(404)
  })

  it('rejects empty required fields and accepts a complete fixture submission body', () => {
    const empty = validatePublicInquiry(fixtureFields, { firstName: ' ', lastName: '', email: '' })
    expect(empty.ok).toBe(false)
    if (!empty.ok) {
      expect(empty.errors.firstName).toBe('First name is required.')
      expect(empty.errors.email).toBe('Email is required.')
    }
    const filled = {
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada.fixture@example.com',
      phone: '',
      companyName: 'Fixture Analytical Engines',
      message: 'Need a very long inquiry that should still wrap on a narrow phone without overflowing the card. '.repeat(4),
    }
    expect(validatePublicInquiry(fixtureFields, filled)).toEqual({ ok: true })
    expect(publicInquiryEmailLooksValid('not-an-email')).toBe(false)
    expect(publicInquiryEmailLooksValid('ada.fixture@example.com')).toBe(true)
    const malformed = validatePublicInquiry(fixtureFields, {
      ...filled,
      email: 'not-an-email',
    })
    expect(malformed.ok).toBe(false)
    if (!malformed.ok) {
      expect(malformed.errors.email).toBe(PUBLIC_INQUIRY_EMAIL_INVALID)
      expect(malformed.formError).toBe(PUBLIC_INQUIRY_EMAIL_INVALID)
    }
    const optionalEmailFields = fixtureFields.map(field => field.id === 'email' ? { ...field, required: false } : field)
    expect(validatePublicInquiry(optionalEmailFields, { ...filled, email: '' })).toEqual({ ok: true })
    const optionalMalformed = validatePublicInquiry(optionalEmailFields, { ...filled, email: 'still-not-an-email' })
    expect(optionalMalformed.ok).toBe(false)
    if (!optionalMalformed.ok) {
      expect(optionalMalformed.errors.email).toBe(PUBLIC_INQUIRY_EMAIL_INVALID)
    }
    expect(publicInquirySubmitBody({
      token: 'track-fixture',
      idempotencyKey: 'fixture-key-12345678',
      honeypot: '',
      values: filled,
    })).toMatchObject({
      token: 'track-fixture',
      firstName: 'Ada',
      email: 'ada.fixture@example.com',
      companyName: 'Fixture Analytical Engines',
    })
  })
})

describe('public inquiry pages stay standalone and private', () => {
  it('keeps the public URLs on the default layout with no staff navigation', () => {
    const inquire = read('app/pages/inquire.vue')
    const tokenPage = read('app/pages/t/[token].vue')
    const experience = read('app/components/PublicInquiryExperience.vue')
    for (const src of [inquire, tokenPage]) {
      expect(src).toContain('layout: \'default\'')
      expect(src).not.toContain('layout: \'internal\'')
      expect(src).not.toContain('middleware:')
    }
    expect(tokenPage).toContain(':token="token"')
    expect(experience).not.toContain('NuxtLink')
    expect(experience).not.toContain('/dashboard')
    expect(experience).not.toContain('{{ token }}')
    expect(experience).not.toContain('lead-intake')
    expect(experience.toLowerCase()).not.toContain('x-intake-key')
    expect(experience).toContain('/api/public/intake')
    expect(experience).toContain('publicInquiryLoadPath')
  })
})

describe('public inquiry HTTP fixtures', () => {
  let handle: (request: Request) => Promise<Response>
  let trackingGet: (event: unknown) => Promise<{ token: string, intake: PublicInquiryPresentation }>

  beforeEach(async () => {
    dbHandle = await openTestDatabase()
    setUseDbForTests(dbHandle.db)
    const [{ default: intakeGet }, { default: intakePost }, tracking] = await Promise.all([
      import('../../server/api/public/intake.get'),
      import('../../server/api/public/intake.post'),
      import('../../server/api/public/tracking/[token].get'),
    ])
    trackingGet = tracking.default as typeof trackingGet
    const app = createApp()
    app.use('/api/public/intake', (event) => {
      if (event.method === 'POST') {
        return intakePost(event)
      }
      return intakeGet(event)
    })
    const web = toWebHandler(app)
    handle = request => web(request)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the untracked presentation and keeps intake off by default', async () => {
    const config = await readPublicIntakeConfig(dbHandle.db)
    expect(config.enabled).toBe(false)
    const response = await handle(new Request('http://localhost/api/public/intake'))
    expect(response.status).toBe(200)
    const body = await response.json() as PublicInquiryPresentation
    expect(body.enabled).toBe(false)
    expect(body.unavailableText).toBeTruthy()
    expect(body.fields.some(field => field.id === 'email' && field.required)).toBe(true)
  })

  it('resolves a valid tracking token without exposing the campaign name', async () => {
    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, await ownerId())
    const sources = await listSources(dbHandle.db, { active: true })
    const campaign = await createCampaign(dbHandle.db, { name: 'Secret Fixture Campaign' })
    const link = await createTrackingLink(dbHandle.db, {
      campaignId: campaign.id,
      sourceId: sources[0]!.id,
      label: 'Fixture bio',
    })
    vi.stubGlobal('getRouterParam', () => link.token)
    const body = await trackingGet({} as never)
    expect(body.token).toBe(link.token)
    expect(body.intake.enabled).toBe(true)
    expect(JSON.stringify(body)).not.toContain('Secret Fixture Campaign')
    expect(body).not.toHaveProperty('campaign')
    expect(body).not.toHaveProperty('campaignName')
  })

  it('404s unknown and inactive tracking tokens without naming a campaign', async () => {
    const sources = await listSources(dbHandle.db, { active: true })
    const campaign = await createCampaign(dbHandle.db, { name: 'Hidden Inactive Campaign' })
    const link = await createTrackingLink(dbHandle.db, {
      campaignId: campaign.id,
      sourceId: sources[0]!.id,
      label: 'Off',
    })
    await updateTrackingLink(dbHandle.db, link.id, { active: false })

    for (const token of ['no-such-token', link.token, '']) {
      vi.stubGlobal('getRouterParam', () => token)
      await expect(trackingGet({} as never)).rejects.toMatchObject({ statusCode: 404 })
      try {
        await trackingGet({} as never)
      } catch (error) {
        const text = JSON.stringify(error)
        expect(text).toMatch(/not available/i)
        expect(text).not.toContain('Hidden Inactive Campaign')
      }
    }
  })

  it('rejects an incomplete public submission and accepts a valid fixture submission', async () => {
    await writePublicIntakeConfig(dbHandle.db, {
      enabled: true,
      thankYouText: 'Fixture thank-you.',
    }, await ownerId())

    const invalid = await handle(new Request('http://localhost/api/public/intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ firstName: 'Ada' }),
    }))
    expect(invalid.status).toBe(400)
    expect((await listLeads(dbHandle.db)).some(lead => lead.email === 'ada.fixture@example.com')).toBe(false)

    const before = (await listLeads(dbHandle.db)).length
    const valid = await handle(new Request('http://localhost/api/public/intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'fixture-submit-12345678',
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada.fixture@example.com',
        companyName: 'Fixture Analytical Engines',
        message: 'Please call about a long synthetic inquiry.',
      }),
    }))
    expect(valid.status).toBe(200)
    const payload = await valid.json() as { thankYouText: string }
    expect(payload.thankYouText).toBe('Fixture thank-you.')
    const leads = await listLeads(dbHandle.db)
    expect(leads.length).toBe(before + 1)
    expect(leads.some(lead => lead.email === 'ada.fixture@example.com')).toBe(true)
  })

  it('refuses a public submission while intake is off', async () => {
    const response = await handle(new Request('http://localhost/api/public/intake', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        firstName: 'No',
        lastName: 'Thanks',
        email: 'no-thanks.fixture@example.com',
      }),
    }))
    expect(response.status).toBe(403)
    expect((await listLeads(dbHandle.db)).some(lead => lead.email === 'no-thanks.fixture@example.com')).toBe(false)
  })
})
