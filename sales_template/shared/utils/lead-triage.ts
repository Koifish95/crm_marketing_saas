/** Pure helpers for the Leads list and lead detail triage views. */
import { LEAD_STAGES, type LeadStage } from './pipeline'

export const LEAD_SCREENING_FILTERS = ['visible', 'real', 'suspicious', 'spam', 'all'] as const
export type LeadScreeningFilter = typeof LEAD_SCREENING_FILTERS[number]

export type LeadListFilters = {
  search: string
  stage: LeadStage | ''
  screening: LeadScreeningFilter
  mine: boolean
}

function first(value: unknown): string {
  if (Array.isArray(value)) {
    return first(value[0])
  }
  return typeof value === 'string' ? value : ''
}

/** Reads list filters from a route query. Unknown values fall back to the defaults. */
export function leadFiltersFromQuery(query: Record<string, unknown>): LeadListFilters {
  const stage = first(query.stage)
  const screening = first(query.screening)
  return {
    search: first(query.search).slice(0, 200),
    stage: (LEAD_STAGES as readonly string[]).includes(stage) ? stage as LeadStage : '',
    screening: (LEAD_SCREENING_FILTERS as readonly string[]).includes(screening) ? screening as LeadScreeningFilter : 'visible',
    mine: first(query.mine) === 'true',
  }
}

/** Route query for the filters. Defaults are left out so a plain /leads stays plain. */
export function leadFiltersToQuery(filters: LeadListFilters): Record<string, string> {
  const query: Record<string, string> = {}
  const search = filters.search.trim()
  if (search) {
    query.search = search
  }
  if (filters.stage) {
    query.stage = filters.stage
  }
  if (filters.screening !== 'visible') {
    query.screening = filters.screening
  }
  if (filters.mine) {
    query.mine = 'true'
  }
  return query
}

export function hasLeadFilters(filters: LeadListFilters) {
  return Object.keys(leadFiltersToQuery(filters)).length > 0
}

export function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

export function smsHref(phone: string) {
  return `sms:${phone.replace(/[^\d+]/g, '')}`
}

/** Short "waiting" text, for example "3 h" or "2 d". */
export function leadWaitingText(since: string | Date | null | undefined, nowMs: number) {
  if (!since) {
    return ''
  }
  const ms = nowMs - new Date(since).getTime()
  if (!Number.isFinite(ms) || ms < 0) {
    return ''
  }
  const minutes = Math.floor(ms / 60000)
  if (minutes < 60) {
    return `${Math.max(minutes, 1)} min`
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 48) {
    return `${hours} h`
  }
  return `${Math.floor(hours / 24)} d`
}

export function leadDateText(value: string | Date | null | undefined) {
  if (!value) {
    return ''
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// One address, no spaces or characters that start mailto headers or extra recipients.
const SIMPLE_EMAIL = /^[^\s@?&#%,;:/\\<>"'()[\]]+@[^\s@?&#%,;:/\\<>"'()[\]]+\.[^\s@?&#%,;:/\\<>"'()[\]]+$/

/** Safe mailto: link, or '' when the stored value is not a single plain address. */
export function mailtoHref(email: string | null | undefined) {
  const value = (email || '').trim()
  if (!SIMPLE_EMAIL.test(value)) {
    return ''
  }
  return `mailto:${encodeURIComponent(value).replace(/%40/g, '@')}`
}
