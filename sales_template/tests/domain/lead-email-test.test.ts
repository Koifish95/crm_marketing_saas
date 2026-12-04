import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, toWebHandler } from 'h3'
import { setUseDbForTests } from '../../server/database'
import { writeLeadScreeningSettings } from '../../server/services/lead-screening'
import { openTestDatabase } from '../helpers/db'

// The route's own logic is under test here, not sign-in.
vi.mock('../../server/utils/auth', () => ({ requireSalesAccess: async () => ({ id: 1 }) }))

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
let handle: (request: Request) => Promise<Response>
const sent: string[][] = []

beforeEach(async () => {
  dbHandle = await openTestDatabase()
  setUseDbForTests(dbHandle.db)
  process.env.RESEND_API_KEY = 'test-only-resend-key'
  sent.length = 0
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
    sent.push((JSON.parse(init.body) as { to: string[] }).to)
    return new Response('{}', { status: 200 })
  }))
  const { default: handler } = await import('../../server/api/settings/lead-screening/test-email.post')
  const app = createApp()
  app.use('/test-email', handler)
  const web = toWebHandler(app)
  handle = request => web(request)
})

afterEach(async () => {
  vi.unstubAllGlobals()
  delete process.env.RESEND_API_KEY
  setUseDbForTests(undefined)
  await dbHandle.close()
})

function test(body: unknown) {
  return handle(new Request('http://localhost/test-email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
}

describe('lead email test route', () => {
  beforeEach(async () => {
    await writeLeadScreeningSettings(dbHandle.db, { alertRecipients: ['owner@work.example', 'me@example.com'] }, null)
  })

  it('tests one address', async () => {
    const res = await test({ to: ['me@example.com'] })
    expect(await res.json()).toEqual({ results: [{ to: 'me@example.com', sent: true }] })
    expect(sent).toEqual([['me@example.com']])
  })

  it('tests a selection, one email per address', async () => {
    await test({ to: ['owner@work.example', 'me@example.com'] })
    expect(sent).toEqual([['owner@work.example'], ['me@example.com']])
  })

  it('tests all saved addresses when none are named', async () => {
    const res = await test({})
    expect((await res.json() as { results: unknown[] }).results).toHaveLength(2)
    expect(sent).toEqual([['owner@work.example'], ['me@example.com']])
  })

  it('refuses an address that is not on the saved list', async () => {
    const res = await test({ to: ['stranger@example.com'] })
    expect(res.status).toBe(400)
    expect(sent).toEqual([])
  })
})
