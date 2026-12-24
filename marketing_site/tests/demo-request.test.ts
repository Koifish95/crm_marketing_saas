import { describe, expect, it, vi } from 'vitest'
import { demoRequestFieldNames, demoRequestSchema, type DemoRequestInput } from '../shared/demo-request'
import { LeadForwardError, forwardDemoRequest, toDemoLeadIntakePayload } from '../server/utils/lead-intake'

const valid: DemoRequestInput = {
  firstName: 'Avery',
  lastName: 'Chen',
  academy: 'Northshore Martial Arts',
  email: 'avery@northshore.example',
  phone: '8015550142',
  requestId: 'demo-12345678',
  attribution: {
    utm_source: 'instagram',
    utm_medium: 'social',
    utm_campaign: 'spring-intros',
    utm_content: 'story',
    utm_term: 'kids bjj',
    referrer: 'https://instagram.com/',
    landing_page: '/demo?utm_source=instagram',
  },
}

const config = { url: 'https://sales.example.test/api/public/lead-intake', key: 'secret-intake-key', campaign: 'nuxxion-site' }

describe('demo request', () => {
  it('requires first name, last name, academy, email, and phone', () => {
    expect(demoRequestFieldNames).toEqual(['firstName', 'lastName', 'academy', 'email', 'phone'])
    expect(demoRequestSchema.safeParse(valid).success).toBe(true)
    expect(demoRequestSchema.safeParse({ ...valid, firstName: '  ' }).success).toBe(false)
    expect(demoRequestSchema.safeParse({ ...valid, lastName: '' }).success).toBe(false)
    expect(demoRequestSchema.safeParse({ ...valid, academy: '' }).success).toBe(false)
    expect(demoRequestSchema.safeParse({ ...valid, email: 'not-an-email' }).success).toBe(false)
    expect(demoRequestSchema.safeParse({ ...valid, phone: '12' }).success).toBe(false)
  })

  it('does not accept a website field', () => {
    const parsed = demoRequestSchema.safeParse({ ...valid, website: 'https://academy.example' })
    expect(parsed.success).toBe(false)
  })
})

describe('demo forward mapping', () => {
  it('maps a Martial Arts demo request onto the keyed intake', () => {
    const payload = toDemoLeadIntakePayload(valid, config)
    expect(payload).toEqual({
      name: 'Avery Chen',
      email: 'avery@northshore.example',
      phone: '8015550142',
      source: 'website',
      message: [
        'Martial Arts demo request (nuxxion.com)',
        'Academy: Northshore Martial Arts',
        'Campaign: spring-intros',
      ].join('\n'),
    })
    expect(Object.keys(payload)).not.toContain('website')
  })

  it('falls back to the configured campaign tag', () => {
    const payload = toDemoLeadIntakePayload({ ...valid, attribution: undefined }, config)
    expect(payload.message).toContain('Campaign: nuxxion-site')
  })

  it('marks pitch wording in the academy name so Sales holds the lead for review', () => {
    const payload = toDemoLeadIntakePayload({ ...valid, academy: 'Wasatch SEO Martial Arts' }, config)
    expect(payload.message).toContain('Academy: Wasatch S·EO Martial Arts')
    expect(payload.message.startsWith('Held for review:')).toBe(true)
  })

  it('posts with the intake key and an idempotency key', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    await expect(forwardDemoRequest(valid, config, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ forwarded: true })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(config.url)
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['X-Intake-Key']).toBe('secret-intake-key')
    expect(headers['Idempotency-Key']).toBe('nuxxion-site-demo-12345678')
    expect(JSON.parse(String(init.body))).toEqual(toDemoLeadIntakePayload(valid, config))
  })
})

describe('demo forwarding switched off', () => {
  it.each([
    { url: '', key: '' },
    { url: config.url, key: '' },
    { url: '', key: config.key },
    { url: '  ', key: '  ' },
  ])('does not call the intake when url or key is missing (%o)', async (partial) => {
    const fetchImpl = vi.fn()
    await expect(forwardDemoRequest(valid, partial, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ forwarded: false, reason: 'off' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('failed demo forward', () => {
  it('raises an error without the key or URL in it', async () => {
    const rejected = vi.fn(async () => new Response('nope', { status: 401 }))
    const error = await forwardDemoRequest(valid, config, rejected as unknown as typeof fetch).catch(e => e)
    expect(error).toBeInstanceOf(LeadForwardError)
    expect(error.status).toBe(401)
    expect(String(error.message)).not.toContain(config.key)
    expect(String(error.message)).not.toContain(config.url)

    const unreachable = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${config.url}`)
    })
    const networkError = await forwardDemoRequest(valid, config, unreachable as unknown as typeof fetch).catch(e => e)
    expect(networkError).toBeInstanceOf(LeadForwardError)
    expect(networkError.status).toBeNull()
    expect(String(networkError.message)).not.toContain(config.url)
  })
})
