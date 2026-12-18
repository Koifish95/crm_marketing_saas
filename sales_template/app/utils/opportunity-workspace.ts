import {
  isTerminalOpportunityStage,
  lossReasonLabel,
  opportunityStageLabel,
} from '#shared/utils/pipeline'
import {
  canCreateProposalRevision,
  canRecordIssuedProposalActions,
  canUploadSignedProposal,
  formatProposalLabel,
  isPastValidThrough,
  proposalStatusDisplay,
  resolveSelectedProposalRevision,
} from '#shared/utils/proposals'

/**
 * Pure helpers for the opportunity record (`/opportunities/[id]`). The page and
 * its section components read these so the next-action header, the close
 * confirmation and the proposal revision states can be tested with fixtures.
 */

export const OPPORTUNITY_WORKSPACE_SECTIONS = [
  { id: 'summary', label: 'Summary' },
  { id: 'lines', label: 'Commercial lines' },
  { id: 'proposal', label: 'Proposal' },
  { id: 'activities', label: 'Activities' },
  { id: 'history', label: 'History' },
] as const

export type OpportunityWorkspaceSection = (typeof OPPORTUNITY_WORKSPACE_SECTIONS)[number]['id']

/** `#lines` → `lines`. Unknown or empty hashes return null so the page stays at the top. */
export function opportunityWorkspaceSectionFromHash(hash: string | null | undefined): OpportunityWorkspaceSection | null {
  const key = (hash ?? '').replace(/^#/, '')
  return OPPORTUNITY_WORKSPACE_SECTIONS.find(row => row.id === key)?.id ?? null
}

export type WorkspaceActivity = {
  id: number
  description: string
  status: string
  type: string
  dueAt: string | Date | number | null
}

function dueMs(value: WorkspaceActivity['dueAt']) {
  if (value == null) {
    return Number.POSITIVE_INFINITY
  }
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms
}

/** Open activities, soonest due first. Undated tasks go last; ties keep API order. */
export function openActivitiesByDue<T extends WorkspaceActivity>(activities: T[] | null | undefined): T[] {
  return (activities ?? [])
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.status === 'open')
    .sort((a, b) => dueMs(a.row.dueAt) - dueMs(b.row.dueAt) || a.index - b.index)
    .map(({ row }) => row)
}

export type NextActionFlag = 'Overdue' | 'Due today' | null

/** Overdue / due-today flag in the given time zone (Sales works in America/Denver). */
export function nextActionFlag(
  dueAt: WorkspaceActivity['dueAt'],
  nowMs: number,
  timeZone = 'America/Denver',
): NextActionFlag {
  const ms = dueMs(dueAt)
  if (!Number.isFinite(ms)) {
    return null
  }
  if (ms < nowMs) {
    return 'Overdue'
  }
  const day = (value: number) => new Date(value).toLocaleDateString('en-CA', { timeZone })
  return day(ms) === day(nowMs) ? 'Due today' : null
}

export type OpportunityNextAction<T extends WorkspaceActivity = WorkspaceActivity>
  = | { kind: 'task', activity: T, flag: NextActionFlag, moreOpen: number }
    | { kind: 'none' }
    | { kind: 'won' }
    | { kind: 'lost', reason: string | null }

/**
 * What the header leads with. Open work: the soonest open task, or a prompt to
 * add one. Won: serve the customer. Lost: the reason, with Reopen nearby.
 */
export function opportunityNextAction<T extends WorkspaceActivity>(input: {
  stage: string
  lossReason?: string | null
  activities: T[] | null | undefined
  nowMs: number
}): OpportunityNextAction<T> {
  if (input.stage === 'won') {
    return { kind: 'won' }
  }
  if (input.stage === 'lost') {
    return { kind: 'lost', reason: input.lossReason ? lossReasonLabel(input.lossReason) : null }
  }
  const open = openActivitiesByDue(input.activities)
  const first = open[0]
  if (!first) {
    return { kind: 'none' }
  }
  return { kind: 'task', activity: first, flag: nextActionFlag(first.dueAt, input.nowMs), moreOpen: open.length - 1 }
}

/** Header status line, unchanged from before the redesign: `Open · Working`, `Won`, `Lost`. */
export function opportunityStatusLine(stage: string | null | undefined) {
  if (!stage) {
    return ''
  }
  return isTerminalOpportunityStage(stage) ? opportunityStageLabel(stage) : `Open · ${opportunityStageLabel(stage)}`
}

/**
 * Won and Lost ask first only when open tasks remain, so the person can choose
 * whether to cancel them. With no open tasks the call goes straight through.
 */
export function opportunityCloseRequest(kind: 'won' | 'lost', openCount: number) {
  if (openCount <= 0) {
    return { confirm: false as const, message: '' }
  }
  const remain = openCount === 1 ? 'open activity remains' : 'open activities remain'
  return {
    confirm: true as const,
    message: `${openCount} ${remain}. Cancel them so they leave the daily queue? Completed history is kept. Reopen will not restore cancelled tasks.`,
    confirmLabel: kind === 'won' ? 'Confirm Won' : 'Confirm Lost',
  }
}

export type ProposalRevisionLike = {
  id: number
  revision: number
  status: string
  validThrough: string | null
  sentAt: string | Date | null
  signedPdfPath: string | null
  signedPdfOriginalName: string | null
  amountCents: number
  mrrCents: number
}

export type ProposalBundleLike<R extends ProposalRevisionLike = ProposalRevisionLike> = {
  proposal: { id: number, proposalNumber: string }
  current: R
  revisions: R[]
}

export type ProposalWorkspaceState = 'none' | 'draft' | 'issued' | 'sent' | 'accepted' | 'declined' | 'superseded'

export type ProposalWorkspaceView<R extends ProposalRevisionLike = ProposalRevisionLike> = {
  state: ProposalWorkspaceState
  revision: R | null
  label: string
  status: string
  isCurrent: boolean
  /** Draft text fields are editable. */
  editable: boolean
  /** Issued (or later) revisions never change; a new revision is needed. */
  immutable: boolean
  canIssue: boolean
  canRecordIssued: boolean
  canRevise: boolean
  canUploadSigned: boolean
  hasSigned: boolean
  signedName: string | null
  pastValidThrough: boolean
  previewHref: string | null
  pdfHref: string | null
  signedViewHref: string | null
  signedDownloadHref: string | null
}

/**
 * Everything the proposal section shows for the selected revision. Uses the
 * same shared rules as before (`canCreateProposalRevision`,
 * `canRecordIssuedProposalActions`, `canUploadSignedProposal`).
 */
export function proposalWorkspaceView<R extends ProposalRevisionLike>(
  bundle: ProposalBundleLike<R> | null | undefined,
  selectedId: number | null | undefined,
  todayYmd: string,
): ProposalWorkspaceView<R> {
  if (!bundle) {
    return {
      state: 'none',
      revision: null,
      label: '',
      status: 'No proposal',
      isCurrent: false,
      editable: false,
      immutable: false,
      canIssue: false,
      canRecordIssued: false,
      canRevise: false,
      canUploadSigned: false,
      hasSigned: false,
      signedName: null,
      pastValidThrough: false,
      previewHref: null,
      pdfHref: null,
      signedViewHref: null,
      signedDownloadHref: null,
    }
  }
  const revision = resolveSelectedProposalRevision(bundle.revisions, selectedId, bundle.current)
  const isCurrent = revision.id === bundle.current.id
  const draft = revision.status === 'draft'
  const base = `/api/proposals/${bundle.proposal.id}/revisions/${revision.id}`
  const uploadable = canUploadSignedProposal(revision.status)
  const hasSigned = Boolean(revision.signedPdfPath)
  let state: ProposalWorkspaceState
  if (revision.status === 'issued' && revision.sentAt) {
    state = 'sent'
  } else if (['draft', 'issued', 'accepted', 'declined', 'superseded'].includes(revision.status)) {
    state = revision.status as ProposalWorkspaceState
  } else {
    state = 'issued'
  }
  return {
    state,
    revision,
    label: formatProposalLabel(bundle.proposal.proposalNumber, revision.revision),
    status: proposalStatusDisplay(revision.status, revision.sentAt),
    isCurrent,
    editable: draft,
    immutable: !draft,
    canIssue: draft,
    canRecordIssued: canRecordIssuedProposalActions(revision.status, revision.id, bundle.current.id),
    canRevise: canCreateProposalRevision(bundle.current.status),
    canUploadSigned: uploadable,
    hasSigned,
    signedName: revision.signedPdfOriginalName,
    pastValidThrough: isPastValidThrough(revision.validThrough, todayYmd),
    previewHref: `/proposals/${bundle.proposal.id}/r/${revision.id}`,
    pdfHref: uploadable ? `${base}/pdf` : null,
    signedViewHref: hasSigned ? `${base}/signed?view=1` : null,
    signedDownloadHref: hasSigned ? `${base}/signed` : null,
  }
}

/** Badge tone for a proposal state. */
export function proposalStateTone(state: ProposalWorkspaceState): 'brand' | 'success' | 'warning' | 'danger' | 'muted' | 'neutral' {
  switch (state) {
    case 'draft':
      return 'warning'
    case 'issued':
    case 'sent':
      return 'brand'
    case 'accepted':
      return 'success'
    case 'declined':
      return 'danger'
    case 'superseded':
      return 'muted'
    default:
      return 'neutral'
  }
}

/** True when any field differs. Used to keep unsaved input when data refreshes. */
export function formDiffers(saved: Record<string, string>, current: Record<string, string>) {
  return Object.keys({ ...saved, ...current }).some(key => (saved[key] ?? '') !== (current[key] ?? ''))
}

/**
 * Whether a refreshed record may overwrite the form. Always on first load or a
 * different record; otherwise only when the person has no unsaved edits, or
 * just saved (`force`).
 */
export function shouldSyncForm(input: { previousId: number | null | undefined, nextId: number, dirty: boolean, force?: boolean }) {
  if (input.force || input.previousId == null || input.previousId !== input.nextId) {
    return true
  }
  return !input.dirty
}
