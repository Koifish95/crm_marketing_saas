/**
 * Pure helpers for the Opportunities desk (UI-7, `pages/opportunities/index.vue`).
 * No Vue, no fetch: grouping, filters, labels and create-form validation, so
 * they can be unit tested.
 */
import {
  ACTIVE_OPPORTUNITY_STAGES,
  activityTypeLabel,
  isActiveOpportunityStage,
  opportunityStageLabel,
} from '#shared/utils/pipeline'
import { dollarsToCents, formatUsdGrouped } from '#shared/utils/money'

export type OpportunityDeskView = 'open' | 'won' | 'lost'

export type OpportunityDeskNext = {
  id: number
  description: string
  type: string
  dueAt: string | Date | null
  bucket: string
} | null

export type OpportunityDeskRow = {
  id: number
  accountId: number
  primaryContactId?: number | null
  name: string
  amountCents: number | null
  mrrCents: number | null
  stage: string
  companyName?: string
  updatedAt?: string | Date | null
  nextActivity?: OpportunityDeskNext
}

export type OpportunityDeskGroup<T extends OpportunityDeskRow = OpportunityDeskRow> = {
  stage: string
  label: string
  rows: T[]
}

/** Read the `stage` query into a view plus an optional single active stage. */
export function opportunityDeskFilterFromQuery(stage: unknown): { view: OpportunityDeskView, stage: string | null } {
  if (stage === 'won' || stage === 'lost') {
    return { view: stage, stage: null }
  }
  if (typeof stage === 'string' && isActiveOpportunityStage(stage)) {
    return { view: 'open', stage }
  }
  return { view: 'open', stage: null }
}

/** The `stage` query for a view. Open with no single stage has no query. */
export function opportunityDeskStageQuery(view: OpportunityDeskView, stage: string | null): string | undefined {
  if (view === 'won' || view === 'lost') {
    return view
  }
  return stage && isActiveOpportunityStage(stage) ? stage : undefined
}

/** `?selected=` is a positive integer opportunity id, or nothing. */
export function opportunityDeskSelectedFromQuery(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return null
  }
  const id = Number(value)
  return id > 0 ? id : null
}

/** GET /api/opportunities rejects search longer than 200 characters. */
export const OPPORTUNITY_SEARCH_MAX = 200

export function clipOpportunitySearch(value: string) {
  return value.trim().slice(0, OPPORTUNITY_SEARCH_MAX)
}

/** A later fetch error must not blank rows from the last successful load. */
export function opportunityDeskFetchedRows<T>(
  fetched: T[] | null | undefined,
  lastGood: T[],
): T[] {
  return fetched ?? lastGood
}

export function opportunityDeskCounts(rows: OpportunityDeskRow[]) {
  let open = 0
  let won = 0
  let lost = 0
  for (const row of rows) {
    if (row.stage === 'won') {
      won += 1
    } else if (row.stage === 'lost') {
      lost += 1
    } else if (isActiveOpportunityStage(row.stage)) {
      open += 1
    }
  }
  return { open, won, lost }
}

/**
 * Open view: one group per active stage (Working, Proposal / Quote, Decision),
 * always in pipeline order and always present, so counts can show zero.
 * Won / Lost views: a single group.
 */
export function groupOpportunitiesForDesk<T extends OpportunityDeskRow>(
  rows: T[],
  view: OpportunityDeskView,
  stage: string | null = null,
): OpportunityDeskGroup<T>[] {
  if (view === 'won' || view === 'lost') {
    return [{ stage: view, label: opportunityStageLabel(view), rows: rows.filter(row => row.stage === view) }]
  }
  const stages = stage && isActiveOpportunityStage(stage) ? [stage] : [...ACTIVE_OPPORTUNITY_STAGES]
  return stages.map(code => ({
    stage: code,
    label: opportunityStageLabel(code),
    rows: rows.filter(row => row.stage === code),
  }))
}

/** One-time amount label. Null means nothing recorded, never a fabricated $0. */
export function opportunityOneTimeLabel(cents: number | null | undefined) {
  return cents == null ? 'No one-time amount' : `${formatUsdGrouped(cents)} one-time`
}

export function opportunityRecurringLabel(cents: number | null | undefined) {
  return cents == null ? 'No recurring amount' : `${formatUsdGrouped(cents)}/mo recurring`
}

export function opportunityDueLabel(dueAt: string | Date | null | undefined) {
  if (!dueAt) {
    return 'No due date'
  }
  const date = new Date(dueAt)
  if (Number.isNaN(date.getTime())) {
    return 'No due date'
  }
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function opportunityNextFlag(next: OpportunityDeskNext | undefined) {
  if (!next) {
    return null
  }
  if (next.bucket === 'overdue') {
    return 'Overdue'
  }
  if (next.bucket === 'due_today') {
    return 'Due today'
  }
  return null
}

export function opportunityNextLabel(next: OpportunityDeskNext | undefined) {
  if (!next) {
    return 'No next action'
  }
  return `${activityTypeLabel(next.type)} · ${next.description} · ${opportunityDueLabel(next.dueAt)}`
}

export type OpportunityCreateInput = {
  accountId: string
  name: string
  amount: string
}

export type OpportunityCreateErrors = Partial<Record<keyof OpportunityCreateInput, string>>

/**
 * Client-side checks that mirror `createOpportunitySchema` (company, name up to
 * 200 characters, optional non-negative amount). The server stays the authority.
 */
export function validateOpportunityCreate(input: OpportunityCreateInput): {
  errors: OpportunityCreateErrors
  body: { accountId: number, name: string, amountCents?: number, stage: 'working' } | null
} {
  const errors: OpportunityCreateErrors = {}
  const accountId = Number(input.accountId)
  if (!input.accountId || !Number.isInteger(accountId) || accountId < 1) {
    errors.accountId = 'Choose a company.'
  }
  const name = input.name.trim()
  if (!name) {
    errors.name = 'Enter a name.'
  } else if (name.length > 200) {
    errors.name = 'Use 200 characters or fewer.'
  }
  let amountCents: number | undefined
  const amount = input.amount.trim().replace(/^\$/, '').replace(/,/g, '')
  if (amount) {
    try {
      amountCents = dollarsToCents(amount)
    } catch {
      errors.amount = 'Enter dollars and cents, for example 1500 or 1500.00.'
    }
  }
  if (Object.keys(errors).length) {
    return { errors, body: null }
  }
  return {
    errors,
    body: {
      accountId,
      name,
      ...(amountCents === undefined ? {} : { amountCents }),
      stage: 'working',
    },
  }
}
