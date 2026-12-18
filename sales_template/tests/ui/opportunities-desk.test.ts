import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  clipOpportunitySearch,
  groupOpportunitiesForDesk,
  OPPORTUNITY_SEARCH_MAX,
  opportunityDeskCounts,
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

describe('opportunities desk: search', () => {
  it('header search is a labelled search landmark, debounced into the existing API query', () => {
    expect(page).toContain('role="search"')
    expect(page).toMatch(/<label\s+for="opp-search"\s+class="sr-only"\s*>Search opportunities<\/label>/)
    expect(page).toMatch(/setTimeout\(\(\) => \{\s*searchQuery\.value = clipOpportunitySearch\(value\)/)
    expect(page).toContain('search: searchQuery.value || undefined')
    expect(page).toContain('useFetch<OpportunityDeskRow[]>(\'/api/opportunities\', { query })')
    expect(page).toContain(':maxlength="OPPORTUNITY_SEARCH_MAX"')
    expect(OPPORTUNITY_SEARCH_MAX).toBe(200)
    expect(clipOpportunitySearch(`  ${'a'.repeat(220)}  `)).toHaveLength(200)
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
    expect(page).toContain('lastGoodRows')
    expect(page).toContain('opportunities.value ?? lastGoodRows.value')
    expect(page).toMatch(/<AppAlert v-if="error">[\s\S]*<SalesLoading\s+v-if="loading"/)
    expect(page).not.toMatch(/<AppAlert v-if="error">[\s\S]*v-else-if="loading"/)
    expect(page).toContain('v-else-if="rows.length"')
  })

  it('applies later ?stage= and ?selected= changes without remounting the page', () => {
    expect(page).toContain('watch(() => [route.query.stage, route.query.selected]')
    expect(page).toContain('opportunityDeskFilterFromQuery(route.query.stage)')
    expect(page).toContain('opportunityDeskSelectedFromQuery(route.query.selected)')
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

describe('opportunities desk: inspector', () => {
  it('opens on row select, moves focus into it and keeps ?selected= in the URL', () => {
    expect(page).toMatch(/async function select\(id: number\) \{[\s\S]*selectedId\.value = id[\s\S]*syncQuery\(\)[\s\S]*inspector\.value\?\.focusHeading\(\)/)
    expect(page).toContain('next.selected = String(selectedId.value)')
    expect(page).toContain('opportunityDeskSelectedFromQuery(route.query.selected)')
  })

  it('closes with the close button or Escape, restoring scroll and focus to the row', () => {
    expect(inspector).toContain('aria-label="Close details"')
    expect(inspector).toMatch(/if \(event\.key === 'Escape'\) \{\s*event\.preventDefault\(\)\s*emit\('close'\)/)
    expect(page).toMatch(/async function closeInspector\(\) \{[\s\S]*selectedId\.value = null[\s\S]*window\.scrollTo\(\{ top: savedScrollY \}\)[\s\S]*button\?\.focus\(\{ preventScroll: true \}\)/)
    expect(page).toContain('savedScrollY = window.scrollY')
  })

  it('is ~500px beside the list at desktop width and full width below 1280px', () => {
    expect(page).toContain('window.matchMedia(\'(min-width: 1280px)\')')
    expect(page).toContain('grid-template-columns: minmax(0, 1fr) clamp(380px, 34vw, 500px);')
    expect(page).toMatch(/\.opp-inspector \{\s*position: fixed;\s*inset: var\(--sales-banner-h, 0px\) 0 0 0;/)
    expect(page).toContain(':inert="overlay && selectedRow ? true : undefined"')
    expect(page).toContain('.opp-inspector.is-overlay')
    expect(page).toContain('left: var(--sales-rail-w, 14rem);')
  })

  it('overlay inspector is a modal dialog that traps Tab and inerts the Sales shell', () => {
    expect(inspector).toContain(':role="overlay ? \'dialog\' : undefined"')
    expect(inspector).toContain(':aria-modal="overlay ? \'true\' : undefined"')
    expect(inspector).toContain('event.key !== \'Tab\'')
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
    expect(form).toContain(':aria-invalid="errors.accountId ? \'true\' : undefined"')
    expect(form).toContain(':aria-invalid="errors.name ? \'true\' : undefined"')
    expect(form).toContain('querySelector<HTMLElement>(\'[aria-invalid="true"]\')?.focus()')
    expect(form).toContain('$fetch<{ id: number }>(\'/api/opportunities\'')
  })
})
