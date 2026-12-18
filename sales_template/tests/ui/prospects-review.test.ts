import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import {
  PROSPECT_APPROVE_CONFIRM_SELECTOR,
  PROSPECT_IMPORT_FILE_TOO_LARGE,
  focusProspectApproveConfirm,
  prospectDeskApprove,
  prospectDetailApprove,
  prospectImportFileIsTooLarge,
  prospectImportListDisabled,
} from '../../app/utils/prospects-review'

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

  it('shows first-email review context and requires a second confirm click', () => {
    expect(desk).toContain('First email:')
    expect(desk).toContain('Approval covers all three touches')
    expect(desk).toContain('beginApprove(item.id)')
    expect(desk).toContain('Yes, approve all three touches')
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

  it('desk Approve: the page\'s first click shows the confirm, focuses it after render, and Cancel hides it', async () => {
    // The page binds exactly these handlers to its own refs and buttons.
    expect(desk).toContain('} = prospectDeskApprove({ confirmingId, confirmingBulk }, { afterRender: nextTick, focusConfirm: () => focusProspectApproveConfirm() })')
    expect(desk).toContain('@click="beginApprove(item.id)"')
    expect(desk).toContain('@click="beginBulkApprove"')
    expect(desk).toContain('@click="cancelApprove"')
    expect(desk).toContain('@click="approve([item.id])"')
    expect(desk.match(/data-testid="prospect-approve-confirm"/g)?.length).toBe(2)

    const confirmingId = ref<number | null>(null)
    const confirmingBulk = ref(false)
    const events: string[] = []
    const flow = prospectDeskApprove({ confirmingId, confirmingBulk }, {
      afterRender: async () => {
        await nextTick()
        events.push(`render:${confirmingId.value}:${confirmingBulk.value}`)
      },
      focusConfirm: () => events.push('focus'),
    })

    await flow.begin(12)
    expect(confirmingId.value).toBe(12)
    expect(confirmingBulk.value).toBe(false)
    expect(events).toEqual(['render:12:false', 'focus'])

    flow.cancel()
    expect(confirmingId.value).toBeNull()
    expect(confirmingBulk.value).toBe(false)

    await flow.begin(12)
    await flow.beginBulk()
    expect(confirmingId.value).toBeNull()
    expect(confirmingBulk.value).toBe(true)
    expect(events.slice(-2)).toEqual(['render:null:true', 'focus'])
    flow.cancel()
    expect(confirmingBulk.value).toBe(false)
  })

  it('detail Approve: the page\'s first click shows the confirm and focuses it; Cancel hides it', async () => {
    expect(detail).toContain('prospectDetailApprove(confirmingApprove, {')
    expect(detail).toContain('focusConfirm: () => focusProspectApproveConfirm(),')
    expect(detail).toContain('@click="beginApprove"')
    expect(detail).toContain('@click="cancelApprove"')
    expect(detail).toContain('data-testid="prospect-approve-confirm"')

    const confirming = ref(false)
    const events: string[] = []
    const flow = prospectDetailApprove(confirming, {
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
