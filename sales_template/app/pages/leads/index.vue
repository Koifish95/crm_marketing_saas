<script setup lang="ts">
import { LEADS_LIST_DESCRIPTION } from '~/utils/leads-list-copy'
import { LEAD_STAGES, leadStageLabel, type LeadStage } from '#shared/utils/pipeline'
import { leadScreeningLabel, leadScreeningTone } from '#shared/utils/screening'
import {
  hasLeadFilters,
  leadDateText,
  leadFiltersFromQuery,
  leadFiltersToQuery,
  leadWaitingText,
  mailtoHref,
  telHref,
  type LeadDeletedFilter,
  type LeadListFilters,
  type LeadScreeningFilter,
} from '#shared/utils/lead-triage'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Leads',
})

type Lead = {
  id: number
  displayName: string
  email: string | null
  phone: string | null
  reachabilityNote: string | null
  stage: string
  screening: string
  ownerUserId: number | null
  possibleDuplicateLeadId: number | null
  jobService: string | null
  intakeCompanyName: string | null
  createdAt: string | null
  deletedAt: string | null
}
type Assignee = { id: number, displayName: string }

const route = useRoute()
const router = useRouter()
const listPath = useLeadListPath()

// Filters live in the URL so Back, reload and a lead's Back link return to the same results.
const initial = leadFiltersFromQuery(route.query)
const search = ref(initial.search)
const searchTerm = ref(initial.search)
const stage = ref<LeadStage | ''>(initial.stage)
// Spam is kept but hidden unless picked here.
const screening = ref<LeadScreeningFilter>(initial.screening)
const mine = ref(initial.mine)
const deleted = ref<LeadDeletedFilter>(initial.deleted)

const filters = computed<LeadListFilters>(() => ({
  search: searchTerm.value,
  stage: stage.value,
  screening: screening.value,
  mine: mine.value,
  deleted: deleted.value,
}))
const filtered = computed(() => hasLeadFilters(filters.value))
const creating = ref(false)

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTerm.value = value
  }, 250)
})
onBeforeUnmount(() => clearTimeout(searchTimer))

// Only react while the browser is still on this list, not while leaving for a lead.
// This page's own route stays on the list once leaving starts, so ask the router.
const listRoutePath = route.path
const onList = () => router.currentRoute.value.path === listRoutePath
// A search typed just before opening a lead must not fire during the navigation.
onBeforeRouteLeave(() => clearTimeout(searchTimer))

// The New lead drawer closes on any route change, so hold URL updates while it
// is open and write the latest filters once it closes.
function syncFilterQuery() {
  if (onList() && !creating.value) {
    router.replace({ path: listRoutePath, query: leadFiltersToQuery(filters.value) })
  }
}
watch(filters, syncFilterQuery)

// Following the Leads nav link (or browser Back) changes the query from outside.
watch(() => route.query, (query) => {
  if (!onList()) {
    return
  }
  const next = leadFiltersFromQuery(query)
  if (next.search.trim() !== searchTerm.value.trim()) {
    search.value = next.search
    searchTerm.value = next.search
  }
  stage.value = next.stage
  screening.value = next.screening
  mine.value = next.mine
  deleted.value = next.deleted
})

watch(() => route.fullPath, (path) => {
  if (onList()) {
    listPath.value = path
  }
}, { immediate: true })

const query = computed(() => ({
  search: searchTerm.value.trim() || undefined,
  stage: stage.value || undefined,
  mine: mine.value ? 'true' : undefined,
  screening: screening.value,
  deleted: deleted.value,
}))
const { data: leads, error, pending, refresh } = await useFetch<Lead[]>('/api/leads', { query })
const { data: assignees } = await useFetch<Assignee[]>('/api/assignees')

const stageOptions: { value: LeadStage | '', label: string }[] = [
  { value: '', label: 'All stages' },
  ...LEAD_STAGES.map(value => ({ value, label: leadStageLabel(value) })),
]

function clearFilters() {
  clearTimeout(searchTimer)
  search.value = ''
  searchTerm.value = ''
  stage.value = ''
  screening.value = 'visible'
  mine.value = false
  deleted.value = 'hide'
}

function ownerName(ownerUserId: number | null) {
  if (!ownerUserId) {
    return 'Unassigned'
  }
  return assignees.value?.find(person => person.id === ownerUserId)?.displayName || `User #${ownerUserId}`
}

// Waiting time is client-only so server and browser render the same HTML.
const nowMs = ref<number | null>(null)
onMounted(() => {
  nowMs.value = Date.now()
})

function receivedText(lead: Lead) {
  if (lead.stage === 'new' && nowMs.value !== null) {
    const waiting = leadWaitingText(lead.createdAt, nowMs.value)
    if (waiting) {
      return `Waiting ${waiting} for first response`
    }
  }
  // Dates use the browser's time zone, so they wait for mount too.
  const date = nowMs.value === null ? '' : leadDateText(lead.createdAt)
  return date ? `Received ${date}` : ''
}

// New lead drawer
watch(creating, (open) => {
  if (!open) {
    syncFilterQuery()
  }
})
const displayName = ref('')
const email = ref('')
const phone = ref('')
const reachabilityNote = ref('')
const errorMessage = ref('')
const reachabilityMissing = ref(false)
const saving = ref(false)
const reachabilityInput = ref<HTMLInputElement | null>(null)

function openCreate() {
  errorMessage.value = ''
  reachabilityMissing.value = false
  creating.value = true
}

async function create() {
  errorMessage.value = ''
  reachabilityMissing.value = false
  if (!email.value.trim() && !phone.value.trim() && !reachabilityNote.value.trim()) {
    reachabilityMissing.value = true
    errorMessage.value = 'Add an email, phone, or reachability note.'
    reachabilityInput.value?.focus()
    return
  }
  saving.value = true
  try {
    const created = await $fetch<Lead>('/api/leads', {
      method: 'POST',
      body: {
        displayName: displayName.value,
        email: email.value || undefined,
        phone: phone.value || undefined,
        reachabilityNote: reachabilityNote.value || undefined,
      },
    })
    displayName.value = ''
    email.value = ''
    phone.value = ''
    reachabilityNote.value = ''
    await refresh()
    await navigateTo(`/leads/${created.id}`)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that lead.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="space-y-5">
    <AppPageHeader
      title="Leads"
      :description="LEADS_LIST_DESCRIPTION"
    >
      <template #actions>
        <AppButton @click="openCreate">
          New lead
        </AppButton>
      </template>
    </AppPageHeader>

    <div
      class="space-y-3"
      role="search"
      aria-label="Filter leads"
    >
      <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_minmax(0,12rem)_auto] sm:items-end">
        <AppField label="Search">
          <input
            v-model="search"
            class="control"
            type="search"
            placeholder="Name, email or phone"
            maxlength="200"
          >
        </AppField>
        <AppField label="Screening">
          <select
            v-model="screening"
            class="control"
          >
            <option value="visible">
              Real and suspicious
            </option>
            <option value="real">
              Real
            </option>
            <option value="suspicious">
              Suspicious
            </option>
            <option value="spam">
              Spam
            </option>
            <option value="all">
              All, including spam
            </option>
          </select>
        </AppField>
        <AppField label="Deleted leads">
          <select
            v-model="deleted"
            class="control"
          >
            <option value="hide">
              Hide
            </option>
            <option value="only">
              Show only
            </option>
            <option value="include">
              Include
            </option>
          </select>
        </AppField>
        <label class="touch-row items-center sm:pb-0">
          <input
            v-model="mine"
            type="checkbox"
          >
          Mine
        </label>
      </div>
      <div
        role="group"
        aria-label="Stage"
        class="sales-segmented flex-wrap"
      >
        <button
          v-for="option in stageOptions"
          :key="option.value || 'all'"
          type="button"
          class="sales-segment px-3"
          :aria-pressed="stage === option.value"
          @click="stage = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <p
      v-if="error"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-l-[3px] border-red-200 bg-danger-50 px-3 py-2 text-sm text-danger-700"
    >
      <span>Could not load leads.</span>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
    </p>
    <SalesLoading
      v-else-if="pending && !leads"
      label="Loading leads"
    />
    <AppEmpty
      v-else-if="!leads?.length && filtered"
      title="No leads match these filters"
      description="Change the search or stage, or clear the filters."
    >
      <AppButton
        variant="secondary"
        @click="clearFilters"
      >
        Clear filters
      </AppButton>
    </AppEmpty>
    <AppEmpty
      v-else-if="!leads?.length"
      title="No leads yet"
      description="People who contact you through your website or inquiry form appear here. You can also add one by hand."
    >
      <AppButton @click="openCreate">
        New lead
      </AppButton>
    </AppEmpty>
    <SalesRowGroup
      v-else
      as="ul"
      title="Leads"
      :count="leads.length"
      :aria-busy="pending || undefined"
    >
      <template
        v-if="filtered"
        #actions
      >
        <AppButton
          variant="subtle"
          @click="clearFilters"
        >
          Clear filters
        </AppButton>
      </template>
      <li
        v-for="lead in leads"
        :key="lead.id"
        class="sales-row"
        data-testid="lead-row"
      >
        <div class="w-full min-w-0 space-y-1.5">
          <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <NuxtLink
              :to="`/leads/${lead.id}`"
              class="sales-row-title [overflow-wrap:anywhere] hover:underline"
            >
              {{ lead.displayName }}
            </NuxtLink>
            <AppBadge tone="brand">
              {{ leadStageLabel(lead.stage) }}
            </AppBadge>
            <AppBadge
              v-if="lead.screening !== 'real'"
              :tone="leadScreeningTone(lead.screening)"
            >
              {{ leadScreeningLabel(lead.screening) }}
            </AppBadge>
            <AppBadge
              v-if="lead.possibleDuplicateLeadId"
              tone="warning"
            >
              Possible duplicate
            </AppBadge>
            <AppBadge
              v-if="lead.deletedAt"
              tone="danger"
            >
              Deleted
            </AppBadge>
          </div>
          <p class="sales-row-meta [overflow-wrap:anywhere]">
            <span v-if="lead.jobService">{{ lead.jobService }} · </span>
            <span v-if="lead.intakeCompanyName">{{ lead.intakeCompanyName }} · </span>
            {{ ownerName(lead.ownerUserId) }}
            <span v-if="receivedText(lead)"> · {{ receivedText(lead) }}</span>
          </p>
          <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <a
              v-if="mailtoHref(lead.email)"
              :href="mailtoHref(lead.email)"
              class="inline-flex min-h-11 min-w-0 items-center text-brand-700 underline-offset-2 [overflow-wrap:anywhere] hover:underline sm:min-h-0"
              :aria-label="`Email ${lead.displayName} at ${lead.email}`"
            >{{ lead.email }}</a>
            <span
              v-else-if="lead.email"
              class="min-w-0 text-muted [overflow-wrap:anywhere]"
            >{{ lead.email }}</span>
            <a
              v-if="lead.phone"
              :href="telHref(lead.phone)"
              class="inline-flex min-h-11 items-center text-brand-700 underline-offset-2 hover:underline sm:min-h-0"
              :aria-label="`Call ${lead.displayName} at ${lead.phone}`"
            >{{ lead.phone }}</a>
            <span
              v-if="!lead.email && !lead.phone"
              class="text-muted [overflow-wrap:anywhere]"
            >{{ lead.reachabilityNote || 'No email or phone' }}</span>
          </div>
        </div>
      </li>
    </SalesRowGroup>
    <p class="text-xs text-muted">
      Leads move through these stages: {{ LEAD_STAGES.map(leadStageLabel).join(' → ') }}.
    </p>

    <SalesDrawer
      v-model:open="creating"
      title="New lead"
      description="For someone who contacted you. If you are reaching out first, start with a company."
    >
      <form
        class="grid gap-4"
        data-testid="new-lead-form"
        @submit.prevent="create"
      >
        <AppAlert v-if="errorMessage">
          {{ errorMessage }}
        </AppAlert>
        <AppField
          label="Display name"
          required
        >
          <input
            v-model="displayName"
            class="control"
            required
            maxlength="200"
            autocomplete="off"
          >
        </AppField>
        <AppField label="Email">
          <input
            v-model="email"
            class="control"
            type="email"
            maxlength="200"
            autocomplete="off"
          >
        </AppField>
        <AppField label="Phone">
          <input
            v-model="phone"
            class="control"
            type="tel"
            maxlength="80"
            autocomplete="off"
          >
        </AppField>
        <AppField
          label="Reachability note"
          hint="Required if email and phone are empty"
        >
          <input
            ref="reachabilityInput"
            v-model="reachabilityNote"
            class="control"
            :class="reachabilityMissing ? 'control-error' : ''"
            :aria-invalid="reachabilityMissing || undefined"
            maxlength="2000"
          >
        </AppField>
        <div class="form-actions flex flex-wrap justify-end gap-2">
          <AppButton
            variant="secondary"
            @click="creating = false"
          >
            Cancel
          </AppButton>
          <AppButton
            type="submit"
            :loading="saving"
          >
            Create lead
          </AppButton>
        </div>
      </form>
    </SalesDrawer>
  </section>
</template>
