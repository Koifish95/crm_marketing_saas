import { describe, expect, it } from 'vitest'
import { marketingHealthBody } from '../server/utils/health'

describe('marketing site health', () => {
  it('returns ok and the release id, and nothing else', () => {
    expect(marketingHealthBody({ RELEASE_ID: '3633ed2abcde' })).toEqual({
      ok: true,
      releaseId: '3633ed2abcde',
    })
    expect(Object.keys(marketingHealthBody({ RELEASE_ID: '3633ed2abcde' }))).toEqual(['ok', 'releaseId'])
  })

  it('falls back to dev when RELEASE_ID is blank', () => {
    expect(marketingHealthBody({})).toEqual({ ok: true, releaseId: 'dev' })
    expect(marketingHealthBody({ RELEASE_ID: '  ' })).toEqual({ ok: true, releaseId: 'dev' })
  })
})
