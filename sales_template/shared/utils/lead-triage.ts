/** Pure helpers for the Leads list and lead detail triage views. */
import { activityOutcomeLabel, activityTypeLabel, LEAD_STAGES, type LeadStage } from './pipeline'

export const LEAD_SCREENING_FILTERS = ['visible', 'real', 'suspicious', 'spam', 'all'] as const
export type LeadScreeningFilter = typeof LEAD_SCREENING_FILTERS[number]

export const LEAD_DELETED_FILTERS = ['hide', 'only', 'include'] as const
export type LeadDeletedFilter = typeof LEAD_DELETED_FILTERS[number]

export type LeadListFilters = {
  search: string
  stage: LeadStage | ''
  screening: LeadScreeningFilter
  mine: boolean
  deleted: LeadDeletedFilter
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
  const deleted = first(query.deleted)
  return {
    search: first(query.search).slice(0, 200),
    stage: (LEAD_STAGES as readonly string[]).includes(stage) ? stage as LeadStage : '',
    screening: (LEAD_SCREENING_FILTERS as readonly string[]).includes(screening) ? screening as LeadScreeningFilter : 'visible',
    mine: first(query.mine) === 'true',
    deleted: (LEAD_DELETED_FILTERS as readonly string[]).includes(deleted) ? deleted as LeadDeletedFilter : 'hide',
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
  if (filters.deleted !== 'hide') {
    query.deleted = filters.deleted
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

/** The start of a long message, cut at a word, or null when it is short enough to show whole. */
export function shortMessage(message: string, maxChars = 240, maxLines = 6) {
  const byLines = message.split('\n').slice(0, maxLines).join('\n')
  if (byLines === message && message.length <= maxChars) {
    return null
  }
  let cut = byLines.slice(0, maxChars)
  if (byLines.length > maxChars) {
    cut = cut.replace(/\s+\S*$/, '')
  }
  return `${cut.trimEnd()}…`
}

type ContactActivity = { type: string, status: string, outcome: string | null, completedAt: string | Date | null }

/** The latest completed call, email or meeting, or null when nobody has recorded one. */
export function lastLeadContact<T extends ContactActivity>(activities: readonly T[] | null | undefined): T | null {
  const time = (row: T) => new Date(row.completedAt!).getTime()
  return (activities ?? [])
    .filter(row => row.status === 'completed' && row.completedAt && ['call', 'email', 'meeting'].includes(row.type))
    .reduce<T | null>((latest, row) => (!latest || time(row) > time(latest) ? row : latest), null)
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

/** The line under the lead's name: the last contact, or how long ago they came in. */
export function leadContactStatusText(
  lead: { stage: string, createdAt: string | Date | null },
  activities: readonly ContactActivity[] | null | undefined,
  nowMs: number,
) {
  const last = lastLeadContact(activities)
  if (last) {
    const outcome = last.outcome ? `: ${activityOutcomeLabel(last.outcome)}` : ''
    return `Last contacted ${leadDateText(last.completedAt)} (${activityTypeLabel(last.type)}${outcome})`
  }
  const waiting = leadWaitingText(lead.createdAt, nowMs)
  if (lead.stage === 'new') {
    return waiting ? `Waiting ${waiting} for a first response` : ''
  }
  // The stage can be moved by hand, so a later stage does not prove anyone was in touch.
  // Without the activity list (it failed to load), do not claim there was no contact.
  return [waiting && `Came in ${waiting} ago.`, activities && 'No contact recorded.'].filter(Boolean).join(' ')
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
