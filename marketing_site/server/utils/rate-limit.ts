/**
 * In-memory sliding-window limiter for the anonymous call-request route. It keeps one visitor (and the site
 * as a whole) from spending the shared Sales intake quota, which is 300 keyed requests per ten minutes.
 *
 * Memory stays bounded: a visitor entry is only stored when a request is accepted, so at most
 * CALL_REQUEST_LIMIT_SITE_WIDE visitors can hold in-window stamps at once. Rejected requests (visitor over
 * the limit, or the site cap reached) never add a new key, so spoofed or rotating addresses cannot grow
 * the map. Expired visitor entries are dropped whenever the map grows past MAX_TRACKED_VISITORS.
 */
const visitors = new Map<string, number[]>()
let siteStamps: number[] = []

export const CALL_REQUEST_LIMIT_PER_VISITOR = 5
export const CALL_REQUEST_LIMIT_SITE_WIDE = 60
export const CALL_REQUEST_WINDOW_MS = 10 * 60_000
const MAX_TRACKED_VISITORS = CALL_REQUEST_LIMIT_SITE_WIDE * 2

function recentStamps(stamps: number[] | undefined, now: number) {
  return (stamps ?? []).filter(timestamp => now - timestamp < CALL_REQUEST_WINDOW_MS)
}

function pruneVisitors(now: number) {
  for (const [key, stamps] of visitors) {
    const recent = recentStamps(stamps, now)
    if (recent.length === 0) visitors.delete(key)
    else visitors.set(key, recent)
  }
}

/** Checks the visitor first, so a single visitor over the limit does not use up the site-wide budget. */
export function allowCallRequest(visitor: string, now = Date.now()) {
  const key = `visitor:${visitor}`
  const visitorRecent = recentStamps(visitors.get(key), now)
  if (visitorRecent.length >= CALL_REQUEST_LIMIT_PER_VISITOR) {
    visitors.set(key, visitorRecent)
    return false
  }

  siteStamps = recentStamps(siteStamps, now)
  if (siteStamps.length >= CALL_REQUEST_LIMIT_SITE_WIDE) {
    if (visitorRecent.length === 0) visitors.delete(key)
    else visitors.set(key, visitorRecent)
    return false
  }

  siteStamps.push(now)
  visitorRecent.push(now)
  visitors.set(key, visitorRecent)
  if (visitors.size > MAX_TRACKED_VISITORS) pruneVisitors(now)
  return true
}

/** Number of visitor entries held in memory. Exposed for tests. */
export function trackedVisitorCount() {
  return visitors.size
}

export function resetRateLimit() {
  visitors.clear()
  siteStamps = []
}
