import { beforeEach, describe, expect, it } from 'vitest'
import {
  CALL_REQUEST_LIMIT_PER_VISITOR,
  CALL_REQUEST_LIMIT_SITE_WIDE,
  CALL_REQUEST_WINDOW_MS,
  allowCallRequest,
  resetRateLimit,
} from '../server/utils/rate-limit'

describe('call request rate limit', () => {
  beforeEach(() => resetRateLimit())

  it('limits one visitor within the window and allows them again after it', () => {
    const now = 1_000_000
    for (let i = 0; i < CALL_REQUEST_LIMIT_PER_VISITOR; i++) {
      expect(allowCallRequest('203.0.113.9', now)).toBe(true)
    }
    expect(allowCallRequest('203.0.113.9', now)).toBe(false)
    expect(allowCallRequest('203.0.113.10', now)).toBe(true)
    expect(allowCallRequest('203.0.113.9', now + CALL_REQUEST_WINDOW_MS)).toBe(true)
  })

  it('caps the whole site below the shared Sales intake quota', () => {
    const now = 2_000_000
    for (let i = 0; i < CALL_REQUEST_LIMIT_SITE_WIDE; i++) {
      expect(allowCallRequest(`visitor-${i}`, now)).toBe(true)
    }
    expect(allowCallRequest('one-more-visitor', now)).toBe(false)
    expect(CALL_REQUEST_LIMIT_SITE_WIDE).toBeLessThan(300)
  })

  it('does not let a blocked visitor use up the site-wide budget', () => {
    const now = 3_000_000
    for (let i = 0; i < CALL_REQUEST_LIMIT_PER_VISITOR + 20; i++) allowCallRequest('noisy', now)
    for (let i = 0; i < CALL_REQUEST_LIMIT_SITE_WIDE - CALL_REQUEST_LIMIT_PER_VISITOR; i++) {
      expect(allowCallRequest(`visitor-${i}`, now)).toBe(true)
    }
  })
})
