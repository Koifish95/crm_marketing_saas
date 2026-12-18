<script setup lang="ts">
import {
  SECURITY_RESULTS,
  formatAccountWhen,
  securityActionLabel,
  securityResultLabel,
  securityResultTone,
} from '~/utils/sales-account'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Security activity',
})

type SecurityEventRow = {
  id: number
  createdAt: string | Date
  action: string
  result: string
  actorName: string | null
  actorEmail: string | null
  targetName?: string | null
  targetEmail?: string | null
}

const resultFilter = ref('')
const query = computed(() => ({ result: resultFilter.value || undefined }))

const { data: events, error, pending } = await useFetch<SecurityEventRow[]>('/api/admin/security-events', { query })
const rows = computed(() => events.value ?? [])

function isoOf(value: string | Date) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function personOf(name: string | null | undefined, email: string | null | undefined) {
  return name || email || '—'
}
</script>

<template>
  <section class="security-page">
    <AppPageHeader
      title="Security activity"
      description="Login, logout, user create, and password events."
    />

    <div class="security-toolbar">
      <label class="security-filter">
        <span>Result</span>
        <select
          v-model="resultFilter"
          class="control"
        >
          <option value="">
            All results
          </option>
          <option
            v-for="item in SECURITY_RESULTS"
            :key="item.value"
            :value="item.value"
          >
            {{ item.label }}
          </option>
        </select>
      </label>
      <p
        class="security-count"
        aria-live="polite"
      >
        {{ pending && !events ? 'Loading…' : `${rows.length} ${rows.length === 1 ? 'event' : 'events'}` }}
      </p>
    </div>

    <AppAlert v-if="error">
      Could not load security activity.
    </AppAlert>

    <SalesLoading
      v-if="pending && !events"
      label="Loading security activity"
    />
    <AppEmpty
      v-else-if="!error && rows.length === 0"
      title="No security events"
      :description="resultFilter ? 'Nothing matches this result. Choose All results to see everything.' : 'Sign-ins, password changes and user changes will appear here.'"
    />
    <div
      v-else-if="rows.length > 0"
      class="table-wrap"
    >
      <table class="data-table security-table">
        <thead>
          <tr>
            <th scope="col">
              When
            </th>
            <th scope="col">
              Action
            </th>
            <th scope="col">
              Result
            </th>
            <th scope="col">
              Actor
            </th>
            <th scope="col">
              Affected user
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="event in rows"
            :key="event.id"
          >
            <td data-label="When">
              <time :datetime="isoOf(event.createdAt)">{{ formatAccountWhen(event.createdAt, '—') }}</time>
            </td>
            <td data-label="Action">
              {{ securityActionLabel(event.action) }}
            </td>
            <td data-label="Result">
              <AppBadge :tone="securityResultTone(event.result)">
                {{ securityResultLabel(event.result) }}
              </AppBadge>
            </td>
            <td data-label="Actor">
              {{ personOf(event.actorName, event.actorEmail) }}
            </td>
            <td data-label="Affected user">
              {{ personOf(event.targetName, event.targetEmail) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.security-page {
  display: grid;
  gap: 1.25rem;
  min-width: 0;
}

.security-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: 0.75rem;
}

.security-filter {
  display: grid;
  gap: 0.375rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-ink);
  min-width: 12rem;
}

.security-count {
  font-size: 0.875rem;
  color: var(--color-muted);
}

.security-table td {
  overflow-wrap: anywhere;
}

/* Narrow screens: each event becomes a labelled card, no sideways scroll. */
@media (max-width: 639px) {
  .security-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }

  .security-table,
  .security-table tbody,
  .security-table tr,
  .security-table td {
    display: block;
    width: 100%;
    min-width: 0;
  }

  .security-table tr {
    padding: 0.625rem 0.875rem;
    border-top: 0;
    border-bottom: 1px solid var(--color-line);
  }

  .security-table tr:last-child {
    border-bottom: 0;
  }

  .security-table td {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr);
    gap: 0.5rem;
    padding: 0.2rem 0;
    border: 0;
  }

  .security-table td::before {
    content: attr(data-label);
    color: var(--color-muted);
    font-size: 0.8125rem;
  }
}
</style>
