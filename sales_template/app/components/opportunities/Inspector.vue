<script setup lang="ts">
import {
  opportunityDueLabel,
  opportunityNextFlag,
  opportunityOneTimeLabel,
  opportunityRecurringLabel,
  type OpportunityDeskRow,
} from '~/utils/opportunity-desk'
import { formatUsdGrouped } from '#shared/utils/money'
import { activityOutcomeLabel, activityTypeLabel, opportunityStageLabel } from '#shared/utils/pipeline'

/**
 * Inspector for the selected opportunity. It loads only this opportunity's
 * lines, its company's contacts and its activities, once per selection, so the
 * list never fetches per row.
 */
type Contact = { id: number, accountId: number, firstName: string, lastName: string, title: string | null, email: string | null, phone: string | null }
type Line = { id: number, description: string, quantity: number, oneTimeCents: number, mrrCents: number }
type Activity = {
  id: number
  description: string
  status: string
  type: string
  outcome: string | null
  dueAt: string | Date | null
  completedAt: string | Date | null
  updatedAt: string | Date | null
}

const props = defineProps<{
  opportunity: OpportunityDeskRow
  companyName: string
  panelId: string
  overlay: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const headingEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)
const id = computed(() => props.opportunity.id)

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const { data: lines, error: linesError, status: linesStatus, refresh: refreshLines } = useLazyFetch<Line[]>(
  () => `/api/opportunities/${id.value}/lines`,
  { server: false },
)
const { data: contacts, error: contactsError, status: contactsStatus, refresh: refreshContacts } = useLazyFetch<Contact[]>(
  '/api/contacts',
  { query: computed(() => ({ accountId: String(props.opportunity.accountId) })), server: false },
)
const { data: activities, error: activitiesError, status: activitiesStatus, refresh: refreshActivities } = useLazyFetch<Activity[]>(
  '/api/activities',
  { query: computed(() => ({ opportunityId: String(id.value) })), server: false },
)

const loading = computed(() => [linesStatus.value, contactsStatus.value, activitiesStatus.value].some(s => s === 'pending' || s === 'idle'))
const loadError = computed(() => Boolean(linesError.value || contactsError.value || activitiesError.value))

function retry() {
  refreshLines()
  refreshContacts()
  refreshActivities()
}

const contact = computed(() => {
  const list = contacts.value ?? []
  return list.find(row => row.id === props.opportunity.primaryContactId) ?? list[0] ?? null
})
const contactIsPrimary = computed(() => Boolean(contact.value && contact.value.id === props.opportunity.primaryContactId))

const next = computed(() => props.opportunity.nextActivity ?? null)
const nextFlag = computed(() => opportunityNextFlag(next.value))

function stamp(value: string | Date | null | undefined) {
  return value ? new Date(value).getTime() : 0
}

const recent = computed(() => (activities.value ?? [])
  .filter(row => row.status !== 'open')
  .sort((a, b) => stamp(b.completedAt ?? b.updatedAt) - stamp(a.completedAt ?? a.updatedAt))
  .slice(0, 4))

function contactName(row: Contact) {
  return `${row.firstName} ${row.lastName}`.trim() || 'Unnamed contact'
}

function overlayFocusable() {
  const root = panelEl.value
  if (!root) {
    return []
  }
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)]
    .filter(el => el.getClientRects().length > 0)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (!props.overlay || event.key !== 'Tab' || !panelEl.value) {
    return
  }
  const nodes = overlayFocusable()
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (!first || !last) {
    event.preventDefault()
    headingEl.value?.focus()
    return
  }
  const active = document.activeElement
  if (event.shiftKey && (active === first || active === headingEl.value || !panelEl.value.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !panelEl.value.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}

function focusHeading() {
  headingEl.value?.focus({ preventScroll: !props.overlay })
}

defineExpose({ focusHeading })
</script>

<template>
  <aside
    :id="panelId"
    ref="panelEl"
    class="opp-inspector"
    :class="{ 'is-overlay': overlay }"
    :role="overlay ? 'dialog' : undefined"
    :aria-modal="overlay ? 'true' : undefined"
    :aria-labelledby="`${panelId}-title`"
    @keydown="onKeydown"
  >
    <header class="opp-inspector-head">
      <div class="min-w-0">
        <AppBadge :tone="opportunity.stage === 'won' ? 'success' : opportunity.stage === 'lost' ? 'muted' : 'brand'">
          {{ opportunityStageLabel(opportunity.stage) }}
        </AppBadge>
        <h2
          :id="`${panelId}-title`"
          ref="headingEl"
          tabindex="-1"
          class="sales-heading mt-2 text-xl [overflow-wrap:anywhere] focus:outline-none"
        >
          {{ opportunity.name }}
        </h2>
        <NuxtLink
          :to="`/companies/${opportunity.accountId}`"
          class="mt-0.5 inline-block text-sm text-muted underline-offset-2 hover:text-ink hover:underline [overflow-wrap:anywhere]"
        >
          {{ companyName }}
        </NuxtLink>
      </div>
      <button
        type="button"
        class="sales-icon-btn"
        aria-label="Close details"
        data-inspector-close
        @click="emit('close')"
      >
        <SalesIcon
          name="close"
          class="size-5"
        />
      </button>
    </header>

    <div class="opp-inspector-body">
      <dl class="opp-inspector-money">
        <div>
          <dt>One-time</dt>
          <dd :class="{ 'is-empty': opportunity.amountCents == null }">
            {{ opportunity.amountCents == null ? 'Not set' : formatUsdGrouped(opportunity.amountCents) }}
          </dd>
        </div>
        <div>
          <dt>Recurring</dt>
          <dd :class="{ 'is-empty': opportunity.mrrCents == null }">
            {{ opportunity.mrrCents == null ? 'Not set' : `${formatUsdGrouped(opportunity.mrrCents)}/mo` }}
          </dd>
        </div>
      </dl>
      <p class="sr-only">
        {{ opportunityOneTimeLabel(opportunity.amountCents) }}, {{ opportunityRecurringLabel(opportunity.mrrCents) }}.
      </p>

      <section aria-labelledby="opp-insp-next">
        <h3
          id="opp-insp-next"
          class="opp-inspector-label"
        >
          Next task
        </h3>
        <div
          v-if="next"
          class="opp-inspector-card"
        >
          <p class="font-medium text-ink [overflow-wrap:anywhere]">
            {{ next.description }}
          </p>
          <p class="mt-0.5 text-sm text-muted">
            <span
              v-if="nextFlag"
              class="opp-row-flag"
              :class="nextFlag === 'Overdue' ? 'is-overdue' : 'is-today'"
            >{{ nextFlag }}</span>
            {{ activityTypeLabel(next.type) }} · {{ opportunityDueLabel(next.dueAt) }}
          </p>
        </div>
        <p
          v-else
          class="text-sm text-muted"
        >
          No next action. Add one on the full record.
        </p>
      </section>

      <AppAlert
        v-if="loadError"
        tone="warning"
      >
        Could not load contacts, services or activity.
        <button
          type="button"
          class="ml-1 font-medium underline"
          @click="retry"
        >
          Try again
        </button>
      </AppAlert>
      <SalesLoading
        v-else-if="loading"
        label="Loading details"
        :rows="3"
      />
      <template v-else>
        <section aria-labelledby="opp-insp-contact">
          <h3
            id="opp-insp-contact"
            class="opp-inspector-label"
          >
            {{ contactIsPrimary ? 'Primary contact' : 'Contact' }}
          </h3>
          <div
            v-if="contact"
            class="opp-inspector-card"
          >
            <p class="font-medium text-ink [overflow-wrap:anywhere]">
              <NuxtLink
                :to="`/contacts/${contact.id}`"
                class="hover:underline"
              >
                {{ contactName(contact) }}
              </NuxtLink>
            </p>
            <p
              v-if="contact.title"
              class="text-sm text-muted [overflow-wrap:anywhere]"
            >
              {{ contact.title }}
            </p>
            <div class="mt-3 flex flex-wrap gap-2">
              <a
                v-if="contact.email"
                :href="`mailto:${contact.email}`"
                class="btn btn-secondary min-w-0 max-w-full"
              >
                <span class="shrink-0">Email</span>
                <span class="min-w-0 truncate text-muted">{{ contact.email }}</span>
              </a>
              <a
                v-if="contact.phone"
                :href="`tel:${contact.phone}`"
                class="btn btn-secondary min-w-0 max-w-full"
              >
                <span class="shrink-0">Call</span>
                <span class="min-w-0 truncate text-muted">{{ contact.phone }}</span>
              </a>
              <p
                v-if="!contact.email && !contact.phone"
                class="text-sm text-muted"
              >
                No email or phone on file.
              </p>
            </div>
          </div>
          <p
            v-else
            class="text-sm text-muted"
          >
            No contacts at this company yet.
          </p>
        </section>

        <section aria-labelledby="opp-insp-services">
          <h3
            id="opp-insp-services"
            class="opp-inspector-label"
          >
            Services <span class="font-normal tabular-nums">{{ lines?.length ?? 0 }}</span>
          </h3>
          <ul
            v-if="lines?.length"
            class="sales-rows"
          >
            <li
              v-for="line in lines"
              :key="line.id"
              class="sales-row"
            >
              <div>
                <p class="sales-row-title">
                  {{ line.description }}
                </p>
                <p class="sales-row-meta">
                  Qty {{ line.quantity }}
                </p>
              </div>
              <div class="text-right text-sm tabular-nums">
                <p v-if="line.oneTimeCents">
                  {{ formatUsdGrouped(line.oneTimeCents) }}
                </p>
                <p
                  v-if="line.mrrCents"
                  class="text-muted"
                >
                  {{ formatUsdGrouped(line.mrrCents) }}/mo
                </p>
              </div>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
          >
            No services yet.
          </p>
        </section>

        <section aria-labelledby="opp-insp-recent">
          <h3
            id="opp-insp-recent"
            class="opp-inspector-label"
          >
            Recent activity
          </h3>
          <ol
            v-if="recent.length"
            class="opp-inspector-timeline"
          >
            <li
              v-for="item in recent"
              :key="item.id"
            >
              <p class="text-sm text-ink [overflow-wrap:anywhere]">
                {{ item.description }}
              </p>
              <p class="text-xs text-muted">
                {{ activityTypeLabel(item.type) }}
                <template v-if="item.outcome">
                  · {{ activityOutcomeLabel(item.outcome) }}
                </template>
                <template v-else-if="item.status === 'cancelled'">
                  · Cancelled
                </template>
                · {{ opportunityDueLabel(item.completedAt ?? item.updatedAt) }}
              </p>
            </li>
          </ol>
          <p
            v-else
            class="text-sm text-muted"
          >
            No completed activity yet.
          </p>
        </section>
      </template>
    </div>

    <footer class="opp-inspector-foot">
      <NuxtLink
        :to="`/opportunities/${opportunity.id}`"
        class="btn btn-primary"
      >
        Open full record
      </NuxtLink>
    </footer>
  </aside>
</template>
