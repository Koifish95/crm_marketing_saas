import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { computed, effectScope, nextTick, ref } from 'vue'
import {
  clipOpportunitySearch,
  groupOpportunitiesForDesk,
  OPPORTUNITY_SEARCH_MAX,
  opportunityDeskCounts,
  opportunityDeskFetchedRows,
  opportunityDeskFilterFromQuery,
  opportunityDeskSelectedFromQuery,
  opportunityDeskStageQuery,
  opportunityNextFlag,
  opportunityNextLabel,
  opportunityOneTimeLabel,
  opportunityRecurringLabel,
  validateOpportunityCreate,
  type OpportunityDeskRow,
} from '../../app/utils/opportunity-desk'
import {
  createOpportunityDeskSession,
  opportunityDeskApplySelectedQuery,
  opportunityDeskClose,
  opportunityDeskOnInspectorHidden,
  opportunityDeskOnInspectorShown,
  opportunityDeskOnOverlayChange,
  opportunityDeskRestoreOnMount,
  opportunityDeskSelectRow,
} from '../../app/utils/opportunity-desk-session'
import { resolveDeskReturnFocus, useOpportunityDeskInspector } from '../../app/utils/opportunity-desk-inspector'
import {
  handleInspectorKeydown,
  type InspectorFocusNode,
  type InspectorPanelNode,
} from '../../app/utils/opportunity-inspector-keys'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const page = read('app/pages/opportunities/index.vue')
const row = read('app/components/opportunities/DeskRow.vue')
const group = read('app/components/opportunities/StageGroup.vue')
const inspector = read('app/components/opportunities/Inspector.vue')
const form = read('app/components/opportunities/CreateForm.vue')

function opp(id: number, stage: string, extra: Partial<OpportunityDeskRow> = {}): OpportunityDeskRow {
  return { id, accountId: 1, name: `Opp ${id}`, amountCents: null, mrrCents: null, stage, ...extra }
}

const rows = [
  opp(1, 'working'),
  opp(2, 'proposal_quote'),
  opp(3, 'working'),
  opp(4, 'decision'),
  opp(5, 'won'),
  opp(6, 'lost'),
  opp(7, 'lost'),
]

type FakeNode = InspectorFocusNode & {
  name: string
  getClientRects: () => { length: number }
}

function fakeInspector(names: string[]) {
  const nodes: FakeNode[] = names.map((name) => {
    const node: FakeNode = {
      name,
      focus() {
        active = node
      },
      getClientRects: () => ({ length: 1 }),
    }
    return node
  })
  const heading: FakeNode = {
    name: 'heading',
    focus() {
      active = heading
    },
    getClientRects: () => ({ length: 0 }),
  }
  let active: FakeNode | null = heading
  const panel: InspectorPanelNode = {
    contains: node => node === heading || nodes.includes(node as FakeNode),
    querySelectorAll: () => nodes,
  }
  return {
    heading,
    nodes,
    panel,
    get active() {
      return active
    },
    set active(node: FakeNode | null) {
      active = node
    },
    key(key: string, shiftKey = false) {
      const event = {
        key,
        shiftKey,
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true
        },
      }
      let closed = false
      handleInspectorKeydown(event, {
        overlay: true,
        close: () => {
          closed = true
        },
        heading,
        panel,
        active,
      })
      return { event, closed, active }
    },
  }
}

describe('opportunities desk: stage filters', () => {
  it('reads ?stage= into a view, keeping old single-stage links working', () => {
    expect(opportunityDeskFilterFromQuery(undefined)).toEqual({ view: 'open', stage: null })
    expect(opportunityDeskFilterFromQuery('won')).toEqual({ view: 'won', stage: null })
    expect(opportunityDeskFilterFromQuery('lost')).toEqual({ view: 'lost', stage: null })
    expect(opportunityDeskFilterFromQuery('decision')).toEqual({ view: 'open', stage: 'decision' })
    expect(opportunityDeskFilterFromQuery('bogus')).toEqual({ view: 'open', stage: null })
    expect(opportunityDeskFilterFromQuery(['won'])).toEqual({ view: 'open', stage: null })
  })

  it('writes the view back to ?stage= only when it narrows the list', () => {
    expect(opportunityDeskStageQuery('open', null)).toBeUndefined()
    expect(opportunityDeskStageQuery('open', 'working')).toBe('working')
    expect(opportunityDeskStageQuery('won', 'working')).toBe('won')
    expect(opportunityDeskStageQuery('lost', null)).toBe('lost')
  })

  it('counts open, won and lost separately', () => {
    expect(opportunityDeskCounts(rows)).toEqual({ open: 4, won: 1, lost: 2 })
  })

  it('open view always shows Working, Proposal / Quote and Decision in pipeline order, even empty', () => {
    const groups = groupOpportunitiesForDesk([opp(9, 'decision')], 'open')
    expect(groups.map(g => g.label)).toEqual(['Working', 'Proposal / Quote', 'Decision'])
    expect(groups.map(g => g.rows.length)).toEqual([0, 0, 1])
  })

  it('groups rows by active stage and keeps server order within a group', () => {
    const groups = groupOpportunitiesForDesk(rows, 'open')
    expect(groups[0]!.rows.map(r => r.id)).toEqual([1, 3])
    expect(groups[1]!.rows.map(r => r.id)).toEqual([2])
    expect(groups[2]!.rows.map(r => r.id)).toEqual([4])
  })

  it('Won and Lost views show only that terminal stage', () => {
    expect(groupOpportunitiesForDesk(rows, 'won').flatMap(g => g.rows.map(r => r.id))).toEqual([5])
    expect(groupOpportunitiesForDesk(rows, 'lost').flatMap(g => g.rows.map(r => r.id))).toEqual([6, 7])
  })

  it('a single active stage from the URL narrows the open view to that group', () => {
    const groups = groupOpportunitiesForDesk(rows, 'open', 'working')
    expect(groups).toHaveLength(1)
    expect(groups[0]!.rows.map(r => r.id)).toEqual([1, 3])
  })

  it('navigating ?stage=won then clearing it restores the open pipeline groups', () => {
    const won = opportunityDeskFilterFromQuery('won')
    expect(groupOpportunitiesForDesk(rows, won.view, won.stage).flatMap(g => g.rows.map(r => r.id))).toEqual([5])
    const open = opportunityDeskFilterFromQuery(undefined)
    expect(groupOpportunitiesForDesk(rows, open.view, open.stage).map(g => g.stage)).toEqual(['working', 'proposal_quote', 'decision'])
  })

  it('Won/Lost filters are a labelled group of aria-pressed buttons with counts', () => {
    expect(page).toContain('role="group"')
    expect(page).toContain('aria-label="Show opportunities"')
    expect(page).toContain(':aria-pressed="view === option.value"')
    expect(page).toContain('counts[option.value]')
    expect(page).toContain('{ value: \'won\', label: \'Won\' }')
    expect(page).toContain('{ value: \'lost\', label: \'Lost\' }')
  })

  it('stage groups collapse with an aria-expanded button and show counts', () => {
    expect(group).toContain(':aria-expanded="!collapsed"')
    expect(group).toContain(':aria-controls="bodyId"')
    expect(group).toContain('{{ count }}')
    expect(page).toContain('v-model:collapsed="collapsed[group.stage]"')
  })
})

describe('opportunities desk: header layout', () => {
  it('keeps the title and description above the search tools so they are never a side column', () => {
    expect(page).toContain('class="opp-desk-copy min-w-0"')
    expect(page).toContain('class="opp-desk-lead mt-1 max-w-2xl text-sm text-muted"')
    expect(page).toMatch(/\.opp-desk-head \{\s*display: flex;\s*flex-direction: column;/)
    expect(page).not.toContain('grid-template-columns: minmax(0, 1fr) auto;')
    expect(page).toMatch(/\.opp-desk-search \{\s*position: relative;\s*min-width: 0;\s*flex: 1 1 14rem;/)
  })
})

describe('opportunities desk: search', () => {
  it('clips header search to the API maximum and treats blank input as no query', () => {
    expect(OPPORTUNITY_SEARCH_MAX).toBe(200)
    expect(clipOpportunitySearch('  Fleet  ')).toBe('Fleet')
    expect(clipOpportunitySearch(`  ${'a'.repeat(220)}  `)).toHaveLength(200)
    expect(clipOpportunitySearch('   ')).toBe('')
  })

  it('header search is a labelled search landmark, debounced into the existing API query', () => {
    expect(page).toContain('role="search"')
    expect(page).toMatch(/<label\s+for="opp-search"\s+class="sr-only"\s*>Search opportunities<\/label>/)
    expect(page).toMatch(/setTimeout\(\(\) => \{\s*searchQuery\.value = clipOpportunitySearch\(value\)/)
    expect(page).toContain('search: searchQuery.value || undefined')
    expect(page).toContain('useFetch<OpportunityDeskRow[]>(\'/api/opportunities\', { query })')
    expect(page).toContain(':maxlength="OPPORTUNITY_SEARCH_MAX"')
  })

  it('keeps the company filter from /companies/[id] (?accountId=) and lets it be cleared', () => {
    expect(page).toContain('accountId: accountId.value || undefined')
    expect(page).toContain('route.query.accountId')
    expect(page).toContain('@click="clearCompany"')
  })

  it('distinguishes no results from an empty pipeline, and shows load errors', () => {
    expect(page).toContain('\'No matching opportunities\'')
    expect(page).toContain('\'No opportunities yet\'')
    expect(page).toContain('Could not load opportunities.')
    expect(page).toContain('<SalesLoading')
  })

  it('keeps the last successful rows when a later fetch fails', () => {
    const lastGood = [opp(1, 'working'), opp(2, 'proposal_quote')]
    expect(opportunityDeskFetchedRows(undefined, lastGood).map(r => r.id)).toEqual([1, 2])
    expect(opportunityDeskFetchedRows(null, lastGood).map(r => r.id)).toEqual([1, 2])
    expect(opportunityDeskFetchedRows([opp(9, 'decision')], lastGood).map(r => r.id)).toEqual([9])
    expect(page).toContain('opportunityDeskFetchedRows(opportunities.value, lastGoodRows.value)')
    expect(page).toMatch(/<AppAlert v-if="error">[\s\S]*<SalesLoading\s+v-if="loading"/)
    expect(page).not.toMatch(/<AppAlert v-if="error">[\s\S]*v-else-if="loading"/)
    expect(page).toContain('v-else-if="rows.length"')
  })

  it('applies later ?stage= and ?selected= changes without remounting the page', () => {
    expect(page).toContain('watch(() => [route.query.stage, route.query.selected]')
    expect(page).toContain('desk.applyQuery(opportunityDeskSelectedFromQuery(route.query.selected))')
    expect(opportunityDeskSelectedFromQuery('12')).toBe(12)
    expect(opportunityDeskSelectedFromQuery('0')).toBeNull()
    expect(opportunityDeskSelectedFromQuery(['12'])).toBeNull()
  })
})

describe('opportunities desk: rows', () => {
  it('shows one-time and recurring separately and never invents $0 for missing amounts', () => {
    expect(opportunityOneTimeLabel(null)).toBe('No one-time amount')
    expect(opportunityRecurringLabel(undefined)).toBe('No recurring amount')
    expect(opportunityOneTimeLabel(150000)).toBe('$1,500.00 one-time')
    expect(opportunityRecurringLabel(0)).toBe('$0.00/mo recurring')
  })

  it('labels the next action and flags overdue / due today', () => {
    expect(opportunityNextLabel(null)).toBe('No next action')
    const next = { id: 1, description: 'Send quote', type: 'email', dueAt: null, bucket: 'overdue' }
    expect(opportunityNextLabel(next)).toBe('Email · Send quote · No due date')
    expect(opportunityNextFlag(next)).toBe('Overdue')
    expect(opportunityNextFlag({ ...next, bucket: 'due_today' })).toBe('Due today')
    expect(opportunityNextFlag({ ...next, bucket: 'upcoming' })).toBeNull()
  })

  it('selected row is highlighted and marked aria-current, and keeps a direct link to the record', () => {
    expect(row).toContain(':class="{ \'is-selected\': selected }"')
    expect(row).toContain(':aria-current="selected ? \'true\' : undefined"')
    expect(row).toContain(':to="`/opportunities/${opportunity.id}`"')
    expect(page).toContain('.opp-row.is-selected {')
  })
})

describe('opportunities desk: inspector session', () => {
  it('opening ?selected= on first paint saves the current scroll and asks for heading focus', () => {
    const session = createOpportunityDeskSession(opportunityDeskSelectedFromQuery('4'))
    const action = opportunityDeskRestoreOnMount(session, 420)
    expect(action).toMatchObject({
      changed: true,
      selectedId: 4,
      focus: 'heading',
      restoreScroll: false,
    })
    expect(session.savedScrollY).toBe(420)
    expect(session.scrollSaved).toBe(true)
    const closed = opportunityDeskClose(session, true)
    expect(closed).toMatchObject({
      selectedId: null,
      focus: 'row',
      restoreScroll: true,
      scrollY: 420,
      focusRowId: 4,
    })
  })

  it('query-driven opening saves scroll, unlike the previous watcher that skipped select()', () => {
    const session = createOpportunityDeskSession(null)
    const opened = opportunityDeskApplySelectedQuery(session, 3, 420, true)
    expect(opened).toMatchObject({ changed: true, selectedId: 3, focus: 'heading' })
    expect(session.savedScrollY).toBe(420)
    const closed = opportunityDeskClose(session, true)
    expect(closed.restoreScroll).toBe(true)
    expect(closed.scrollY).toBe(420)
    expect(closed.focusRowId).toBe(3)
  })

  it('row select saves scroll once, focuses the inspector, and close restores position on a narrow layout', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskSelectRow(session, 1, 180)
    opportunityDeskSelectRow(session, 2, 999)
    expect(session.savedScrollY).toBe(180)
    const closed = opportunityDeskClose(session, true)
    expect(closed.scrollY).toBe(180)
    expect(closed.focusRowId).toBe(2)
    expect(session.scrollSaved).toBe(false)
  })

  it('selecting another row after the first was hidden saves the position at the second', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskSelectRow(session, 1, 180)
    opportunityDeskOnInspectorHidden(session)
    opportunityDeskSelectRow(session, 2, 420)
    expect(opportunityDeskClose(session, true)).toMatchObject({ restoreScroll: true, scrollY: 420, focusRowId: 2 })
  })

  it('closing while the selection is hidden restores no scroll', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskSelectRow(session, 1, 180)
    opportunityDeskOnInspectorHidden(session)
    expect(opportunityDeskClose(session, true).restoreScroll).toBe(false)
  })

  it('showing the kept selection again saves scroll on every layout and asks for focus only on the overlay', () => {
    for (const overlay of [true, false]) {
      const session = createOpportunityDeskSession(null)
      opportunityDeskSelectRow(session, 1, 180)
      opportunityDeskOnInspectorHidden(session)
      expect(opportunityDeskOnInspectorShown(session, overlay, 60, false).focus).toBe(overlay ? 'heading' : null)
      expect(opportunityDeskOnInspectorShown(session, overlay, 999, true).focus).toBeNull()
      expect(opportunityDeskClose(session, true)).toMatchObject({ restoreScroll: true, scrollY: 60 })
    }
  })

  it('a query for a row the filters hide saves nothing until it is shown', () => {
    const session = createOpportunityDeskSession(null)
    expect(opportunityDeskApplySelectedQuery(session, 5, 300, true, false)).toMatchObject({ selectedId: 5, focus: null })
    expect(session.scrollSaved).toBe(false)
    opportunityDeskOnInspectorShown(session, true, 500, false)
    expect(session.savedScrollY).toBe(500)
  })

  it('does not restore a stale zero scroll when close never saved a position', () => {
    const session = createOpportunityDeskSession(4)
    const closed = opportunityDeskClose(session, true)
    expect(closed.restoreScroll).toBe(false)
    expect(closed.focusRowId).toBe(4)
  })

  it('clearing ?selected= closes the inspector and restores overlay scroll', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskApplySelectedQuery(session, 2, 260, true)
    const closed = opportunityDeskApplySelectedQuery(session, null, 260, true)
    expect(closed).toMatchObject({ selectedId: null, restoreScroll: true, scrollY: 260, focus: 'row', focusRowId: 2 })
  })

  it('desktop close returns focus to the row without forcing a scroll restore', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskSelectRow(session, 1, 90)
    const closed = opportunityDeskClose(session, false)
    expect(closed.restoreScroll).toBe(false)
    expect(closed.focus).toBe('row')
    expect(closed.focusRowId).toBe(1)
  })

  it('resizing into the overlay moves focus into the dialog when a list control is focused', () => {
    const session = createOpportunityDeskSession(null)
    opportunityDeskSelectRow(session, 1, 75)
    const moved = opportunityDeskOnOverlayChange(session, true, 75, false)
    expect(moved).toMatchObject({ changed: true, selectedId: 1, focus: 'heading' })
    const kept = opportunityDeskOnOverlayChange(session, true, 75, true)
    expect(kept.focus).toBeNull()
  })

  it('the page restores, query-opens, closes and handles overlay resize through the session helpers', () => {
    expect(page).toContain('useOpportunityDeskInspector({')
    expect(page).toContain('await desk.mount()')
    expect(page).toContain('void desk.overlayChanged(becameOverlay)')
    expect(page).toContain('await desk.select(id)')
    expect(page).toContain('await desk.close()')
    expect(page).toContain('resolveDeskReturnFocus(rowButton, groupToggle, document.getElementById(\'opp-desk-title\'))')
    expect(opportunityDeskSelectedFromQuery(undefined)).toBeNull()
  })
})

describe('opportunities desk: inspector keyboard', () => {
  it('Escape closes the inspector and Tab wraps inside the overlay dialog', () => {
    const ui = fakeInspector(['close', 'email', 'record'])
    ui.active = ui.heading
    const escape = ui.key('Escape')
    expect(escape.closed).toBe(true)
    expect(escape.event.defaultPrevented).toBe(true)

    ui.active = ui.nodes[2]!
    const tab = ui.key('Tab')
    expect(tab.event.defaultPrevented).toBe(true)
    expect(ui.active?.name).toBe('close')

    ui.active = ui.nodes[0]!
    const back = ui.key('Tab', true)
    expect(back.event.defaultPrevented).toBe(true)
    expect(ui.active?.name).toBe('record')
  })

  it('overlay Tab with no visible controls keeps focus on the heading', () => {
    const ui = fakeInspector([])
    ui.active = ui.heading
    const tab = ui.key('Tab')
    expect(tab.event.defaultPrevented).toBe(true)
    expect(ui.active?.name).toBe('heading')
  })

  it('desktop inspector does not trap Tab', () => {
    const ui = fakeInspector(['close', 'record'])
    ui.active = ui.nodes[1]!
    const event = {
      key: 'Tab',
      shiftKey: false,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true
      },
    }
    handleInspectorKeydown(event, {
      overlay: false,
      close: () => {},
      heading: ui.heading,
      panel: ui.panel,
      active: ui.active,
    })
    expect(event.defaultPrevented).toBe(false)
    expect(ui.active?.name).toBe('record')
  })

  it('is ~500px beside the list at desktop width and full width below 1280px', () => {
    expect(page).toContain('window.matchMedia(\'(min-width: 1280px)\')')
    expect(page).toContain('grid-template-columns: minmax(0, 1fr) clamp(380px, 34vw, 500px);')
    expect(page).toMatch(/\.opp-inspector \{\s*position: fixed;\s*inset: var\(--sales-banner-h, 0px\) 0 0 0;/)
    expect(page).toContain(':inert="overlayOpen ? true : undefined"')
    expect(page).toContain('.opp-inspector.is-overlay')
    expect(page).toContain('left: var(--sales-rail-w, 14rem);')
  })

  it('overlay inspector is a modal dialog that traps Tab and inerts the Sales shell', () => {
    expect(inspector).toContain(':role="overlay ? \'dialog\' : undefined"')
    expect(inspector).toContain(':aria-modal="overlay ? \'true\' : undefined"')
    expect(inspector).toContain('handleInspectorKeydown')
    expect(page).toContain('.sales-mobile-header')
    expect(page).toContain('.sales-rail')
    expect(page).toContain('setShellChromeInert')
  })

  it('loads only the selected opportunity (no per-row requests from the list)', () => {
    expect(row).not.toMatch(/useFetch|\$fetch|useLazyFetch/)
    expect(page.match(/useFetch/g)).toHaveLength(2)
    expect(inspector).toContain('`/api/opportunities/${id.value}/lines`')
    expect(inspector).toContain('opportunityId: String(id.value)')
    expect(inspector).toContain('accountId: String(props.opportunity.accountId)')
  })

  it('shows contact actions, services, next task, recent activity and the full record link', () => {
    expect(inspector).toContain(':href="`mailto:${contact.email}`"')
    expect(inspector).toContain(':href="`tel:${contact.phone}`"')
    for (const heading of ['Services', 'Next task', 'Recent activity']) {
      expect(inspector).toContain(heading)
    }
    expect(inspector).toContain('Open full record')
    expect(inspector).toContain('Could not load contacts, services or activity.')
  })
})

describe('opportunities desk: create', () => {
  it('opens on demand from the header button in a drawer', () => {
    expect(page).toMatch(/<AppButton @click="createOpen = true">\s*New opportunity\s*<\/AppButton>/)
    expect(page).toMatch(/<SalesDrawer\s+v-model:open="createOpen"\s+title="New opportunity"/)
    expect(page).toContain('await navigateTo(`/opportunities/${id}`)')
  })

  it('requires a company and a name', () => {
    const result = validateOpportunityCreate({ accountId: '', name: '   ', amount: '' })
    expect(result.body).toBeNull()
    expect(result.errors).toEqual({ accountId: 'Choose a company.', name: 'Enter a name.' })
  })

  it('rejects names over 200 characters and bad amounts', () => {
    const result = validateOpportunityCreate({ accountId: '3', name: 'x'.repeat(201), amount: '12.345' })
    expect(result.body).toBeNull()
    expect(result.errors.name).toBe('Use 200 characters or fewer.')
    expect(result.errors.amount).toMatch(/dollars and cents/)
    expect(validateOpportunityCreate({ accountId: '3', name: 'A', amount: '-5' }).errors.amount).toBeDefined()
    expect(validateOpportunityCreate({ accountId: '3', name: 'A', amount: '1e3' }).errors.amount).toBeDefined()
  })

  it('builds the same POST body as before: Working stage, integer cents, optional amount', () => {
    expect(validateOpportunityCreate({ accountId: '3', name: ' Fleet hauling ', amount: '' }).body)
      .toEqual({ accountId: 3, name: 'Fleet hauling', stage: 'working' })
    expect(validateOpportunityCreate({ accountId: '3', name: 'A', amount: '$1,500.5' }).body)
      .toEqual({ accountId: 3, name: 'A', amountCents: 150050, stage: 'working' })
  })

  it('marks invalid fields and focuses the first one', () => {
    const invalid = validateOpportunityCreate({ accountId: '', name: '', amount: 'nope' })
    expect(Object.keys(invalid.errors)[0]).toBe('accountId')
    expect(form).toContain(':aria-invalid="errors.accountId ? \'true\' : undefined"')
    expect(form).toContain(':aria-invalid="errors.name ? \'true\' : undefined"')
    expect(form).toContain('querySelector<HTMLElement>(\'[aria-invalid="true"]\')?.focus()')
    expect(form).toContain('$fetch<{ id: number }>(\'/api/opportunities\'')
  })
})

/*
 * Runs the page's reactive inspector controller (real Vue watch/computed)
 * with the page's own grouping, so filter- and query-driven visibility
 * changes go through the same watchers as in the browser. The DOM adapter
 * records focus, scroll and inert calls.
 */
function deskHarness(options: { overlay?: boolean, selected?: number | null } = {}) {
  const scope = effectScope()
  const calls: string[] = []
  const state = {
    focusInInspector: false,
    scrollY: 0,
    inert: false,
  }
  const view = ref<'open' | 'won' | 'lost'>('open')
  const search = ref('')
  const selectedId = ref<number | null>(options.selected ?? null)
  const overlay = ref(options.overlay ?? true)
  const visibleRows = computed(() => groupOpportunitiesForDesk(
    rows.filter(row => !search.value || row.name.includes(search.value)),
    view.value,
    null,
  ).flatMap(group => group.rows))
  const desk = scope.run(() => useOpportunityDeskInspector({
    selectedId,
    visibleRows,
    overlay,
    syncQuery: () => calls.push(`sync:${selectedId.value ?? 'none'}`),
    dom: {
      scrollY: () => state.scrollY,
      scrollTo: (y) => {
        state.scrollY = y
        calls.push(`scroll:${y}`)
      },
      focusHeading: () => {
        state.focusInInspector = true
        calls.push('focus:heading')
      },
      inspectorHasFocus: () => state.focusInInspector,
      focusReturn: (id) => {
        state.focusInInspector = false
        calls.push(`focus:return:${id}`)
      },
      setChromeInert: (on) => {
        state.inert = on
        calls.push(`inert:${on}`)
      },
    },
  }))!
  return { desk, calls, state, view, search, selectedId, overlay, stop: () => scope.stop() }
}

/* Lets the controller's pre and post watchers and its nextTick awaits settle. */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await nextTick()
  }
}

describe('opportunities desk: inspector visibility transitions (reactive controller)', () => {
  it('select opens with heading focus and inerts the shell on overlay; close restores row focus and scroll', async () => {
    const h = deskHarness({ overlay: true })
    h.state.scrollY = 300
    await h.desk.select(3)
    await settle()
    expect(h.desk.overlayOpen.value).toBe(true)
    expect(h.state.inert).toBe(true)
    expect(h.calls).toContain('focus:heading')
    h.state.scrollY = 0
    await h.desk.close()
    await settle()
    expect(h.state.inert).toBe(false)
    expect(h.calls.slice(-3)).toEqual(expect.arrayContaining(['scroll:300', 'focus:return:3']))
    h.stop()
  })

  it('hiding the selected row by stage filter unmounts the dialog, un-inerts the shell and moves focus out', async () => {
    const h = deskHarness({ overlay: true })
    await h.desk.select(1)
    await settle()
    h.calls.length = 0
    h.view.value = 'won'
    await settle()
    expect(h.desk.shownId.value).toBeNull()
    expect(h.selectedId.value).toBe(1)
    expect(h.state.inert).toBe(false)
    expect(h.calls).toContain('focus:return:1')
    h.stop()
  })

  it('stage change that brings the same selection back moves focus into the dialog before inerting the list', async () => {
    const h = deskHarness({ overlay: true })
    await h.desk.select(1)
    await settle()
    h.view.value = 'won'
    await settle()
    /* Focus now on a list control (the Open filter, or wherever it landed). */
    h.state.focusInInspector = false
    h.state.scrollY = 120
    h.calls.length = 0
    h.view.value = 'open'
    await settle()
    expect(h.desk.overlayOpen.value).toBe(true)
    expect(h.state.inert).toBe(true)
    expect(h.calls).toContain('focus:heading')
    expect(h.state.focusInInspector).toBe(true)
    /* Escape (close) then restores the freshly saved position. */
    h.state.scrollY = 0
    await h.desk.close()
    await settle()
    expect(h.calls).toContain('scroll:120')
    expect(h.calls).toContain('focus:return:1')
    h.stop()
  })

  it('search that hides and re-shows the selection behaves the same way', async () => {
    const h = deskHarness({ overlay: true })
    await h.desk.select(3)
    await settle()
    h.search.value = 'Opp 1'
    await settle()
    expect(h.state.inert).toBe(false)
    h.state.focusInInspector = false
    h.calls.length = 0
    h.search.value = ''
    await settle()
    expect(h.state.inert).toBe(true)
    expect(h.calls).toContain('focus:heading')
    h.stop()
  })

  it('on desktop a re-shown inspector does not steal focus from the list', async () => {
    const h = deskHarness({ overlay: false })
    await h.desk.select(1)
    await settle()
    h.state.focusInInspector = false
    h.view.value = 'won'
    await settle()
    h.calls.length = 0
    h.view.value = 'open'
    await settle()
    expect(h.calls).not.toContain('focus:heading')
    expect(h.state.inert).toBe(false)
    h.stop()
  })

  it('back/forward to a query with the same selected id but a new stage is handled by visibility, not a no-op', async () => {
    const h = deskHarness({ overlay: true, selected: 1 })
    await h.desk.mount()
    await settle()
    expect(h.calls).toContain('focus:heading')
    h.view.value = 'lost'
    await h.desk.applyQuery(1)
    await settle()
    expect(h.state.inert).toBe(false)
    h.state.focusInInspector = false
    h.calls.length = 0
    h.view.value = 'open'
    await h.desk.applyQuery(1)
    await settle()
    expect(h.calls).toContain('focus:heading')
    expect(h.state.inert).toBe(true)
    h.stop()
  })

  it('selecting another row after a filter hid the first one saves the new scroll position', async () => {
    const h = deskHarness({ overlay: true })
    h.state.scrollY = 300
    await h.desk.select(1)
    await settle()
    h.search.value = 'Opp 3'
    await settle()
    expect(h.desk.shownId.value).toBeNull()
    expect(h.selectedId.value).toBe(1)
    h.state.scrollY = 140
    h.calls.length = 0
    await h.desk.select(3)
    await settle()
    expect(h.state.inert).toBe(true)
    expect(h.calls).toContain('focus:heading')
    h.state.scrollY = 0
    await h.desk.close()
    await settle()
    expect(h.calls).toContain('scroll:140')
    expect(h.calls).not.toContain('scroll:300')
    expect(h.calls).toContain('focus:return:3')
    h.stop()
  })

  it('a query that replaces a hidden selection also saves the new scroll position', async () => {
    const h = deskHarness({ overlay: true })
    h.state.scrollY = 300
    await h.desk.select(1)
    await settle()
    h.search.value = 'Opp 3'
    await settle()
    h.state.scrollY = 140
    h.calls.length = 0
    await h.desk.applyQuery(3)
    await settle()
    h.state.scrollY = 0
    await h.desk.close()
    await settle()
    expect(h.calls).toContain('scroll:140')
    expect(h.calls).toContain('focus:return:3')
    h.stop()
  })

  it('a selection re-shown on desktop restores that position when closed after narrowing', async () => {
    const h = deskHarness({ overlay: false })
    h.state.scrollY = 300
    await h.desk.select(1)
    await settle()
    h.view.value = 'won'
    await settle()
    h.state.scrollY = 80
    h.view.value = 'open'
    await settle()
    h.state.scrollY = 0
    h.overlay.value = true
    await h.desk.overlayChanged(true)
    await settle()
    await h.desk.close()
    await settle()
    expect(h.calls).toContain('scroll:80')
    h.stop()
  })

  it('a query from a shown row to a hidden one frees the shell, then saves scroll when it is revealed', async () => {
    const h = deskHarness({ overlay: true })
    h.state.scrollY = 300
    await h.desk.select(1)
    await settle()
    h.calls.length = 0
    await h.desk.applyQuery(5)
    await settle()
    expect(h.desk.shownId.value).toBeNull()
    expect(h.state.inert).toBe(false)
    expect(h.calls).toContain('focus:return:1')
    expect(h.calls).not.toContain('focus:heading')
    h.state.scrollY = 500
    h.view.value = 'won'
    await settle()
    expect(h.state.inert).toBe(true)
    expect(h.calls).toContain('focus:heading')
    h.state.scrollY = 0
    await h.desk.close()
    await settle()
    expect(h.calls).toContain('scroll:500')
    h.stop()
  })

  it('clearing ?selected= while the selection is hidden moves neither focus nor scroll', async () => {
    const h = deskHarness({ overlay: true })
    h.state.scrollY = 300
    await h.desk.select(1)
    await settle()
    h.view.value = 'won'
    await settle()
    h.calls.length = 0
    await h.desk.applyQuery(null)
    await settle()
    expect(h.selectedId.value).toBeNull()
    expect(h.calls.filter(call => /^(focus|scroll):/.test(call))).toEqual([])
    h.stop()
  })

  it('Back that clears the selection and changes the filter together still returns focus', async () => {
    const h = deskHarness({ overlay: true })
    await h.desk.select(1)
    await settle()
    h.calls.length = 0
    h.view.value = 'won'
    await h.desk.applyQuery(null)
    await settle()
    expect(h.state.inert).toBe(false)
    expect(h.calls).toContain('focus:return:1')
    h.stop()
  })

  it('resizing into the overlay with a hidden selection does nothing', async () => {
    const h = deskHarness({ overlay: false, selected: 5 })
    h.overlay.value = true
    await h.desk.overlayChanged(true)
    await settle()
    expect(h.calls).not.toContain('focus:heading')
    expect(h.state.inert).toBe(false)
    h.stop()
  })
})

describe('opportunities desk: return focus target', () => {
  const el = (name: string, visible: boolean) => ({
    name,
    focus: () => {},
    getClientRects: () => ({ length: visible ? 1 : 0 }),
  })

  it('returns to the row when it is visible', () => {
    expect(resolveDeskReturnFocus(el('row', true), el('toggle', true), el('title', true))).toMatchObject({ name: 'row' })
  })

  it('returns to the group toggle when the row is inside a collapsed group', () => {
    expect(resolveDeskReturnFocus(el('row', false), el('toggle', true), el('title', true))).toMatchObject({ name: 'toggle' })
  })

  it('falls back to the list heading when the row is not rendered at all', () => {
    expect(resolveDeskReturnFocus(null, null, el('title', true))).toMatchObject({ name: 'title' })
  })

  it('the list heading is programmatically focusable for that fallback', () => {
    expect(page).toMatch(/<h1\s+id="opp-desk-title"\s+tabindex="-1"/)
    expect(group).toContain('class="opp-group-toggle"')
    expect(group).toContain('v-show="!collapsed"')
  })
})
