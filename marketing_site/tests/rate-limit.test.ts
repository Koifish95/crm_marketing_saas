import { beforeEach, describe, expect, it } from 'vitest'
import {
  CALL_REQUEST_LIMIT_PER_VISITOR,
  CALL_REQUEST_LIMIT_SITE_WIDE,
  CALL_REQUEST_WINDOW_MS,
  allowCallRequest,
  resetRateLimit,
  trackedVisitorCount,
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

  it('does not store new visitor entries once the site-wide cap is reached', () => {
    const now = 4_000_000
    for (let i = 0; i < CALL_REQUEST_LIMIT_SITE_WIDE; i++) allowCallRequest(`visitor-${i}`, now)
    const tracked = trackedVisitorCount()
    for (let i = 0; i < 5_000; i++) {
      expect(allowCallRequest(`spoofed-${i}`, now)).toBe(false)
    }
    expect(trackedVisitorCount()).toBe(tracked)
    expect(tracked).toBeLessThanOrEqual(CALL_REQUEST_LIMIT_SITE_WIDE)
  })

  it('keeps the number of stored visitors bounded across many windows', () => {
    let now = 5_000_000
    for (let window = 0; window < 20; window++) {
      for (let i = 0; i < CALL_REQUEST_LIMIT_SITE_WIDE + 50; i++) allowCallRequest(`w${window}-v${i}`, now)
      now += CALL_REQUEST_WINDOW_MS
    }
    expect(trackedVisitorCount()).toBeLessThanOrEqual(CALL_REQUEST_LIMIT_SITE_WIDE * 2 + 1)
  })
})
