<script setup lang="ts">
import { formatUsdGrouped } from '#shared/utils/money'
import {
  PROPOSAL_LIST_FILTERS,
  filterProposals,
  proposalDocumentPath,
  proposalFilterCounts,
  proposalFilterFromQuery,
  proposalRowDates,
  proposalStatusText,
  proposalStatusTone,
  type ProposalListFilter,
  type ProposalListRow,
} from '~/utils/proposal-desk'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Proposals',
})

const route = useRoute()
const router = useRouter()

const { data: rows, error, pending, refresh } = await useFetch<ProposalListRow[]>('/api/proposals')

const filter = computed<ProposalListFilter>(() => proposalFilterFromQuery(route.query.status))
const counts = computed(() => proposalFilterCounts(rows.value ?? []))
const visible = computed(() => filterProposals(rows.value ?? [], filter.value))
const filterLabel = computed(() => PROPOSAL_LIST_FILTERS.find(item => item.key === filter.value)?.label ?? 'All')

function setFilter(next: ProposalListFilter) {
  const query = { ...route.query }
  if (next === 'all') delete query.status
  else query.status = next
  router.replace({ query })
}
</script>

<template>
  <section class="proposal-list [overflow-wrap:anywhere]">
    <AppPageHeader
      title="Proposals"
      description="The latest revision of each proposal. Open a document to read or print it. To create or change a proposal, open its opportunity."
    />

    <div
      v-if="rows?.length"
      role="group"
      aria-label="Show proposals by status"
      class="sales-segmented proposal-list-filters"
    >
      <button
        v-for="option in PROPOSAL_LIST_FILTERS"
        :key="option.key"
        type="button"
        class="sales-segment px-3"
        :aria-pressed="filter === option.key"
        @click="setFilter(option.key)"
      >
        {{ option.label }}
        <span class="tabular-nums opacity-80">{{ counts[option.key] }}</span>
      </button>
    </div>

    <AppAlert v-if="error">
      Could not load Proposals.
      <button
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
    </AppAlert>
    <SalesLoading
      v-else-if="pending && !rows"
      label="Loading proposals"
    />
    <template v-else-if="rows?.length">
      <div
        v-if="visible.length"
        class="proposal-table"
      >
        <div
          class="proposal-table-head"
          aria-hidden="true"
        >
          <span>Status</span>
          <span>Proposal</span>
          <span>Dates</span>
          <span class="text-right">Value</span>
          <span class="sr-only">Actions</span>
        </div>
        <ul aria-label="Proposals">
          <li
            v-for="row in visible"
            :key="row.id"
            class="proposal-row"
          >
            <div class="proposal-row-status">
              <AppBadge :tone="proposalStatusTone(row.status)">
                {{ proposalStatusText(row.status, row.sentAt) }}
              </AppBadge>
            </div>
            <div class="proposal-row-identity">
              <p class="proposal-row-number">
                <NuxtLink
                  v-if="proposalDocumentPath(row.id, row.revisionId)"
                  :to="proposalDocumentPath(row.id, row.revisionId)!"
                  class="proposal-row-link"
                >
                  {{ row.proposalNumber }}
                  <span class="proposal-row-rev">Revision {{ row.revision }}</span>
                </NuxtLink>
                <template v-else>
                  {{ row.proposalNumber }}
                  <span class="proposal-row-rev">Revision {{ row.revision }}</span>
                </template>
              </p>
              <p class="proposal-row-meta">
                <span v-if="row.companyName">{{ row.companyName }} · </span>{{ row.opportunityName }}
              </p>
            </div>
            <dl class="proposal-row-dates">
              <div
                v-for="date in proposalRowDates(row)"
                :key="date.key"
                :class="{ 'is-overdue': date.overdue }"
              >
                <dt>{{ date.label }}</dt>
                <dd>{{ date.value }}</dd>
              </div>
            </dl>
            <p
              v-if="row.status === 'draft'"
              class="proposal-row-value text-muted"
            >
              Totals are set when you issue it
            </p>
            <dl
              v-else
              class="proposal-row-value"
            >
              <div>
                <dt class="sr-only">
                  One-time
                </dt>
                <dd>{{ formatUsdGrouped(row.amountCents) }}</dd>
              </div>
              <div>
                <dt class="sr-only">
                  Monthly recurring
                </dt>
                <dd class="text-muted">
                  {{ formatUsdGrouped(row.mrrCents) }} per month
                </dd>
              </div>
            </dl>
            <div class="proposal-row-actions">
              <NuxtLink
                v-if="proposalDocumentPath(row.id, row.revisionId)"
                :to="proposalDocumentPath(row.id, row.revisionId)!"
                class="btn btn-secondary"
                :aria-label="`Open ${row.label} document`"
              >
                Open document
              </NuxtLink>
              <NuxtLink
                :to="`/opportunities/${row.opportunityId}`"
                class="btn btn-ghost"
                :aria-label="`Open Opportunity ${row.opportunityName}`"
              >
                Opportunity
              </NuxtLink>
            </div>
          </li>
        </ul>
      </div>
      <AppEmpty
        v-else
        :title="`No ${filterLabel} proposals.`"
        description="Other statuses still have proposals."
      >
        <AppButton
          type="button"
          variant="secondary"
          @click="setFilter('all')"
        >
          Show all proposals
        </AppButton>
      </AppEmpty>
    </template>
    <AppEmpty
      v-if="rows && !rows.length"
      title="No Proposals yet. Open an Opportunity to create a Draft."
    />
  </section>
</template>

<style>
.proposal-list {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.proposal-list-filters {
  align-self: flex-start;
  max-width: 100%;
  flex-wrap: wrap;
}

.proposal-table {
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  background: var(--color-paper);
}

.proposal-table-head {
  display: none;
}

.proposal-table ul > li + li {
  border-top: 1px solid var(--color-line);
}

.proposal-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    "identity status"
    "dates dates"
    "value value"
    "actions actions";
  gap: 0.5rem 1rem;
  padding: 0.875rem 1rem;
  min-width: 0;
}

.proposal-row-status { grid-area: status; justify-self: end; }
.proposal-row-identity { grid-area: identity; min-width: 0; }
.proposal-row-dates { grid-area: dates; min-width: 0; }
.proposal-row-value { grid-area: value; min-width: 0; }
.proposal-row-actions { grid-area: actions; }

.proposal-row-number {
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink);
}

.proposal-row-link {
  color: inherit;
  text-decoration: none;
}

.proposal-row-link:hover {
  text-decoration: underline;
}

.proposal-row-rev {
  margin-left: 0.375rem;
  font-family: var(--font-sans);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--color-muted);
  white-space: nowrap;
}

.proposal-row-meta {
  margin-top: 0.125rem;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.proposal-row-dates {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
  font-size: 0.8125rem;
}

.proposal-row-dates > div {
  display: flex;
  gap: 0.375rem;
}

.proposal-row-dates dt {
  color: var(--color-muted);
}

.proposal-row-dates dd {
  color: var(--color-ink);
  font-variant-numeric: tabular-nums;
}

.proposal-row-dates .is-overdue dt,
.proposal-row-dates .is-overdue dd {
  color: var(--color-danger-700);
  font-weight: 600;
}

.proposal-row-value {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.75rem;
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}

.proposal-row-value dd {
  color: var(--color-ink);
}

.proposal-row-value .text-muted {
  color: var(--color-muted);
}

.proposal-row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

/* The Sales rail takes 14rem from 1024px, so the five-column table only
   fits from 1280px. Below that rows stay cards. The actions column has a
   fixed width shared with the header and stacks its two links, so they are
   never clipped by the table's rounded border. */
@media (min-width: 1280px) {
  .proposal-table-head,
  .proposal-row {
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr) 11rem 8rem 9.5rem;
    grid-template-areas: "status identity dates value actions";
    gap: 1rem;
    align-items: center;
    padding: 0.75rem 1.25rem;
  }

  .proposal-table-head {
    border-bottom: 1px solid var(--color-line);
    background: var(--color-canvas);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--color-muted);
    padding-block: 0.5rem;
  }

  .proposal-row-status { justify-self: start; }

  .proposal-row-dates {
    flex-direction: column;
    gap: 0.125rem;
  }

  .proposal-row-value {
    flex-direction: column;
    align-items: flex-end;
    text-align: right;
  }

  .proposal-row-actions {
    flex-direction: column;
    align-items: stretch;
    min-width: 0;
  }
}
</style>
