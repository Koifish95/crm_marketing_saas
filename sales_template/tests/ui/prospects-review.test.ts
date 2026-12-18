import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PROSPECT_IMPORT_FILE_TOO_LARGE,
  cancelProspectApprove,
  cancelProspectDetailApprove,
  confirmProspectApprove,
  confirmProspectDetailApprove,
  moveFocusToProspectConfirm,
  prospectImportFileIsTooLarge,
  prospectImportListDisabled,
  requestProspectApprove,
  requestProspectBulkApprove,
  requestProspectDetailApprove,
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

  it('runs the import and two-step Approve rules', async () => {
    expect(prospectImportFileIsTooLarge(500_000)).toBe(false)
    expect(prospectImportFileIsTooLarge(500_001)).toBe(true)
    expect(PROSPECT_IMPORT_FILE_TOO_LARGE).toBe('That file is over 500 KB. Split it into smaller lists.')
    expect(prospectImportListDisabled('')).toBe(true)
    expect(prospectImportListDisabled('website,city\nhttps://oak.example,Lehi')).toBe(true)
    expect(prospectImportListDisabled('name,city\n,Lehi')).toBe(true)
    expect(prospectImportListDisabled('name,city\nOak Lawn,Lehi')).toBe(false)

    const sent: number[][] = []
    const first = requestProspectApprove(12)
    expect(first.send).toBe(false)
    expect(first.ids).toBeNull()
    expect(first.confirmingId).toBe(12)
    expect(first.focusConfirm).toBe(true)
    let focused = ''
    await moveFocusToProspectConfirm(async () => {
      focused = 'rendered'
    }, () => {
      focused += ':confirm'
    })
    expect(focused).toBe('rendered:confirm')

    const cancelled = cancelProspectApprove()
    expect(cancelled.send).toBe(false)
    expect(cancelled.ids).toBeNull()
    expect(cancelled.confirmingId).toBeNull()
    expect(cancelled.confirmingBulk).toBe(false)
    expect(sent).toEqual([])

    const bulk = requestProspectBulkApprove()
    expect(bulk.send).toBe(false)
    expect(bulk.confirmingBulk).toBe(true)
    expect(bulk.focusConfirm).toBe(true)
    expect(confirmProspectApprove([12]).send).toBe(true)
    sent.push(confirmProspectApprove([12]).ids!)
    expect(sent).toEqual([[12]])

    const detailFirst = requestProspectDetailApprove()
    expect(detailFirst).toEqual({ confirming: true, send: false, focusConfirm: true })
    expect(cancelProspectDetailApprove()).toEqual({ confirming: false, send: false, focusConfirm: false })
    expect(confirmProspectDetailApprove().send).toBe(true)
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
