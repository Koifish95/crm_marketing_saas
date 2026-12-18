/**
 * View helpers for the Proposals list (`/proposals`) and the revision review
 * page (`/proposals/[id]/r/[revisionId]`). Pure functions so the behavior is
 * unit tested without a browser. Business rules stay in `#shared/utils/proposals`.
 */
import { canUploadSignedProposal, proposalStatusLabel } from '#shared/utils/proposals'
import { toBusinessDate } from '#shared/utils/time'

export type ProposalTimestamp = string | number | Date | null | undefined

export type ProposalListRow = {
  id: number
  opportunityId: number
  opportunityName: string
  companyName: string
  proposalNumber: string
  revision: number
  revisionId?: number | null
  status: string
  issuedAt?: ProposalTimestamp
  updatedAt?: ProposalTimestamp
  sentAt: ProposalTimestamp
  validThrough: string | null
  pastValidThrough: boolean
  amountCents: number
  mrrCents: number
  label: string
}

export type ProposalRevisionSummary = {
  id: number
  revision: number
  status: string
  issuedAt?: ProposalTimestamp
  sentAt?: ProposalTimestamp
  acceptedAt?: ProposalTimestamp
  declinedAt?: ProposalTimestamp
  updatedAt?: ProposalTimestamp
  signedPdfPath?: string | null
  signedPdfOriginalName?: string | null
}

export type ProposalBadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'muted'

export const PROPOSAL_LIST_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'issued', label: 'Issued' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'declined', label: 'Declined' },
] as const

export type ProposalListFilter = (typeof PROPOSAL_LIST_FILTERS)[number]['key']

export function proposalStatusTone(status: string): ProposalBadgeTone {
  switch (status) {
    case 'draft': return 'warning'
    case 'issued': return 'brand'
    case 'accepted': return 'success'
    case 'declined': return 'danger'
    case 'superseded': return 'muted'
    default: return 'neutral'
  }
}

/** Status plus "Sent" when an issued revision has gone out. */
export function proposalStatusText(status: string, sentAt: ProposalTimestamp) {
  const label = proposalStatusLabel(status)
  return sentAt && status !== 'draft' ? `${label} · Sent` : label
}

export function proposalDocumentPath(proposalId: number, revisionId: number | null | undefined) {
  return revisionId ? `/proposals/${proposalId}/r/${revisionId}` : null
}

function toMs(value: ProposalTimestamp): number | null {
  if (value === null || value === undefined || value === '') return null
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

/** A stored timestamp as a business-timezone date, or null. */
export function formatProposalTimestamp(value: ProposalTimestamp): string | null {
  const ms = toMs(value)
  return ms === null ? null : toBusinessDate(ms)
}

/** A `YYYY-MM-DD` valid-through date as `Jan 15, 2027`; unknown shapes pass through. */
export function formatValidThrough(ymd: string | null | undefined): string | null {
  if (!ymd) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!match) return ymd
  // Noon UTC is the same calendar day in the business timezone.
  return toBusinessDate(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12))
}

export type ProposalDate = { key: string, label: string, value: string, overdue?: boolean }

/** The dates a person scans a list row for, most decisive first. */
export function proposalRowDates(row: Pick<ProposalListRow, 'status' | 'issuedAt' | 'updatedAt' | 'sentAt' | 'validThrough' | 'pastValidThrough'>): ProposalDate[] {
  const dates: ProposalDate[] = []
  if (row.status === 'draft') {
    const updated = formatProposalTimestamp(row.updatedAt)
    if (updated) dates.push({ key: 'updated', label: 'Updated', value: updated })
  } else {
    const issued = formatProposalTimestamp(row.issuedAt)
    if (issued) dates.push({ key: 'issued', label: 'Issued', value: issued })
    const sent = formatProposalTimestamp(row.sentAt)
    if (sent) dates.push({ key: 'sent', label: 'Sent', value: sent })
  }
  const valid = formatValidThrough(row.validThrough)
  if (valid) {
    dates.push({ key: 'valid', label: row.pastValidThrough ? 'Expired' : 'Valid through', value: valid, overdue: row.pastValidThrough })
  }
  return dates
}

export function proposalFilterFromQuery(value: unknown): ProposalListFilter {
  const raw = Array.isArray(value) ? value[0] : value
  return PROPOSAL_LIST_FILTERS.some(item => item.key === raw) ? raw as ProposalListFilter : 'all'
}

export function proposalMatchesFilter(row: Pick<ProposalListRow, 'status'>, filter: ProposalListFilter) {
  return filter === 'all' || row.status === filter
}

export function filterProposals<T extends Pick<ProposalListRow, 'status'>>(rows: T[], filter: ProposalListFilter): T[] {
  return rows.filter(row => proposalMatchesFilter(row, filter))
}

export function proposalFilterCounts(rows: Array<Pick<ProposalListRow, 'status'>>): Record<ProposalListFilter, number> {
  const counts = Object.fromEntries(PROPOSAL_LIST_FILTERS.map(item => [item.key, 0])) as Record<ProposalListFilter, number>
  for (const row of rows) {
    for (const item of PROPOSAL_LIST_FILTERS) {
      if (proposalMatchesFilter(row, item.key)) counts[item.key] += 1
    }
  }
  return counts
}

export type RevisionReviewState = {
  locked: boolean
  tone: ProposalBadgeTone
  heading: string
  detail: string
}

/** What a person must know before reading or printing this revision. */
export function revisionReviewState(status: string, isCurrent: boolean): RevisionReviewState {
  if (status === 'draft') {
    return {
      locked: false,
      tone: 'warning',
      heading: 'Draft — not issued',
      detail: 'This preview follows the Opportunity’s current lines and letterhead, so it can still change. Edit and issue it from the Opportunity.',
    }
  }
  if (status === 'superseded' || !isCurrent) {
    return {
      locked: true,
      tone: 'muted',
      heading: 'Locked — replaced by a later revision',
      detail: 'This issued snapshot cannot change. A newer revision is now current.',
    }
  }
  return {
    locked: true,
    tone: proposalStatusTone(status),
    heading: 'Locked — issued snapshot',
    detail: 'Issued revisions are immutable. To change anything, create a new revision from the Opportunity.',
  }
}

export type RevisionDownload = { key: string, label: string, href: string, newTab: boolean }

/** The same downloads the Opportunity workspace offers for this revision. */
export function revisionDownloads(
  proposalId: number,
  revision: Pick<ProposalRevisionSummary, 'id' | 'status' | 'signedPdfPath'>,
): RevisionDownload[] {
  if (!canUploadSignedProposal(revision.status)) return []
  const base = `/api/proposals/${proposalId}/revisions/${revision.id}`
  const links: RevisionDownload[] = [{ key: 'pdf', label: 'Download PDF', href: `${base}/pdf`, newTab: false }]
  if (revision.signedPdfPath) {
    links.push(
      { key: 'signed-view', label: 'View Signed PDF', href: `${base}/signed?view=1`, newTab: true },
      { key: 'signed', label: 'Download Signed PDF', href: `${base}/signed`, newTab: false },
    )
  }
  return links
}

/** Lifecycle dates recorded on one revision, in the order they happen. */
export function revisionTimeline(revision: ProposalRevisionSummary): ProposalDate[] {
  const steps: Array<[string, string, ProposalTimestamp]> = [
    ['issued', 'Issued', revision.issuedAt],
    ['sent', 'Sent', revision.sentAt],
    ['accepted', 'Accepted', revision.acceptedAt],
    ['declined', 'Declined', revision.declinedAt],
  ]
  const dates: ProposalDate[] = []
  for (const [key, label, value] of steps) {
    const formatted = formatProposalTimestamp(value)
    if (formatted) dates.push({ key, label, value: formatted })
  }
  if (!dates.length && revision.status === 'draft') {
    const updated = formatProposalTimestamp(revision.updatedAt)
    if (updated) dates.push({ key: 'updated', label: 'Updated', value: updated })
  }
  return dates
}

export function revisionsNewestFirst<T extends Pick<ProposalRevisionSummary, 'revision'>>(revisions: T[]): T[] {
  return [...revisions].sort((a, b) => b.revision - a.revision)
}

export type PrintTarget = { print?: () => void } | null | undefined

/**
 * The review page's Print control. Opens the browser print dialog for the
 * current page; the page's print styles leave only the document. Returns false
 * (and does nothing) when the environment has no print dialog, e.g. during SSR.
 */
export function printProposalDocument(target: PrintTarget = typeof window === 'undefined' ? undefined : window): boolean {
  if (!target || typeof target.print !== 'function') return false
  target.print()
  return true
}
