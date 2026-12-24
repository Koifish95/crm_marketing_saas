import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import {
  PROSPECT_APPROVE_CONFIRM_SELECTOR,
  PROSPECT_IMPORT_FILE_TOO_LARGE,
  focusProspectApproveConfirm,
  prospectApproveConfirm,
  prospectImportFileIsTooLarge,
  prospectImportListDisabled,
  selectedProspectIds,
  touchPlanLabel,
} from '../../app/utils/prospects-review'
import { sendingReadyMessage } from '../../shared/utils/prospect-desk'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const desk = read('app/pages/prospects/index.vue')
const detail = read('app/pages/prospects/[id].vue')
const imported = read('app/pages/prospects/import.vue')

describe('prospect desk UI: discovery, review, and outreach stay distinct', () => {
  it('keeps the desk, detail, and import routes on the same guards', () => {
    for (const src of [desk, detail, imported]) {
      expect(src).toContain('layout: \'internal\'')
      expect(src).toContain('middleware: [\'auth\', \'sales\', \'prospect-desk\']')
    }
    expect(desk).toContain('path: \'/prospects\'')
    expect(desk).toContain('to="/prospects/import"')
    expect(desk).toContain('to="/settings/prospects"')
    expect(imported).toContain('to="/prospects?view=awaiting_approval"')
    expect(detail).toContain('to="/prospects"')
  })

  it('separates outreach status, the review queue, and discovery on the desk', () => {
    expect(desk).toContain('id="prospect-outreach-status"')
    expect(desk).toContain('id="prospect-review-queue"')
    expect(desk).toContain('id="prospect-discovery"')
    expect(desk.indexOf('id="prospect-outreach-status"')).toBeLessThan(desk.indexOf('id="prospect-review-queue"'))
    expect(desk.indexOf('id="prospect-review-queue"')).toBeLessThan(desk.indexOf('id="prospect-discovery"'))
    expect(desk).toContain('selectView(\'needs_you\')')
    expect(desk).toContain('selectView(\'awaiting_approval\')')
    expect(desk).toContain('selectView(\'ready\')')
    expect(desk).toContain('selectView(\'sending\')')
    expect(desk).toContain('selectView(\'all\')')
    expect(desk).toContain('navigateTo({ path: \'/prospects\', query: next === \'needs_you\' ? {} : { view: next } })')
  })

  it('keeps the same desk query keys and actions', () => {
    expect(desk).toContain('query: computed(() => ({ view: view.value, state: filterState.value, reason: filterReason.value }))')
    expect(desk).toContain('\'/api/prospects/discover\'')
    expect(desk).toContain('\'/api/prospects/recheck\'')
    expect(desk).toContain('\'/api/prospects/approve\'')
    expect(desk).toContain('`/api/prospects/${id}/${action}`')
    expect(desk).toContain('\'/api/prospects/resume\'')
    expect(desk).toContain('act(item.id, \'skip\')')
    expect(desk).toContain('act(item.id, \'do-not-contact\')')
    expect(desk).toContain('Look for emails again')
    expect(desk).toContain('Resume sending')
  })

  it('shows all three touches for review and requires a second confirm click', () => {
    expect(desk).toContain('v-for="touch in item.review.touches"')
    expect(desk).toContain('{{ touch.body }}')
    expect(desk).toContain('item.review.to')
    expect(desk).toContain('item.emailSourceUrl')
    expect(desk).toContain('data.config.fromName')
    expect(desk).toContain('data.config.mailboxUsername')
    expect(desk).toContain('Approve selected ({{ selectedIds.length }})')
    expect(desk).toContain('Yes, approve {{ selectedIds.length }}')
    expect(desk).toContain('data-testid="prospect-approve-confirm"')
    expect(detail).toContain('First email:')
    expect(detail).toContain('Approval covers all three touches')
    expect(detail).toContain('beginApprove')
    expect(detail).toContain('Yes, approve all three touches')
    expect(detail).toContain('`/api/prospects/${id.value}/approve`')
    expect(detail).toContain('`/api/prospects/${prospect.id}/promote`')
    expect(detail).toContain('`/api/prospects/${prospect.id}/skip`')
    expect(detail).toContain('`/api/prospects/${prospect.id}/pause`')
    expect(detail).toContain('`/api/prospects/${prospect.id}/do-not-contact`')
    expect(detail).toContain('`/api/prospects/${prospect.id}/review`')
  })

  it('keeps import as a review intake, including parse warnings before submit', () => {
    expect(imported).toContain('\'/api/prospects/import\'')
    expect(imported).toContain('parseProspectImport')
    expect(imported).toContain('Import is discovery, not outreach')
    expect(imported).toContain('PROSPECT_IMPORT_FILE_TOO_LARGE')
    expect(imported).toContain('Nothing is sent until you approve it')
    const template = imported.slice(imported.indexOf('<template>'))
    expect(template).toContain('v-if="fileTooLarge"')
    expect(template).toContain('<AppAlert')
    expect(template).not.toContain('fileNote.startsWith')
    expect(template.indexOf('v-if="fileTooLarge"')).toBe(template.lastIndexOf('v-if="fileTooLarge"'))
  })

  it('runs the import rules', () => {
    expect(prospectImportFileIsTooLarge(500_000)).toBe(false)
    expect(prospectImportFileIsTooLarge(500_001)).toBe(true)
    expect(PROSPECT_IMPORT_FILE_TOO_LARGE).toBe('That file is over 500 KB. Split it into smaller lists.')
    expect(prospectImportListDisabled('')).toBe(true)
    expect(prospectImportListDisabled('website,city\nhttps://oak.example,Lehi')).toBe(true)
    expect(prospectImportListDisabled('name,city\n,Lehi')).toBe(true)
    expect(prospectImportListDisabled('name,city\nOak Lawn,Lehi')).toBe(false)
  })

  it('a too-large file clears the list loaded earlier, so Import list stays disabled', () => {
    const loadFile = imported.slice(imported.indexOf('async function loadFile'), imported.indexOf('const sending = ref'))
    const tooLargeAt = loadFile.indexOf('prospectImportFileIsTooLarge(file.size)')
    const tooLarge = loadFile.slice(tooLargeAt, loadFile.indexOf('    return\n', tooLargeAt))
    expect(tooLarge).toContain('pasted.value = \'\'')
    expect(tooLarge.indexOf('pasted.value = \'\'')).toBeLessThan(tooLarge.indexOf('fileTooLarge.value = true'))
    expect(imported).toContain('const importDisabled = computed(() => prospectImportListDisabled(pasted.value))')
    // Synthetic list loaded first; after the too-large pick the box is empty.
    expect(prospectImportListDisabled('name,city\nOak Lawn,Lehi')).toBe(false)
    expect(prospectImportListDisabled('')).toBe(true)
  })

  it('selects every business that can be approved, and never a blocked one', () => {
    const items = [
      { id: 1, review: { blockedReason: null } },
      { id: 2, review: { blockedReason: 'No email address is saved.' } },
      { id: 3, review: { blockedReason: null } },
    ]
    expect(selectedProspectIds(items, new Set())).toEqual([1, 3])
    expect(selectedProspectIds(items, new Set([1]))).toEqual([3])
    expect(selectedProspectIds(items, new Set([1, 3]))).toEqual([])
    expect(selectedProspectIds([{ id: 4, review: null }], new Set())).toEqual([])
    // A blocked row shows its reason in place of the checkbox.
    const blocked = desk.indexOf('v-if="item.review.blockedReason"')
    expect(blocked).toBeGreaterThan(-1)
    expect(desk.slice(blocked, desk.indexOf('data-testid="prospect-select"'))).toContain('v-else')
  })

  it('names the planned day of each touch', () => {
    expect(touchPlanLabel({ step: 1, daysAfterFirst: 0 })).toBe('Touch 1 · next open send window')
    expect(touchPlanLabel({ step: 2, daysAfterFirst: 4 })).toBe('Touch 2 · day 4 (4 days after touch 1)')
    expect(touchPlanLabel({ step: 3, daysAfterFirst: 1 })).toBe('Touch 3 · day 1 (1 day after touch 1)')
  })

  it('desk Approve: confirms once for the selected ids, and asks again if they change', () => {
    expect(desk).toContain('} = prospectApproveConfirm(confirmingApprove, { afterRender: nextTick, focusConfirm: () => focusProspectApproveConfirm() })')
    expect(desk).toContain('watch(() => selectedIds.value.join(\',\'), cancelApprove)')
    expect(desk).toContain('@click="beginApprove"')
    expect(desk).toContain('@click="cancelApprove"')
    expect(desk).toContain('@click="approve(selectedIds)"')
    expect(desk.match(/data-testid="prospect-approve-confirm"/g)?.length).toBe(1)
  })

  it('shows the start-sending step on the desk and after a settings save', () => {
    const settings = read('app/pages/settings/prospects.vue')
    const start = read('app/components/ProspectStartSending.vue')
    expect(desk).toContain('v-else-if="data?.sending.held"')
    expect(settings).toContain('v-if="hold?.held"')
    expect(settings).toContain('await Promise.all([refresh(), refreshHold()])')
    expect(start).toContain('sendingReadyMessage(hold)')
    expect(start).toContain('\'/api/prospects/start\'')
    expect(start).toContain('Start sending')
    expect(sendingReadyMessage({ held: true, approved: 3, inSequence: 0 }))
      .toBe('Sending is ready: 3 approved businesses will start receiving email in the next send window.')
    expect(sendingReadyMessage({ held: true, approved: 1, inSequence: 2 }))
      .toBe('Sending is ready: 1 approved business will start receiving email in the next send window. 2 already in the sequence will get their next follow-up when it is due.')
  })

  it('shows the weekday restart as information after the other desk messages', () => {
    expect(desk).not.toContain('Outside the weekday send window.')
    expect(desk).toContain('data?.blockCode && data.blockCode !== \'outside_window\'')
    expect(desk).toContain('data?.sendWindowNotice')
    expect(desk).toContain('tone="info"')
    const paused = desk.indexOf('v-if="data?.senderPaused"')
    const mailbox = desk.indexOf('v-else-if="data && !data.mailboxReady"')
    const held = desk.indexOf('v-else-if="data?.sending.held"')
    const cap = desk.indexOf('v-else-if="data?.capReached"')
    const other = desk.indexOf('data?.blockCode && data.blockCode !== \'outside_window\'')
    const restart = desk.indexOf('v-else-if="data?.sendWindowNotice"')
    expect(paused).toBeGreaterThan(-1)
    expect(paused).toBeLessThan(mailbox)
    expect(mailbox).toBeLessThan(held)
    expect(held).toBeLessThan(cap)
    expect(cap).toBeLessThan(other)
    expect(other).toBeLessThan(restart)
  })

  it('detail Approve: the page\'s first click shows the confirm and focuses it; Cancel hides it', async () => {
    expect(detail).toContain('prospectApproveConfirm(confirmingApprove, {')
    expect(detail).toContain('focusConfirm: () => focusProspectApproveConfirm(),')
    expect(detail).toContain('@click="beginApprove"')
    expect(detail).toContain('@click="cancelApprove"')
    expect(detail).toContain('data-testid="prospect-approve-confirm"')

    const confirming = ref(false)
    const events: string[] = []
    const flow = prospectApproveConfirm(confirming, {
      afterRender: async () => {
        events.push(`render:${confirming.value}`)
      },
      focusConfirm: () => events.push('focus'),
    })
    await flow.begin()
    expect(confirming.value).toBe(true)
    expect(events).toEqual(['render:true', 'focus'])
    flow.cancel()
    expect(confirming.value).toBe(false)
  })

  it('focuses the rendered confirm control the pages mark', () => {
    const focused: string[] = []
    focusProspectApproveConfirm({
      querySelector: selector => selector === PROSPECT_APPROVE_CONFIRM_SELECTOR ? { focus: () => focused.push(selector) } : null,
    })
    expect(focused).toEqual(['[data-testid="prospect-approve-confirm"]'])
    // Not rendered yet: nothing to focus, no error.
    expect(() => focusProspectApproveConfirm({ querySelector: () => null })).not.toThrow()
  })

  it('wraps long values and stacks the desk stats on a narrow layout', () => {
    expect(desk).toContain('[overflow-wrap:anywhere]')
    expect(detail).toContain('[overflow-wrap:anywhere]')
    expect(imported).toContain('[overflow-wrap:anywhere]')
    expect(desk).toContain('stat-grid grid-cols-2 lg:!grid-cols-5')
    expect(desk).toContain('SalesLoading')
    expect(detail).toContain('SalesLoading')
    expect(desk).toContain('Could not load the prospect desk.')
    expect(detail).toContain('Could not load this prospect.')
  })
})
