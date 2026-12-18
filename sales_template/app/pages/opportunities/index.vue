<script setup lang="ts">
import {
  clipOpportunitySearch,
  groupOpportunitiesForDesk,
  OPPORTUNITY_SEARCH_MAX,
  opportunityDeskCounts,
  opportunityDeskFetchedRows,
  opportunityDeskFilterFromQuery,
  opportunityDeskSelectedFromQuery,
  opportunityDeskStageQuery,
  type OpportunityDeskRow,
  type OpportunityDeskView,
} from '~/utils/opportunity-desk'
import {
  createOpportunityDeskSession,
  opportunityDeskApplySelectedQuery,
  opportunityDeskClose,
  opportunityDeskOnOverlayChange,
  opportunityDeskRestoreOnMount,
  opportunityDeskSelectRow,
  type OpportunityDeskSessionAction,
} from '~/utils/opportunity-desk-session'
import { opportunityStageLabel } from '#shared/utils/pipeline'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Opportunities',
})

/*
 * Opportunities desk (UI-7). Three panes at desktop width: the Sales rail,
 * this list, and a dismissible inspector for the selected row. Below 1280 px
 * the inspector is an overlay sheet (full width on phones; beside the rail
 * from 1024 px). URLs stay the same:
 * `?accountId=` (from a company) and `?stage=` still filter; `?selected=`
 * keeps the open inspector across reloads.
 */
const INSPECTOR_ID = 'opportunity-inspector'
const VIEWS: Array<{ value: OpportunityDeskView, label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
]

const route = useRoute()
const router = useRouter()

const initialFilter = opportunityDeskFilterFromQuery(route.query.stage)
const view = ref<OpportunityDeskView>(initialFilter.view)
const onlyStage = ref<string | null>(initialFilter.stage)
const accountId = computed(() => (typeof route.query.accountId === 'string' ? route.query.accountId : ''))
const selectedId = ref<number | null>(opportunityDeskSelectedFromQuery(route.query.selected))

const search = ref('')
const searchQuery = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchQuery.value = clipOpportunitySearch(value)
  }, 250)
})

const createOpen = ref(false)
const collapsed = reactive<Record<string, boolean>>({})

const { data: companies } = await useFetch<Array<{ id: number, name: string }>>('/api/companies')
const query = computed(() => ({
  search: searchQuery.value || undefined,
  accountId: accountId.value || undefined,
}))
const { data: opportunities, error, status } = await useFetch<OpportunityDeskRow[]>('/api/opportunities', { query })

/* Keep the last successful payload so a later fetch error does not blank the list. */
const lastGoodRows = ref<OpportunityDeskRow[]>([])
watch(opportunities, (value) => {
  if (value) {
    lastGoodRows.value = value
  }
}, { immediate: true })

const rows = computed(() => opportunityDeskFetchedRows(opportunities.value, lastGoodRows.value))
const counts = computed(() => opportunityDeskCounts(rows.value))
const groups = computed(() => groupOpportunitiesForDesk(rows.value, view.value, onlyStage.value))
const visibleRows = computed(() => groups.value.flatMap(group => group.rows))
const visibleCount = computed(() => visibleRows.value.length)
const loading = computed(() => status.value === 'pending' && !rows.value.length)
const selectedRow = computed(() => visibleRows.value.find(row => row.id === selectedId.value) ?? null)
const filterCompany = computed(() => companies.value?.find(row => String(row.id) === accountId.value)?.name
  ?? (accountId.value ? `Company #${accountId.value}` : ''))

function companyName(opportunity: OpportunityDeskRow) {
  return opportunity.companyName || companies.value?.find(row => row.id === opportunity.accountId)?.name || `Company #${opportunity.accountId}`
}

function syncQuery() {
  const next = { ...route.query }
  const stage = opportunityDeskStageQuery(view.value, onlyStage.value)
  if (stage) {
    next.stage = stage
  } else {
    delete next.stage
  }
  if (selectedId.value) {
    next.selected = String(selectedId.value)
  } else {
    delete next.selected
  }
  router.replace({ query: next })
}

function setView(value: OpportunityDeskView) {
  view.value = value
  onlyStage.value = null
  syncQuery()
}

function showAllStages() {
  onlyStage.value = null
  syncQuery()
}

function clearCompany() {
  const next = { ...route.query }
  delete next.accountId
  router.replace({ query: next })
}

/* ---- Inspector: open, close, restore position ---- */
const wide = ref(true)
const overlay = computed(() => !wide.value)
const overlayOpen = computed(() => overlay.value && Boolean(selectedRow.value))
const inspector = ref<{ focusHeading: () => void } | null>(null)
const deskSession = createOpportunityDeskSession(selectedId.value)
let mql: MediaQueryList | null = null
let lockedScroll = false

const SHELL_INERT_SELECTORS = [
  '.sales-skip-link',
  '.app-env-banner',
  '.sales-rail',
  '.sales-rail-backdrop',
  '.sales-mobile-header',
]

function setShellChromeInert(on: boolean) {
  if (!import.meta.client) {
    return
  }
  for (const selector of SHELL_INERT_SELECTORS) {
    document.querySelectorAll(selector).forEach((node) => {
      if (on) {
        node.setAttribute('inert', '')
      } else {
        node.removeAttribute('inert')
      }
    })
  }
  if (on && !lockedScroll) {
    document.body.style.overflow = 'hidden'
    lockedScroll = true
  } else if (!on && lockedScroll) {
    document.body.style.overflow = ''
    lockedScroll = false
  }
}

async function applyDeskAction(action: OpportunityDeskSessionAction, sync: boolean) {
  if (!action.changed) {
    return
  }
  selectedId.value = action.selectedId
  if (sync) {
    syncQuery()
  }
  await nextTick()
  if (action.restoreScroll) {
    window.scrollTo({ top: action.scrollY })
  }
  if (action.focus === 'heading') {
    inspector.value?.focusHeading()
  } else if (action.focus === 'row' && action.focusRowId) {
    const button = document.querySelector<HTMLElement>(`[data-row-button="${action.focusRowId}"]`)
    button?.focus({ preventScroll: true })
  }
}

function inspectorHasFocus() {
  if (!import.meta.client) {
    return false
  }
  const panel = document.getElementById(INSPECTOR_ID)
  return Boolean(panel && document.activeElement && panel.contains(document.activeElement))
}

function onMediaChange() {
  const nextWide = mql?.matches ?? true
  const becameOverlay = wide.value && !nextWide
  wide.value = nextWide
  if (becameOverlay && deskSession.selectedId) {
    void applyDeskAction(
      opportunityDeskOnOverlayChange(deskSession, true, window.scrollY, inspectorHasFocus()),
      false,
    )
  }
}

onMounted(async () => {
  mql = window.matchMedia('(min-width: 1280px)')
  wide.value = mql.matches
  mql.addEventListener('change', onMediaChange)
  if (!wide.value && deskSession.selectedId) {
    await applyDeskAction(
      opportunityDeskOnOverlayChange(deskSession, true, window.scrollY, inspectorHasFocus()),
      false,
    )
  }
  await applyDeskAction(opportunityDeskRestoreOnMount(deskSession, window.scrollY), false)
})

watch(overlayOpen, (on) => {
  setShellChromeInert(on)
}, { flush: 'post' })

onBeforeUnmount(() => {
  mql?.removeEventListener('change', onMediaChange)
  clearTimeout(searchTimer)
  setShellChromeInert(false)
})

/* Query-only navigation reuses this page (rail link, back/forward). */
watch(() => [route.query.stage, route.query.selected] as const, async () => {
  const filter = opportunityDeskFilterFromQuery(route.query.stage)
  view.value = filter.view
  onlyStage.value = filter.stage
  const nextSelected = opportunityDeskSelectedFromQuery(route.query.selected)
  const scrollY = import.meta.client ? window.scrollY : 0
  await applyDeskAction(
    opportunityDeskApplySelectedQuery(deskSession, nextSelected, scrollY, overlay.value),
    false,
  )
})

async function select(id: number) {
  await applyDeskAction(opportunityDeskSelectRow(deskSession, id, window.scrollY), true)
}

async function closeInspector() {
  await applyDeskAction(opportunityDeskClose(deskSession, overlay.value), true)
}

async function onCreated(id: number) {
  createOpen.value = false
  await navigateTo(`/opportunities/${id}`)
}
</script>

<template>
  <section
    class="opp-desk"
    :class="{ 'has-inspector': selectedRow }"
  >
    <div
      class="opp-desk-list"
      :inert="overlay && selectedRow ? true : undefined"
    >
      <header class="opp-desk-head">
        <div class="min-w-0">
          <h1 class="font-display text-2xl font-semibold tracking-tight text-ink">
            Opportunities
          </h1>
          <p class="mt-1 max-w-2xl text-sm text-muted">
            Pipeline: Working → Proposal / Quote → Decision → Won or Lost. Create after the Company and Contacts exist.
          </p>
        </div>
        <div class="opp-desk-tools">
          <div
            role="search"
            class="opp-desk-search"
          >
            <label
              for="opp-search"
              class="sr-only"
            >Search opportunities</label>
            <svg
              viewBox="0 0 24 24"
              class="opp-desk-search-icon"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z" />
              <path d="M20 20l-4-4" />
            </svg>
            <input
              id="opp-search"
              v-model="search"
              type="search"
              class="control pl-9"
              placeholder="Search by name"
              autocomplete="off"
              :maxlength="OPPORTUNITY_SEARCH_MAX"
            >
          </div>
          <AppButton @click="createOpen = true">
            New opportunity
          </AppButton>
        </div>
      </header>

      <div class="opp-desk-filters">
        <div
          role="group"
          aria-label="Show opportunities"
          class="sales-segmented"
        >
          <button
            v-for="option in VIEWS"
            :key="option.value"
            type="button"
            class="sales-segment px-3"
            :aria-pressed="view === option.value"
            @click="setView(option.value)"
          >
            {{ option.label }}
            <span class="tabular-nums opacity-80">{{ counts[option.value] }}</span>
          </button>
        </div>
        <p
          v-if="onlyStage"
          class="opp-desk-chip"
        >
          Only {{ opportunityStageLabel(onlyStage) }}
          <button
            type="button"
            class="opp-desk-chip-clear"
            @click="showAllStages"
          >
            Show all stages
          </button>
        </p>
        <p
          v-if="accountId"
          class="opp-desk-chip"
        >
          <span class="min-w-0 truncate">Company: {{ filterCompany }}</span>
          <button
            type="button"
            class="opp-desk-chip-clear"
            @click="clearCompany"
          >
            Clear
          </button>
        </p>
        <p
          class="sr-only"
          role="status"
        >
          {{ loading ? '' : `${visibleCount} ${visibleCount === 1 ? 'opportunity' : 'opportunities'} shown` }}
        </p>
      </div>

      <AppAlert v-if="error">
        Could not load opportunities.
      </AppAlert>
      <SalesLoading
        v-if="loading"
        label="Loading opportunities"
        :rows="5"
      />
      <AppEmpty
        v-else-if="!rows.length && !error"
        :title="searchQuery || accountId ? 'No matching opportunities' : 'No opportunities yet'"
        :description="searchQuery || accountId ? 'Try a different name or clear the company filter.' : 'Create one after the Company and Contacts exist.'"
      />
      <div
        v-else-if="rows.length"
        class="space-y-5"
      >
        <OpportunitiesStageGroup
          v-for="group in groups"
          :key="group.stage"
          v-model:collapsed="collapsed[group.stage]"
          :stage="group.stage"
          :label="group.label"
          :count="group.rows.length"
        >
          <OpportunitiesDeskRow
            v-for="opportunity in group.rows"
            :key="opportunity.id"
            :opportunity="opportunity"
            :company-name="companyName(opportunity)"
            :selected="opportunity.id === selectedId"
            :inspector-id="INSPECTOR_ID"
            @select="select"
          />
        </OpportunitiesStageGroup>
      </div>
      <p class="text-xs text-muted">
        Won and Lost stay closed until Reopen on the full record.
      </p>
    </div>

    <OpportunitiesInspector
      v-if="selectedRow"
      ref="inspector"
      :key="selectedRow.id"
      :opportunity="selectedRow"
      :company-name="companyName(selectedRow)"
      :panel-id="INSPECTOR_ID"
      :overlay="overlay"
      @close="closeInspector"
    />

    <SalesDrawer
      v-model:open="createOpen"
      title="New opportunity"
      description="Starts in Working. You can add services on the full record."
    >
      <OpportunitiesCreateForm
        v-if="createOpen"
        :companies="companies ?? []"
        :default-account-id="accountId"
        @created="onCreated"
        @cancel="createOpen = false"
      />
    </SalesDrawer>
  </section>
</template>

<style>
/* Let the desk use the full content width beside the rail. */
main.page-width:has(> .opp-desk) {
  max-width: none;
}

.opp-desk {
  display: grid;
  gap: 1.5rem;
  align-items: start;
}

.opp-desk-list {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1.25rem;
}

.opp-desk-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.opp-desk-tools {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.opp-desk-search {
  position: relative;
  min-width: 0;
  flex: 1 1 14rem;
}

.opp-desk-search-icon {
  position: absolute;
  top: 50%;
  left: 0.75rem;
  width: 1rem;
  height: 1rem;
  transform: translateY(-50%);
  color: var(--color-muted);
  pointer-events: none;
}

@media (min-width: 768px) {
  .opp-desk-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .opp-desk-tools {
    width: auto;
    flex-wrap: nowrap;
  }

  .opp-desk-search {
    flex: 0 1 18rem;
    width: 18rem;
  }
}

.opp-desk-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.opp-desk-chip {
  display: inline-flex;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
  border: 1px solid var(--color-line);
  border-radius: 999px;
  background: var(--color-paper);
  padding: 0.25rem 0.375rem 0.25rem 0.75rem;
  font-size: 0.8125rem;
  color: var(--color-ink);
}

.opp-desk-chip-clear {
  min-height: 2rem;
  flex-shrink: 0;
  border-radius: 999px;
  padding: 0 0.625rem;
  font-weight: 500;
  color: var(--color-brand-700);
}

.opp-desk-chip-clear:hover {
  background: var(--color-canvas);
}

/* Groups */
.opp-group-head {
  margin-bottom: 0.5rem;
}

.opp-group-toggle {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.375rem;
  padding: 0 0.5rem 0 0.25rem;
  margin-left: -0.25rem;
}

.opp-group-toggle:hover {
  background: var(--color-paper);
}

.opp-group-chevron {
  width: 1rem;
  height: 1rem;
  color: var(--color-muted);
  transition: transform 120ms ease;
}

.opp-group-chevron.is-collapsed {
  transform: rotate(-90deg);
}

.opp-group-count {
  border-radius: 999px;
  background: var(--sales-rail-active-bg);
  padding: 0 0.5rem;
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.25rem;
  color: var(--sales-rail-active-ink);
}

.opp-group-empty {
  border: 1px dashed var(--color-line);
  border-radius: 0.5rem;
  padding: 0.75rem 1rem;
  font-size: 0.875rem;
  color: var(--color-muted);
}

/* Rows */
.opp-row {
  position: relative;
  display: flex;
  min-width: 0;
  align-items: stretch;
}

.opp-row-main {
  display: grid;
  min-width: 0;
  flex: 1 1 auto;
  gap: 0.125rem;
  padding: 0.75rem 0.5rem 0.75rem 1rem;
  text-align: left;
  transition: background-color 120ms ease;
}

.opp-row-main:hover,
.opp-row-open:hover {
  background: var(--color-canvas);
}

.opp-row-main:focus-visible,
.opp-row-open:focus-visible {
  outline-offset: -2px;
}

.opp-row.is-selected {
  background: var(--sales-rail-active-bg);
}

.opp-row.is-selected::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: var(--sales-rail-active-ink);
}

.opp-row.is-selected .opp-row-main:hover,
.opp-row.is-selected .opp-row-open:hover {
  background: transparent;
}

.opp-row-title {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
  color: var(--color-ink);
}

.opp-row-company {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.opp-row-money {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.375rem;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}

.opp-row-sep {
  color: var(--color-muted);
}

.opp-row-next {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.opp-row-flag {
  margin-right: 0.375rem;
  border-radius: 0.25rem;
  padding: 0 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
}

.opp-row-flag.is-overdue {
  background: var(--color-danger-50);
  color: var(--color-danger-700);
}

.opp-row-flag.is-today {
  background: var(--color-warning-50);
  color: var(--color-warning-800);
}

.opp-row-open {
  display: inline-flex;
  width: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  color: var(--color-muted);
}

/* Inspector: full-width sheet below 1280 px */
.opp-inspector {
  position: fixed;
  inset: var(--sales-banner-h, 0px) 0 0 0;
  z-index: 45;
  display: flex;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  background: var(--color-paper);
  color: var(--color-ink);
  overscroll-behavior: contain;
}

.opp-inspector-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  border-bottom: 1px solid var(--color-line);
  padding: 1rem 0.5rem 1rem 1.25rem;
}

.opp-inspector-body {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 1.25rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 1.25rem;
}

.opp-inspector-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.5rem;
  border-top: 1px solid var(--color-line);
  padding: 0.75rem 1.25rem;
}

.opp-inspector-money {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.opp-inspector-money > div {
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  padding: 0.625rem 0.875rem;
}

.opp-inspector-money dt {
  font-size: 0.75rem;
  color: var(--color-muted);
}

.opp-inspector-money dd {
  overflow-wrap: anywhere;
  font-family: var(--font-display);
  font-size: 1.25rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.opp-inspector-money dd.is-empty {
  font-family: inherit;
  font-size: 0.875rem;
  font-weight: 400;
  color: var(--color-muted);
}

.opp-inspector-label {
  margin-bottom: 0.5rem;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-muted);
}

.opp-inspector-card {
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  padding: 0.75rem 0.875rem;
}

.opp-inspector-timeline {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  border-left: 2px solid var(--color-line);
  padding-left: 0.875rem;
}

/* Rail is visible from 1024 px; keep the overlay sheet beside it. */
@media (min-width: 1024px) and (max-width: 1279.98px) {
  .opp-inspector.is-overlay {
    left: var(--sales-rail-w, 14rem);
  }
}

@media (min-width: 1280px) {
  .opp-desk.has-inspector {
    grid-template-columns: minmax(0, 1fr) clamp(380px, 34vw, 500px);
  }

  .opp-inspector {
    position: sticky;
    inset: auto;
    top: calc(var(--sales-banner-h, 0px) + 1.5rem);
    z-index: auto;
    max-height: calc(100vh - var(--sales-banner-h, 0px) - 3rem);
    border: 1px solid var(--color-line);
    border-radius: 0.5rem;
    box-shadow: var(--sales-shadow);
  }
}
</style>
