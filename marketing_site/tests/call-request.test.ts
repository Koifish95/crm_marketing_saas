import { describe, expect, it, vi } from 'vitest'
import { callRequestSchema, type CallRequestInput } from '../shared/call-request'
import { LeadForwardError, forwardCallRequest, toLeadIntakePayload } from '../server/utils/lead-intake'

const valid: CallRequestInput = {
  firstName: 'Jordan',
  lastName: 'Reyes',
  email: 'jordan@example.test',
  phone: '801 555 0199',
  businessName: 'Example Lawn Care',
  businessType: 'Landscaping or lawn care',
  message: 'We miss calls during jobs.',
  requestId: 'req-12345678',
  attribution: { utm_campaign: 'utah-trades-touch1', landing_page: '/?utm_campaign=utah-trades-touch1' },
}

const config = { url: 'https://sales.example.test/api/public/lead-intake', key: 'secret-intake-key', campaign: 'nuxxion-site' }

describe('call request schema', () => {
  it('needs first and last name, email, business name and type; phone and message are optional', () => {
    expect(callRequestSchema.safeParse(valid).success).toBe(true)
    expect(callRequestSchema.safeParse({ ...valid, phone: '', message: '' }).success).toBe(true)
    expect(callRequestSchema.safeParse({ ...valid, firstName: ' ' }).success).toBe(false)
    expect(callRequestSchema.safeParse({ ...valid, lastName: '' }).success).toBe(false)
    expect(callRequestSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false)
    expect(callRequestSchema.safeParse({ ...valid, businessName: '' }).success).toBe(false)
    expect(callRequestSchema.safeParse({ ...valid, businessType: '' }).success).toBe(false)
    expect(callRequestSchema.safeParse({ ...valid, phone: '12' }).success).toBe(false)
  })

  it('does not accept a website field', () => {
    expect(callRequestSchema.safeParse({ ...valid, website: 'https://lawn.example.test' }).success).toBe(false)
  })
})

describe('forward mapping', () => {
  it('maps onto the keyed intake with source website and the campaign tag', () => {
    const payload = toLeadIntakePayload(valid, config)
    expect(payload).toEqual({
      name: 'Jordan Reyes',
      email: 'jordan@example.test',
      phone: '801 555 0199',
      source: 'website',
      message: [
        'Book a 15-minute call (nuxxion.com)',
        'Business: Example Lawn Care',
        'Type of business: Landscaping or lawn care',
        'Campaign: utah-trades-touch1',
        '',
        'We miss calls during jobs.',
      ].join('\n'),
    })
    expect(Object.keys(payload)).not.toContain('website')
  })

  it('falls back to the configured campaign tag and omits a blank phone', () => {
    const payload = toLeadIntakePayload({ ...valid, phone: '', message: '', attribution: undefined }, config)
    expect(payload.phone).toBeUndefined()
    expect(payload.message).toContain('Campaign: nuxxion-site')
    expect(payload.message.endsWith('Campaign: nuxxion-site')).toBe(true)
  })

  it('posts with the intake key and an idempotency key', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    await expect(forwardCallRequest(valid, config, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ forwarded: true })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(config.url)
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers['X-Intake-Key']).toBe('secret-intake-key')
    expect(headers['Idempotency-Key']).toBe('nuxxion-site-req-12345678')
    expect(JSON.parse(String(init.body))).toEqual(toLeadIntakePayload(valid, config))
  })
})

describe('forwarding switched off', () => {
  it.each([
    { url: '', key: '' },
    { url: config.url, key: '' },
    { url: '', key: config.key },
    { url: '  ', key: '  ' },
  ])('does not call the intake when url or key is missing (%o)', async (partial) => {
    const fetchImpl = vi.fn()
    await expect(forwardCallRequest(valid, partial, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ forwarded: false, reason: 'off' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('failed forward', () => {
  it('raises an error without the key or URL in it', async () => {
    const rejected = vi.fn(async () => new Response('nope', { status: 401 }))
    const error = await forwardCallRequest(valid, config, rejected as unknown as typeof fetch).catch(e => e)
    expect(error).toBeInstanceOf(LeadForwardError)
    expect(error.status).toBe(401)
    expect(String(error.message)).not.toContain(config.key)
    expect(String(error.message)).not.toContain(config.url)

    const unreachable = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${config.url}`)
    })
    const networkError = await forwardCallRequest(valid, config, unreachable as unknown as typeof fetch).catch(e => e)
    expect(networkError).toBeInstanceOf(LeadForwardError)
    expect(networkError.status).toBeNull()
    expect(String(networkError.message)).not.toContain(config.url)
  })
})
