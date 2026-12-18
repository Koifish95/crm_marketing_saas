import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  OPPORTUNITY_WORKSPACE_SECTIONS,
  completionToggle,
  formAfterSave,
  formDiffers,
  nextActionFlag,
  openActivitiesByDue,
  opportunityCloseRequest,
  opportunityNextAction,
  opportunityStatusLine,
  opportunityOwnerOptions,
  opportunityWorkspaceSectionFromHash,
  opportunityWorkspaceTargetFromHash,
  ownerPatchValue,
  proposalCanIssueNow,
  proposalDraftRevision,
  proposalStateTone,
  proposalWorkspaceView,
  shouldSyncForm,
  type ProposalRevisionLike,
  type WorkspaceActivity,
} from '../../app/utils/opportunity-workspace'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const page = read('app/pages/opportunities/[id].vue')
const proposal = read('app/components/opportunities/WorkspaceProposal.vue')
const linesSection = read('app/components/opportunities/WorkspaceLines.vue')
const template = page.slice(page.indexOf('<template>'), page.indexOf('<style>'))

// Synthetic fixtures only. Fixed clock: 2026-12-18 12:00 America/Denver (19:00 UTC).
const NOW = Date.UTC(2026, 11, 18, 19, 0)
const HOUR = 60 * 60 * 1000

function task(id: number, dueAt: number | null, status = 'open', extra: Partial<WorkspaceActivity> = {}): WorkspaceActivity {
  return { id, description: `Task ${id}`, status, type: 'call', dueAt, ...extra }
}

function revision(id: number, n: number, status: string, extra: Partial<ProposalRevisionLike> = {}): ProposalRevisionLike {
  return {
    id,
    revision: n,
    status,
    validThrough: null,
    sentAt: null,
    signedPdfPath: null,
    signedPdfOriginalName: null,
    amountCents: 250000,
    mrrCents: 9900,
    ...extra,
  }
}

function bundle(revisions: ProposalRevisionLike[], currentId: number) {
  return {
    proposal: { id: 41, proposalNumber: 'P-2026-0041' },
    current: revisions.find(row => row.id === currentId)!,
    revisions,
  }
}

describe('opportunity workspace: sections and deep links', () => {
  it('lists Summary, Commercial lines, Proposal, Activities, History in that order', () => {
    expect(OPPORTUNITY_WORKSPACE_SECTIONS.map(row => row.id)).toEqual(['summary', 'lines', 'proposal', 'activities', 'history'])
  })

  it('reads a section from the URL hash and ignores unknown hashes', () => {
    expect(opportunityWorkspaceSectionFromHash('#proposal')).toBe('proposal')
    expect(opportunityWorkspaceSectionFromHash('lines')).toBe('lines')
    expect(opportunityWorkspaceSectionFromHash('#nope')).toBeNull()
    expect(opportunityWorkspaceSectionFromHash('')).toBeNull()
    expect(opportunityWorkspaceSectionFromHash(undefined)).toBeNull()
  })

  it('renders every section with its id, so /opportunities/{id}#section links land on it', () => {
    for (const section of OPPORTUNITY_WORKSPACE_SECTIONS) {
      expect(template).toContain(`id="${section.id}"`)
    }
    expect(template).toContain(':href="`#${section.id}`"')
    expect(page).toContain('opportunityWorkspaceTargetFromHash(route.hash)')
  })

  it('also lands #outcome and #handoff on load, and both can take focus', () => {
    expect(opportunityWorkspaceTargetFromHash('#outcome')).toBe('outcome')
    expect(opportunityWorkspaceTargetFromHash('#handoff')).toBe('handoff')
    expect(opportunityWorkspaceTargetFromHash('#proposal')).toBe('proposal')
    expect(opportunityWorkspaceTargetFromHash('#nope')).toBeNull()
    expect(template).toMatch(/id="outcome"[\s\S]{0,120}tabindex="-1"/)
    expect(template).toMatch(/id="handoff"\s+class="opp-handoff"\s+tabindex="-1"/)
    expect(template).toContain('@click="focusSection(\'handoff\')"')
    expect(template).toContain('@click="focusSection(\'outcome\')"')
  })

  it('shows identity, stage, value and next action before the sections', () => {
    const order = ['record-identity-name', 'opportunityHeaderStatus', 'One-time', 'Recurring', 'Next action', 'id="outcome"', 'aria-label="Opportunity sections"', 'id="summary"']
    const positions = order.map(marker => template.indexOf(marker))
    for (const position of positions) {
      expect(position).toBeGreaterThan(-1)
    }
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  it('keeps sections mounted (no tabs), so switching sections never drops typed input', () => {
    expect(template).not.toMatch(/v-if="activeSection/)
    expect(template).toMatch(/v-show="editingDetails"\s+id="opp-details-form"/)
    expect(linesSection).toMatch(/v-show="adding"\s+id="opp-line-add"/)
  })

  it('keeps the existing record links', () => {
    expect(template).toContain(':to="`/companies/${opportunity.accountId}`"')
    expect(template).toContain(':to="`/leads/${opportunity.sourceLeadId}`"')
    expect(proposal).toContain(':to="`/proposals/${bundle.proposal.id}/r/${selected.id}`"')
  })
})

describe('opportunity workspace: next action', () => {
  it('picks the soonest open task, undated last, and counts the rest', () => {
    const list = [task(1, NOW + 48 * HOUR), task(2, null), task(3, NOW - HOUR, 'completed'), task(4, NOW + 2 * HOUR)]
    expect(openActivitiesByDue(list).map(row => row.id)).toEqual([4, 1, 2])
    const next = opportunityNextAction({ stage: 'working', activities: list, nowMs: NOW })
    expect(next).toMatchObject({ kind: 'task', activity: { id: 4 }, flag: 'Due today', moreOpen: 2 })
  })

  it('flags overdue and due-today tasks in Denver time', () => {
    expect(nextActionFlag(NOW - 1, NOW)).toBe('Due today')
    expect(nextActionFlag(NOW - 24 * HOUR, NOW)).toBe('Overdue')
    expect(nextActionFlag(NOW + 4 * HOUR, NOW)).toBe('Due today')
    expect(nextActionFlag(NOW + 24 * HOUR, NOW)).toBeNull()
    expect(nextActionFlag(null, NOW)).toBeNull()
  })

  it('asks for a next action when open work has none', () => {
    expect(opportunityNextAction({ stage: 'decision', activities: [task(1, NOW, 'cancelled')], nowMs: NOW })).toEqual({ kind: 'none' })
    // An open completion form holds its task in the header when an earlier task is added, and lets go when it closes.
    const earlierAdded = [task(1, NOW), task(2, NOW - 86_400_000)]
    expect(opportunityNextAction({ stage: 'working', activities: earlierAdded, heldId: 1, nowMs: NOW })).toMatchObject({ kind: 'task', activity: { id: 1 }, moreOpen: 1 })
    expect(opportunityNextAction({ stage: 'working', activities: earlierAdded, heldId: null, nowMs: NOW })).toMatchObject({ activity: { id: 2 } })
    expect(opportunityNextAction({ stage: 'working', activities: [task(1, NOW, 'completed'), task(2, NOW)], heldId: 1, nowMs: NOW })).toMatchObject({ activity: { id: 2 } })
    expect(opportunityNextAction({ stage: 'working', activities: null, nowMs: NOW })).toEqual({ kind: 'none' })
  })

  it('leads with serving the customer when Won and with the reason when Lost', () => {
    expect(opportunityNextAction({ stage: 'won', activities: [task(1, NOW)], nowMs: NOW })).toEqual({ kind: 'won' })
    expect(opportunityNextAction({ stage: 'lost', lossReason: 'budget', activities: [], nowMs: NOW })).toMatchObject({ kind: 'lost' })
    expect(opportunityNextAction({ stage: 'lost', lossReason: null, activities: [], nowMs: NOW })).toEqual({ kind: 'lost', reason: null })
  })

  it('keeps the header status line wording', () => {
    expect(opportunityStatusLine('working')).toBe('Open · Working')
    expect(opportunityStatusLine('won')).toBe('Won')
    expect(opportunityStatusLine('lost')).toBe('Lost')
    expect(opportunityStatusLine(undefined)).toBe('')
  })

  it('completes the next task in place with the shared completion form', () => {
    expect(template).toContain('toggleComplete(nextAction.activity, \'next\')')
    expect(template).toMatch(/completeActivity\(nextAction\.activity, payload\)/)
    expect(page).toContain('nextActivity: payload.next')
  })
})

describe('opportunity workspace: next action buckets and load errors', () => {
  it('uses Denver calendar days like the daily queue: earlier today is Due today', () => {
    // 2026-12-18 15:00 UTC (08:00 Denver) at 18:00 UTC is due today, not overdue.
    expect(nextActionFlag(Date.UTC(2026, 11, 18, 15, 0), Date.UTC(2026, 11, 18, 18, 0))).toBe('Due today')
    // 2026-12-18 06:00 UTC is 2026-12-17 23:00 in Denver: yesterday, so Overdue.
    expect(nextActionFlag(Date.UTC(2026, 11, 18, 6, 0), NOW)).toBe('Overdue')
    // 2026-12-19 06:00 UTC is still 2026-12-18 in Denver.
    expect(nextActionFlag(Date.UTC(2026, 11, 19, 6, 0), NOW)).toBe('Due today')
    expect(page).not.toMatch(/ms < nowMs/)
  })

  it('a failed activities load is unavailable, not "No next action"', () => {
    expect(opportunityNextAction({ stage: 'working', activities: [], activitiesFailed: true, nowMs: NOW })).toEqual({ kind: 'unavailable' })
    expect(opportunityNextAction({ stage: 'won', activities: [], activitiesFailed: true, nowMs: NOW })).toEqual({ kind: 'won' })
    expect(page).toContain('activitiesFailed: Boolean(activitiesError.value)')
    expect(template).toContain('Next action unavailable')
  })

  it('with activities unknown, Won and Lost still ask before closing', () => {
    const unknown = opportunityCloseRequest('won', null)
    expect(unknown.confirm).toBe(true)
    expect(unknown.message).toContain('could not be loaded')
    expect(page).toContain('const openCount = computed(() => activitiesError.value ? null : openActivities.value.length)')
  })
})

describe('opportunity workspace: record change', () => {
  it('resets activity type and cancel-open choice when the id changes on the same page', () => {
    const block = page.slice(page.indexOf('watch(id, () => {'))
    const body = block.slice(0, block.indexOf('\n})'))
    expect(body).toContain('activityType.value = \'call\'')
    expect(body).toContain('cancelOpenOnClose.value = true')
    expect(body).toContain('confirmClose.value = null')
    expect(body).toContain('activityDescription.value = \'\'')
  })
})

describe('opportunity workspace: owner', () => {
  it('keeps an inactive current owner selectable and does not resend an unchanged owner', () => {
    const options = opportunityOwnerOptions([{ id: 2, displayName: 'Synthetic Rep' }], 9)
    expect(options).toEqual([{ id: 9, label: 'Current owner (inactive)' }, { id: 2, label: 'Synthetic Rep' }])
    expect(opportunityOwnerOptions([{ id: 2, displayName: 'Synthetic Rep' }], 2)).toHaveLength(1)
    // Assignees failed to load: the owner is unknown, never reported inactive.
    expect(opportunityOwnerOptions(null, 9)).toEqual([{ id: 9, label: 'Current owner' }])
    expect(opportunityOwnerOptions(undefined, 9)).toEqual([{ id: 9, label: 'Current owner' }])
    expect(opportunityOwnerOptions([], 9)).toEqual([{ id: 9, label: 'Current owner (inactive)' }])
    expect(ownerPatchValue(9, '9')).toBeUndefined()
    expect(ownerPatchValue(9, '2')).toBe(2)
    expect(ownerPatchValue(null, '')).toBeUndefined()
    expect(page).toContain('ownerUserId: ownerPatchValue(opportunity.value?.ownerUserId, ownerUserId.value)')
    expect(template).toContain('v-for="person in ownerOptions"')
  })
})

describe('opportunity workspace: stage changes', () => {
  it('stage buttons save the chosen active stage and mark the current one', () => {
    expect(template).toMatch(/v-for="code in ACTIVE_OPPORTUNITY_STAGES"/)
    expect(template).toContain(':aria-pressed="opportunity.stage === code ? \'true\' : \'false\'"')
    expect(template).toContain(':disabled="terminal || opportunity.stage === code || saving"')
    expect(template).toContain('@click="save(code)"')
    expect(page).toMatch(/stage: nextStage,/)
    expect(page).toContain('`Moved to ${opportunityStageLabel(nextStage)}.`')
  })

  it('says that a stage change also saves unsaved detail edits', () => {
    expect(template).toMatch(/v-if="detailsDirty"[\s\S]{0,80}Changing stage also saves your unsaved detail edits\./)
  })
})

describe('opportunity workspace: won / lost confirmation and open task cancellation', () => {
  it('goes straight through with no open tasks', () => {
    expect(opportunityCloseRequest('won', 0)).toEqual({ confirm: false, message: '' })
    expect(opportunityCloseRequest('lost', 0).confirm).toBe(false)
  })

  it('asks first when open tasks remain, with the cancellation warning', () => {
    const one = opportunityCloseRequest('won', 1)
    expect(one.confirm).toBe(true)
    expect(one.message).toBe('1 open activity remains. Cancel them so they leave the daily queue? Completed history is kept. Reopen will not restore cancelled tasks.')
    const three = opportunityCloseRequest('lost', 3)
    expect(three.message.startsWith('3 open activities remain.')).toBe(true)
    expect(three.confirm && three.confirmLabel).toBe('Confirm Lost')
  })

  it('Mark Won / Mark Lost only open the confirm step when it applies, and move focus to it', () => {
    expect(page).toMatch(/async function requestWon\(\) \{\s*if \(opportunityCloseRequest\('won', openCount\.value\)\.confirm\) \{\s*await askClose\('won'\)\s*return\s*\}\s*await markWon\(\)/)
    expect(page).toMatch(/async function requestLost\(\) \{\s*if \(opportunityCloseRequest\('lost', openCount\.value\)\.confirm\) \{\s*await askClose\('lost'\)\s*return\s*\}\s*await markLost\(\)/)
    expect(page).toMatch(/async function askClose[\s\S]{0,120}confirmEl\.value\?\.focus\(\)/)
  })

  it('sends the cancel-open-tasks choice (default on) with Won and Lost', () => {
    expect(page).toContain('const cancelOpenOnClose = ref(true)')
    expect(page).toMatch(/\/won`, \{\s*method: 'POST',\s*body: \{ cancelOpenActivities: cancelOpenOnClose\.value \}/)
    expect(page).toMatch(/\/lost`, \{\s*method: 'POST',\s*body: \{\s*lossReason: lossReason\.value,\s*lossNotes: lossNotes\.value \|\| undefined,\s*cancelOpenActivities: cancelOpenOnClose\.value,/)
    expect(template).toContain('Cancel remaining open activities (recommended)')
    expect(template).toMatch(/@click="confirmClose === 'won' \? markWon\(\) : markLost\(\)"/)
  })

  it('refreshes activities and the handoff after Won', () => {
    const won = page.slice(page.indexOf('async function markWon'), page.indexOf('async function markLost'))
    expect(won).toContain('await refreshActivities()')
    expect(won).toContain('await refreshHandoff()')
  })
})

describe('opportunity workspace: reopen and handoff', () => {
  it('Reopen posts to /reopen and reports Decision', () => {
    expect(page).toContain('$fetch(`/api/opportunities/${id.value}/reopen`, { method: \'POST\' })')
    expect(page).toContain('\'Reopened to Decision.\'')
    expect(template).toMatch(/@click="reopen"/)
  })

  it('shows the serve handoff only for Won, with a deep link from the next action', () => {
    expect(template).toMatch(/v-if="opportunity\.stage === 'won' && handoff"\s+id="handoff"/)
    expect(template).toContain('href="#handoff"')
    expect(template).toContain('v-for="step in handoff.nextSteps"')
  })
})

describe('opportunity workspace: unsaved input', () => {
  it('detects changed fields', () => {
    expect(formDiffers({ a: 'x', b: '' }, { a: 'x', b: '' })).toBe(false)
    expect(formDiffers({ a: 'x' }, { a: 'y' })).toBe(true)
    expect(formDiffers({ a: 'x' }, { a: 'x', b: 'new' })).toBe(true)
  })

  it('syncs on first load, a different record, or after saving; otherwise keeps edits', () => {
    expect(shouldSyncForm({ previousId: null, nextId: 7, dirty: true })).toBe(true)
    expect(shouldSyncForm({ previousId: 6, nextId: 7, dirty: true })).toBe(true)
    expect(shouldSyncForm({ previousId: 7, nextId: 7, dirty: true })).toBe(false)
    expect(shouldSyncForm({ previousId: 7, nextId: 7, dirty: false })).toBe(true)
    expect(shouldSyncForm({ previousId: 7, nextId: 7, dirty: true, force: true })).toBe(true)
  })

  it('text typed while a save runs survives the save and reads as unsaved', () => {
    // Synthetic case: Save sent name "Acme renewal"; the person then typed notes.
    const sent = { name: 'Acme renewal', notes: 'Call Tue' }
    const current = { name: 'Acme renewal', notes: 'Call Tue, then email' }
    const saved = { name: 'Acme renewal', notes: 'Call Tue' }
    const after = formAfterSave({ sent, current, saved })
    expect(after).toEqual({ name: 'Acme renewal', notes: 'Call Tue, then email' })
    expect(formDiffers(saved, after)).toBe(true)
    // Untouched fields take the saved value (the server may normalize them).
    expect(formAfterSave({ sent: { a: ' x ' }, current: { a: ' x ' }, saved: { a: 'x' } })).toEqual({ a: 'x' })
    // No snapshot: the saved record wins.
    expect(formAfterSave({ sent: null, current: { a: 'typed' }, saved: { a: 'x' } })).toEqual({ a: 'x' })
  })

  it('the details save and Save Draft merge the saved record with text typed after sending', () => {
    const watcher = page.slice(page.indexOf('watch(opportunity, (value, previous)'), page.indexOf('const detailsDirty = computed'))
    expect(watcher).toContain('formAfterSave({ sent: sentDetails, current: detailsForm(), saved: detailsFrom(value) })')
    const saveBody = page.slice(page.indexOf('async function save('), page.indexOf('async function askClose'))
    expect(saveBody.indexOf('sentDetails = detailsForm()')).toBeLessThan(saveBody.indexOf('await $fetch('))
    expect(saveBody).toContain('sentDetails = null')
    expect(proposal).toContain('formAfterSave({ sent: sentDraft, current: currentForm(), saved: formFrom(draft) })')
    const saveDraft = proposal.slice(proposal.indexOf('async function saveDraftProposal'), proposal.indexOf('async function openIssueConfirm'))
    expect(saveDraft).toContain('sent: currentForm()')
  })

  it('the details and lost fields only refresh when they are clean', () => {
    const watcher = page.slice(page.indexOf('watch(opportunity, (value, previous)'), page.indexOf('const detailsDirty = computed'))
    expect(watcher.match(/shouldSyncForm\(/g)?.length).toBe(2)
    expect(page).toMatch(/forceDetailsSync = true\s*await refresh\(\)/)
  })

  it('a details or stage save never resets unsaved Lost reason and notes', () => {
    const watcher = page.slice(page.indexOf('watch(opportunity, (value, previous)'), page.indexOf('const detailsDirty = computed'))
    const lossSync = watcher.slice(watcher.indexOf('lossDirtyBefore'))
    expect(lossSync).toContain('shouldSyncForm({ previousId: previous?.id, nextId: value.id, dirty: lossDirtyBefore })')
    expect(lossSync).not.toContain('force: forceDetailsSync')
  })

  it('section components remount per opportunity, so line and proposal drafts never post to another record', () => {
    expect(template).toContain(':key="`lines-${opportunity.id}`"')
    expect(template).toContain(':key="`proposal-${opportunity.id}`"')
  })

  it('the proposal draft keeps unsaved text when lines change, and Issue waits for Save', () => {
    expect(proposal).toMatch(/watch\(\(\) => props\.bundle, \(value, previous\)[\s\S]*shouldSyncForm\(/)
    expect(proposal).toContain(':disabled="!canIssueNow"')
    expect(proposal).toContain('Save the draft before issuing it.')
  })

  it('Issue and Confirm Issue are refused while the draft has unsaved text', () => {
    expect(proposalCanIssueNow({ canIssue: true, draftDirty: false, saving: false })).toBe(true)
    expect(proposalCanIssueNow({ canIssue: true, draftDirty: true, saving: false })).toBe(false)
    expect(proposalCanIssueNow({ canIssue: true, draftDirty: false, saving: true })).toBe(false)
    expect(proposalCanIssueNow({ canIssue: false, draftDirty: false, saving: false })).toBe(false)
    const issue = proposal.slice(proposal.indexOf('async function issueCurrentProposal'), proposal.indexOf('async function reviseProposal'))
    expect(issue).toContain('!canIssueNow.value')
    expect(proposal).toContain('v-if="confirmIssue && view.canIssue && !draftDirty"')
    expect(proposal).toMatch(/watch\(draftDirty, \(dirty\) => \{\s*if \(dirty\) \{\s*confirmIssue\.value = false/)
  })

  it('the draft form belongs to the Draft revision; viewing another revision keeps its text', () => {
    const draft = revision(2, 2, 'draft')
    const issued = revision(1, 1, 'superseded')
    expect(proposalDraftRevision(bundle([issued, draft], 2))?.id).toBe(2)
    expect(proposalDraftRevision(bundle([revision(1, 1, 'issued')], 1))).toBeNull()
    expect(proposalDraftRevision(null)).toBeNull()
    const select = proposal.slice(proposal.indexOf('function selectProposalRevision'), proposal.indexOf('watch(() => props.bundle'))
    expect(select).toContain('if (next.id === selectedRevisionId.value) {')
    expect(select).toContain('if (next.status === \'draft\' && syncedRevisionId.value !== next.id) {')
  })

  it('a failed proposal load shows an error with retry, not "No proposal yet"', () => {
    expect(page).toContain(':error="Boolean(proposalError)"')
    expect(proposal).toMatch(/<AppAlert\s+v-if="error"[\s\S]{0,80}Could not load the proposal\./)
    expect(proposal).toMatch(/v-else-if="!bundle"[\s\S]{0,80}No proposal yet\./)
  })
})

describe('opportunity workspace: proposal states (fixtures)', () => {
  const today = '2026-12-18'

  it('no proposal: offers Create Draft only', () => {
    const view = proposalWorkspaceView(null, null, today)
    expect(view).toMatchObject({ state: 'none', editable: false, canIssue: false, canRevise: false, previewHref: null })
    expect(proposal).toContain('Create Draft Proposal')
    expect(proposal).toContain('`/api/opportunities/${props.opportunityId}/proposal`, { method: \'POST\' }')
  })

  it('draft: editable, can issue, no PDF or signed upload, no revise', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'draft')], 1), null, today)
    expect(view).toMatchObject({
      state: 'draft',
      label: 'P-2026-0041 r1',
      status: 'Draft',
      editable: true,
      immutable: false,
      canIssue: true,
      canRecordIssued: false,
      canRevise: false,
      canUploadSigned: false,
      pdfHref: null,
      previewHref: '/proposals/41/r/1',
    })
    expect(proposalStateTone(view.state)).toBe('warning')
  })

  it('issued current revision: immutable, PDF, record Sent / Accepted / Declined, revise', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'issued')], 1), 1, today)
    expect(view).toMatchObject({
      state: 'issued',
      editable: false,
      immutable: true,
      canIssue: false,
      canRecordIssued: true,
      canRevise: true,
      canUploadSigned: true,
      pdfHref: '/api/proposals/41/revisions/1/pdf',
      hasSigned: false,
      signedViewHref: null,
    })
  })

  it('sent: shows Issued · Sent and keeps the issued actions', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'issued', { sentAt: '2026-12-10T17:00:00Z' })], 1), 1, today)
    expect(view).toMatchObject({ state: 'sent', status: 'Issued · Sent', canRecordIssued: true })
  })

  it('new revision drafting: the superseded / older revision stays immutable with no record actions', () => {
    const revisions = [revision(1, 1, 'issued'), revision(2, 2, 'draft')]
    const older = proposalWorkspaceView(bundle(revisions, 2), 1, today)
    expect(older).toMatchObject({ isCurrent: false, immutable: true, canRecordIssued: false, canRevise: false, canUploadSigned: true })
    const current = proposalWorkspaceView(bundle(revisions, 2), 2, today)
    expect(current).toMatchObject({ label: 'P-2026-0041 r2', editable: true, canIssue: true })
    const superseded = proposalWorkspaceView(bundle([revision(1, 1, 'superseded'), revision(2, 2, 'issued')], 2), 1, today)
    expect(superseded).toMatchObject({ state: 'superseded', immutable: true, canRecordIssued: false, canRevise: true })
    expect(proposalStateTone(superseded.state)).toBe('muted')
  })

  it('accepted and declined: immutable, revise allowed, no record actions', () => {
    for (const status of ['accepted', 'declined'] as const) {
      const view = proposalWorkspaceView(bundle([revision(1, 1, status)], 1), 1, today)
      expect(view).toMatchObject({ state: status, immutable: true, canRecordIssued: false, canRevise: true })
    }
  })

  it('signed document: view and download links for that revision', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'accepted', {
      signedPdfPath: 'signed/41-1.pdf',
      signedPdfOriginalName: 'Signed agreement - a very long synthetic file name for overflow checks.pdf',
    })], 1), 1, today)
    expect(view).toMatchObject({
      hasSigned: true,
      signedName: 'Signed agreement - a very long synthetic file name for overflow checks.pdf',
      signedViewHref: '/api/proposals/41/revisions/1/signed?view=1',
      signedDownloadHref: '/api/proposals/41/revisions/1/signed',
    })
    expect(proposal).toContain('`/api/proposals/${bundle.proposal.id}/revisions/${revision.id}/signed`')
  })

  it('labels a past valid-through date without changing status', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'issued', { validThrough: '2026-12-01' })], 1), 1, today)
    expect(view.pastValidThrough).toBe(true)
    expect(view.status).toBe('Issued')
  })

  it('unknown selection falls back to the current revision', () => {
    const view = proposalWorkspaceView(bundle([revision(1, 1, 'superseded'), revision(2, 2, 'issued')], 2), 999, today)
    expect(view.revision?.id).toBe(2)
  })

  it('every proposal action keeps its endpoint', () => {
    for (const endpoint of ['/issue`', '/revise`', '/mark-sent`', '/accept`', '/decline`']) {
      expect(proposal).toContain(endpoint)
    }
    expect(proposal).toContain('`/api/proposals/${bundle.proposal.id}`, {\n      method: \'PATCH\'')
  })
})

describe('opportunity workspace: proposal refreshes and completion forms keep unsaved input', () => {
  const fnBody = (name: string) => {
    const start = proposal.indexOf(`async function ${name}`)
    const end = proposal.indexOf('\nasync function ', start + 1)
    return proposal.slice(start, end === -1 ? undefined : end)
  }

  it('only draft-writing actions may overwrite the draft form after a refresh', () => {
    const runner = fnBody('runProposal')
    expect(runner).toContain('forceSync = syncDraft')
    expect(runner).not.toContain('forceSync = true')
    for (const name of ['createDraftProposal', 'saveDraftProposal', 'issueCurrentProposal', 'reviseProposal']) {
      expect(fnBody(name)).toContain('syncDraft: true')
    }
  })

  it('a signed upload to an older revision, Sent, Accept and Decline keep unsaved draft text', () => {
    for (const name of ['uploadSignedPdf', 'markProposalSent', 'acceptCurrentProposal', 'declineCurrentProposal']) {
      expect(fnBody(name)).toContain('await runProposal(')
      expect(fnBody(name)).not.toContain('syncDraft')
      expect(fnBody(name)).not.toContain('selectCurrent')
    }
    // Synthetic case: draft r2 (id 12) has unsaved edits; a signed PDF lands on issued r1.
    // The refresh keeps draft id 12, so without force the dirty form is kept.
    expect(shouldSyncForm({ previousId: 12, nextId: 12, dirty: true, force: false })).toBe(false)
  })

  it('one activity has one completion form across the next-action card and the list', () => {
    expect(completionToggle({ completingId: null, completingFrom: 'list' }, 5, 'next')).toBe('open')
    expect(completionToggle({ completingId: 4, completingFrom: 'next' }, 5, 'list')).toBe('open')
    expect(completionToggle({ completingId: 5, completingFrom: 'next' }, 5, 'next')).toBe('close')
    expect(completionToggle({ completingId: 5, completingFrom: 'next' }, 5, 'list')).toBe('focus')
    expect(completionToggle({ completingId: 5, completingFrom: 'list' }, 5, 'next')).toBe('focus')
  })

  it('the other entry point focuses the open form instead of remounting it', () => {
    const toggle = page.slice(page.indexOf('function toggleComplete'), page.indexOf('function startNextAction'))
    const focusBranch = toggle.slice(toggle.indexOf('step === \'focus\''), toggle.indexOf('completingFrom.value = from'))
    expect(focusBranch).toContain('return')
    expect(focusBranch).not.toContain('completingId.value')
    expect(template).toContain(':id="`complete-activity-${nextAction.activity.id}`"')
    expect(template).toContain(':id="`complete-activity-${activity.id}`"')
    expect(template).toContain('Go to open form')
  })
})
