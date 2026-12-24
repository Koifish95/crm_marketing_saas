export const PROPOSAL_STATUSES = ['draft', 'issued', 'accepted', 'declined', 'superseded'] as const
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  accepted: 'Accepted',
  declined: 'Declined',
  superseded: 'Superseded',
}

export const PROPOSAL_LETTERHEAD_SETTING_KEY = 'sales.proposal_letterhead'
export const SIGNATURE_ACCEPTANCE_COPY = 'Accepted by ____________________________    Date ____________    Name ____________________________'

/** Words for monthly prices on new proposals. Revisions issued before them are stored as 'mrr'. */
export const CURRENT_PRICE_WORDING = 'per_month'

/** The monthly words of a proposal document. An older revision keeps the words, and the $0 total, it was sent with. */
export function proposalMonthlyWords(doc: { priceWording: string, mrrCents: number }) {
  return doc.priceWording === CURRENT_PRICE_WORDING
    ? { suffix: 'per month', totalLabel: 'Total per month', showTotal: doc.mrrCents !== 0 }
    : { suffix: 'MRR', totalLabel: 'Monthly recurring (MRR)', showTotal: true }
}

/** The footer is skipped when it repeats the Terms verbatim (new Drafts copy the footer into Terms). */
export function proposalFooterToPrint(doc: { terms?: string | null, letterheadFooter?: string | null }): string {
  const footer = (doc.letterheadFooter ?? '').trim()
  if (!footer) return ''
  return footer === (doc.terms ?? '').trim() ? '' : footer
}

export function isProposalStatus(value: string): value is ProposalStatus {
  return (PROPOSAL_STATUSES as readonly string[]).includes(value)
}

export function proposalStatusLabel(status: string) {
  return isProposalStatus(status) ? PROPOSAL_STATUS_LABELS[status] : status
}

export function proposalStatusDisplay(status: string, sentAt: string | Date | null | undefined) {
  const label = proposalStatusLabel(status)
  return sentAt ? `${label} · Sent` : label
}

export function formatProposalLabel(proposalNumber: string, revision: number) {
  return `${proposalNumber} r${revision}`
}

export function resolveSelectedProposalRevision<T extends { id: number }>(
  revisions: T[],
  selectedId: number | null | undefined,
  current: T,
): T {
  return revisions.find(row => row.id === selectedId) ?? current
}

export function canCreateProposalRevision(currentStatus: string) {
  return currentStatus !== 'draft'
}

export function canUploadSignedProposal(status: string) {
  return status !== 'draft'
}

export function canRecordIssuedProposalActions(status: string, selectedId: number, currentId: number) {
  return selectedId === currentId && status === 'issued'
}

export function isPastValidThrough(validThrough: string | null | undefined, todayYmd: string) {
  if (!validThrough) {
    return false
  }
  return validThrough < todayYmd
}
