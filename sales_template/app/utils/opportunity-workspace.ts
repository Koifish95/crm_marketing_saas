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
import { localDateKey } from '#shared/utils/queue'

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

/** Anchors outside the section nav that deep links may also target. */
export const OPPORTUNITY_WORKSPACE_EXTRA_TARGETS = ['outcome', 'handoff'] as const

export type OpportunityWorkspaceTarget = OpportunityWorkspaceSection | (typeof OPPORTUNITY_WORKSPACE_EXTRA_TARGETS)[number]

/** Any supported load hash: a section, `#outcome` (stage and close) or `#handoff` (won checklist). */
export function opportunityWorkspaceTargetFromHash(hash: string | null | undefined): OpportunityWorkspaceTarget | null {
  const section = opportunityWorkspaceSectionFromHash(hash)
  if (section) {
    return section
  }
  const key = (hash ?? '').replace(/^#/, '')
  return (OPPORTUNITY_WORKSPACE_EXTRA_TARGETS as readonly string[]).includes(key)
    ? key as OpportunityWorkspaceTarget
    : null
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

/**
 * Overdue / due-today flag by calendar day in the given time zone (Sales works
 * in America/Denver), matching the daily queue buckets: a task due earlier
 * today is Due today, not Overdue.
 */
export function nextActionFlag(
  dueAt: WorkspaceActivity['dueAt'],
  nowMs: number,
  timeZone = 'America/Denver',
): NextActionFlag {
  const ms = dueMs(dueAt)
  if (!Number.isFinite(ms)) {
    return null
  }
  const dueKey = localDateKey(ms, timeZone)
  const todayKey = localDateKey(nowMs, timeZone)
  if (dueKey < todayKey) {
    return 'Overdue'
  }
  return dueKey === todayKey ? 'Due today' : null
}

export type OpportunityNextAction<T extends WorkspaceActivity = WorkspaceActivity>
  = | { kind: 'task', activity: T, flag: NextActionFlag, moreOpen: number }
    | { kind: 'none' }
    | { kind: 'unavailable' }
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
  /** Activities failed to load: the next action is unknown, not missing. */
  activitiesFailed?: boolean
  /** Task whose completion form is open in the header. It stays the next action until that form closes, so typed text is kept. */
  heldId?: number | null
  nowMs: number
}): OpportunityNextAction<T> {
  if (input.stage === 'won') {
    return { kind: 'won' }
  }
  if (input.stage === 'lost') {
    return { kind: 'lost', reason: input.lossReason ? lossReasonLabel(input.lossReason) : null }
  }
  if (input.activitiesFailed) {
    return { kind: 'unavailable' }
  }
  const open = openActivitiesByDue(input.activities)
  const first = open.find(row => row.id === input.heldId) ?? open[0]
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
 * `null` means activities could not be loaded: ask anyway, because open tasks
 * may still exist.
 */
export function opportunityCloseRequest(kind: 'won' | 'lost', openCount: number | null) {
  const confirmLabel = kind === 'won' ? 'Confirm Won' : 'Confirm Lost'
  if (openCount == null) {
    return {
      confirm: true as const,
      message: 'Activities could not be loaded, so open activities may remain. Cancel any open ones so they leave the daily queue? Completed history is kept. Reopen will not restore cancelled tasks.',
      confirmLabel,
    }
  }
  if (openCount <= 0) {
    return { confirm: false as const, message: '' }
  }
  const remain = openCount === 1 ? 'open activity remains' : 'open activities remain'
  return {
    confirm: true as const,
    message: `${openCount} ${remain}. Cancel them so they leave the daily queue? Completed history is kept. Reopen will not restore cancelled tasks.`,
    confirmLabel,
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
 * The revision the draft form edits: the chain's Draft, if any. Only a Draft is
 * editable, so selecting an issued revision never touches the draft fields.
 */
export function proposalDraftRevision<R extends ProposalRevisionLike>(bundle: ProposalBundleLike<R> | null | undefined): R | null {
  if (!bundle) {
    return null
  }
  if (bundle.current.status === 'draft') {
    return bundle.current
  }
  return bundle.revisions.find(row => row.status === 'draft') ?? null
}

/**
 * Issue is allowed only for a saved draft: never while the form holds unsaved
 * text (the server snapshots the saved revision, not the form).
 */
export function proposalCanIssueNow(input: { canIssue: boolean, draftDirty: boolean, saving: boolean }) {
  return input.canIssue && !input.draftDirty && !input.saving
}

/** Owner choices: active assignees, plus the current owner when inactive so the select never drops them. */
export function opportunityOwnerOptions(
  assignees: Array<{ id: number, displayName: string }> | null | undefined,
  currentOwnerId: number | null | undefined,
) {
  const rows = (assignees ?? []).map(row => ({ id: row.id, label: row.displayName }))
  if (currentOwnerId != null && !rows.some(row => row.id === currentOwnerId)) {
    // Without a loaded assignee list the owner's status is unknown, not inactive.
    rows.unshift({ id: currentOwnerId, label: assignees ? 'Current owner (inactive)' : 'Current owner' })
  }
  return rows
}

/**
 * PATCH value for the owner: only a changed owner is sent, so saving other
 * details never re-validates (and fails on) a deactivated current owner.
 */
export function ownerPatchValue(savedOwnerId: number | null | undefined, formValue: string): number | undefined {
  if (!formValue) {
    return undefined
  }
  const next = Number(formValue)
  return next === (savedOwnerId ?? null) ? undefined : next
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

/**
 * The form after a save finishes. A field the person changed while the save
 * was running keeps the typed text (so it reads as unsaved); every other field
 * takes the saved value. With no sent snapshot, the saved record wins.
 */
export function formAfterSave<T extends Record<string, string>>(input: { sent: T | null, current: T, saved: T }): T {
  const { sent, current, saved } = input
  if (!sent) {
    return { ...saved }
  }
  const next = { ...saved }
  for (const key of Object.keys(saved) as (keyof T)[]) {
    if (current[key] !== sent[key]) {
      next[key] = current[key]
    }
  }
  return next
}

export type CompletionEntryPoint = 'next' | 'list'

/**
 * One activity has one completion form. Clicking Complete for the activity whose
 * form is already open from the other entry point (next-action card vs.
 * Activities list) must not remount it, or the typed outcome and notes are lost:
 * it moves focus to the open form instead.
 */
export function completionToggle(
  state: { completingId: number | null, completingFrom: CompletionEntryPoint },
  activityId: number,
  from: CompletionEntryPoint,
): 'open' | 'close' | 'focus' {
  if (state.completingId !== activityId) {
    return 'open'
  }
  return state.completingFrom === from ? 'close' : 'focus'
}
