import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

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
    expect(imported).toContain('That file is over 500 KB')
    expect(imported).toContain('Nothing is sent until you approve it')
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
