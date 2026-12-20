/**
 * In-memory sliding-window limiter for the anonymous call-request route. It keeps one visitor (and the site
 * as a whole) from spending the shared Sales intake quota, which is 300 keyed requests per ten minutes.
 */
const buckets = new Map<string, number[]>()

export const CALL_REQUEST_LIMIT_PER_VISITOR = 5
export const CALL_REQUEST_LIMIT_SITE_WIDE = 60
export const CALL_REQUEST_WINDOW_MS = 10 * 60_000

export function allowRequest(key: string, limit: number, windowMs = CALL_REQUEST_WINDOW_MS, now = Date.now()) {
  const recent = (buckets.get(key) ?? []).filter(timestamp => now - timestamp < windowMs)
  if (recent.length >= limit) {
    buckets.set(key, recent)
    return false
  }
  recent.push(now)
  buckets.set(key, recent)
  if (buckets.size > 10_000) {
    for (const [bucketKey, stamps] of buckets) {
      if (!stamps.some(timestamp => now - timestamp < windowMs)) buckets.delete(bucketKey)
    }
  }
  return true
}

/** Checks the visitor first, so a single visitor over the limit does not use up the site-wide budget. */
export function allowCallRequest(visitor: string, now = Date.now()) {
  return allowRequest(`visitor:${visitor}`, CALL_REQUEST_LIMIT_PER_VISITOR, CALL_REQUEST_WINDOW_MS, now)
    && allowRequest('site', CALL_REQUEST_LIMIT_SITE_WIDE, CALL_REQUEST_WINDOW_MS, now)
}

export function resetRateLimit() {
  buckets.clear()
}
