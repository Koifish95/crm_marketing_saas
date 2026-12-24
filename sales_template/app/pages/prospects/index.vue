<script setup lang="ts">
import { prospectCategoryLabel } from '#shared/utils/prospect-categories'
import { prospectStatusLabel } from '#shared/utils/prospect'
import type { ReviewTouch, SendingHold } from '#shared/utils/prospect-desk'
import { focusProspectApproveConfirm, prospectApproveConfirm, selectedProspectIds, touchPlanLabel } from '~/utils/prospects-review'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales', 'prospect-desk'],
})

useHead({
  title: 'Prospects',
})

type DeskItem = {
  id: number
  name: string
  city: string | null
  state: string | null
  email: string | null
  website: string | null
  outreachStatus: string
  status: string
  why: string | null
  step: number | null
  subject: string | null
  review: { to: string | null, touches: ReviewTouch[], blockedReason: string | null } | null
  emailSourceUrl: string | null
  rejectionReason: string | null
}

type Run = {
  id: number
  stateCode: string
  status: string
  storedCount: number
  rejectedCount: number
  detail: string | null
  error: string | null
  startedAt: string | number
  finishedAt: string | number | null
}

type Desk = {
  stored: number
  rejected: number
  rejectedByReason: Record<string, number>
  states: string[]
  awaitingApproval: number
  ready: number
  sendingToday: number
  sendingCap: number
  needsYou: number
  senderPaused: boolean
  senderPausedReason: string | null
  mailboxReady: boolean
  mailboxMissing?: string[]
  capReached: boolean
  blockReason: string | null
  blockCode: string | null
  sendWindowNotice: string | null
  sending: SendingHold
  view: string
  items: DeskItem[]
  run: Run | null
  config: {
    practiceStates: string[]
    targetCategories: string[]
    fromName: string
    mailboxUsername: string
  }
}

const route = useRoute()
const view = computed(() => {
  const value = String(route.query.view ?? 'needs_you')
  return value === 'awaiting_approval' || value === 'ready' || value === 'sending' || value === 'all' ? value : 'needs_you'
})
const filterState = computed(() => String(route.query.state ?? ''))
const filterReason = computed(() => String(route.query.reason ?? ''))

const { data, error, pending, refresh } = await useFetch<Desk>('/api/prospects/desk', {
  query: computed(() => ({ view: view.value, state: filterState.value, reason: filterReason.value })),
})

const state = ref('')
const starting = ref(false)
const resuming = ref(false)
const formError = ref('')
const notice = ref('')
const run = ref<Run | null>(null)
let pollTimer: ReturnType<typeof setInterval> | undefined
const clock = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | undefined

const runIsActive = computed(() => run.value?.status === 'running')
const runElapsed = computed(() => {
  if (!run.value) {
    return ''
  }
  const start = new Date(run.value.startedAt).getTime()
  const end = run.value.finishedAt ? new Date(run.value.finishedAt).getTime() : clock.value
  const seconds = Math.max(0, Math.round((end - start) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})
const runName = computed(() => {
  if (run.value?.stateCode === 'IMPORT') {
    return 'Import'
  }
  if (run.value?.stateCode === 'RECHECK') {
    return 'Email check'
  }
  return `Search in ${run.value?.stateCode}`
})
const rechecking = ref(false)

const reviewViews = ['needs_you', 'awaiting_approval'] as const
const outreachViews = ['ready', 'sending'] as const

// Polls a running search every two seconds, also when the page is opened mid-run.
function watchRun(id: number) {
  if (pollTimer) {
    clearInterval(pollTimer)
  }
  pollTimer = setInterval(() => {
    void pollRun(id)
  }, 2000)
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      clock.value = Date.now()
    }, 1000)
  }
}

function stopWatchingRun() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = undefined
  }
  if (clockTimer) {
    clearInterval(clockTimer)
    clockTimer = undefined
  }
}

onMounted(() => {
  if (run.value?.status === 'running') {
    watchRun(run.value.id)
  }
})

watch(data, (value) => {
  if (!state.value && value?.config.practiceStates[0]) {
    state.value = value.config.practiceStates.includes('UT') ? 'UT' : value.config.practiceStates[0]
  }
  if (value?.run && !run.value) {
    run.value = value.run
  }
}, { immediate: true })

const emptyCopy = computed(() => {
  if (view.value === 'needs_you' && data.value?.senderPaused) {
    return {
      title: 'Sending is paused',
      description: data.value.senderPausedReason || 'Check the bounces, then resume sending.',
    }
  }
  if (view.value === 'all') {
    return {
      title: 'No prospects match',
      description: 'Find or import businesses, or clear the filters.',
    }
  }
  if (view.value === 'awaiting_approval') {
    return {
      title: 'Nothing is waiting for your OK',
      description: 'Find or import businesses. New ones wait here until you approve them.',
    }
  }
  if (view.value === 'ready') {
    return {
      title: 'No approved businesses are waiting',
      description: 'Approve businesses from Awaiting your OK. Approved ones wait here for the send window.',
    }
  }
  if (view.value === 'sending') {
    return {
      title: 'Nothing is in the sequence',
      description: 'Approved businesses move here when a send window and the daily cap allow a message.',
    }
  }
  const waiting = data.value?.awaitingApproval ?? 0
  return {
    title: 'Nothing needs you',
    description: waiting > 0
      ? `${waiting} ${waiting === 1 ? 'business is' : 'businesses are'} waiting for your OK. Open that list to review them. Quiet follow-ups stay in Sending.`
      : 'Replies and the sender pause show up here. Quiet follow-ups stay in Sending.',
  }
})

const viewLabel = computed(() => {
  if (view.value === 'all') {
    return 'All prospects'
  }
  if (view.value === 'awaiting_approval') {
    return 'Awaiting your OK'
  }
  if (view.value === 'ready') {
    return 'Ready'
  }
  if (view.value === 'sending') {
    return 'Sending'
  }
  return 'Needs you'
})

const queueHeading = computed(() => {
  if (view.value === 'awaiting_approval' || view.value === 'needs_you') {
    return 'Review queue'
  }
  if (view.value === 'ready' || view.value === 'sending') {
    return 'Outreach status'
  }
  return 'Stored prospects'
})

const queueDescription = computed(() => {
  if (view.value === 'awaiting_approval') {
    return 'Read all three emails for each business. Unselect any you do not want, then approve the rest in one step. Approval covers all three touches.'
  }
  if (view.value === 'needs_you') {
    return 'Replies, bounces, and the sender pause land here. Nothing is answered automatically.'
  }
  if (view.value === 'ready') {
    return 'Approved businesses waiting for the weekday send window and the daily cap.'
  }
  if (view.value === 'sending') {
    return 'Businesses already in the three-touch sequence.'
  }
  return 'Every stored business, including skipped, set-aside, and do-not-contact records.'
})

function cardClass(name: string) {
  return view.value === name
    ? 'stat-cell stat-link bg-brand-50 text-left ring-1 ring-inset ring-brand-500'
    : 'stat-cell stat-link text-left'
}

function setFilter(key: 'state' | 'reason', value: string) {
  return navigateTo({ path: '/prospects', query: { ...route.query, [key]: value || undefined } })
}

function label(value: string) {
  const text = value.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function outreachLabel(value: string) {
  const labels: Record<string, string> = {
    none: 'Not in outreach',
    awaiting_approval: 'Awaiting your OK',
    ready: 'Ready',
    queued: 'Queued',
    active: 'Sending',
    needs_you: 'Needs you',
    bounced: 'Bounced',
    stopped: 'Stopped',
    paused: 'Paused',
    rejected: 'Set aside',
  }
  return labels[value] || label(value)
}

function selectView(next: string) {
  return navigateTo({ path: '/prospects', query: next === 'needs_you' ? {} : { view: next } })
}

async function pollRun(id: number) {
  const current = await $fetch<Run>(`/api/prospects/runs/${id}`)
  run.value = current
  if (current.status === 'running') {
    return
  }
  stopWatchingRun()
  await refresh()
}

// Looks the set-aside businesses up again: homepage and contact page.
async function recheck() {
  formError.value = ''
  rechecking.value = true
  try {
    const created = await $fetch<Run>('/api/prospects/recheck', { method: 'POST' })
    run.value = created
    clock.value = Date.now()
    watchRun(created.id)
    await pollRun(created.id)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'The email check did not start.'
  } finally {
    rechecking.value = false
  }
}

async function discover() {
  formError.value = ''
  starting.value = true
  try {
    const created = await $fetch<Run>('/api/prospects/discover', {
      method: 'POST',
      body: { state: state.value },
    })
    run.value = created
    clock.value = Date.now()
    watchRun(created.id)
    await pollRun(created.id)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Discovery did not start.'
  } finally {
    starting.value = false
  }
}

const acting = ref(false)
const confirmingApprove = ref(false)
// Rows the owner unselected. Everything else that can be approved is selected.
const unselected = ref(new Set<number>())
const selectedIds = computed(() => view.value === 'awaiting_approval' ? selectedProspectIds(data.value?.items ?? [], unselected.value) : [])
const blockedCount = computed(() => data.value?.items.filter(item => item.review?.blockedReason).length ?? 0)

function toggleSelected(id: number) {
  const next = new Set(unselected.value)
  if (!next.delete(id)) {
    next.add(id)
  }
  unselected.value = next
}

function businesses(count: number) {
  return `${count} ${count === 1 ? 'business' : 'businesses'}`
}

function errorMessage(caught: unknown, fallback: string) {
  const err = caught as { data?: { message?: string } }
  return err.data?.message || fallback
}

// First click and Cancel only show or hide the confirm step; "Yes, approve" sends.
const {
  begin: beginApprove,
  cancel: cancelApprove,
} = prospectApproveConfirm(confirmingApprove, { afterRender: nextTick, focusConfirm: () => focusProspectApproveConfirm() })

// The confirm names a count. If the selection or the list changes under it, ask again.
watch(() => selectedIds.value.join(','), cancelApprove)

async function approve(ids: number[]) {
  formError.value = ''
  notice.value = ''
  acting.value = true
  try {
    const result = await $fetch<{ approved: number[], skipped: number[] }>('/api/prospects/approve', {
      method: 'POST',
      body: { ids },
    })
    notice.value = `Approved ${businesses(result.approved.length)}. All three touches are cleared to send.${result.skipped.length ? ` ${businesses(result.skipped.length)} could not be approved.` : ''}`
    cancelApprove()
    await refresh()
  } catch (caught: unknown) {
    formError.value = errorMessage(caught, 'Nothing was approved.')
  } finally {
    acting.value = false
  }
}

async function act(id: number, action: 'skip' | 'do-not-contact') {
  formError.value = ''
  notice.value = ''
  acting.value = true
  try {
    await $fetch(`/api/prospects/${id}/${action}`, { method: 'POST' })
    notice.value = action === 'skip' ? 'Skipped. Nothing will be sent.' : 'Marked do not contact. Nothing will be sent.'
    cancelApprove()
    await refresh()
  } catch (caught: unknown) {
    formError.value = errorMessage(caught, 'That action failed.')
  } finally {
    acting.value = false
  }
}

async function sendingStarted() {
  notice.value = 'Sending started. Approved businesses are emailed inside the send window, up to the daily cap.'
  await refresh()
}

async function resume() {
  formError.value = ''
  resuming.value = true
  try {
    await $fetch('/api/prospects/resume', { method: 'POST' })
    await refresh()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Sending stayed paused.'
  } finally {
    resuming.value = false
  }
}

onBeforeUnmount(stopWatchingRun)
</script>

<template>
  <section class="min-w-0 space-y-6">
    <div class="space-y-3">
      <AppPageHeader
        title="Prospects"
        description="Review stored businesses before anyone is emailed. Discovery and import only add records. Outreach waits for your OK, suppression, pauses, and the daily cap."
      >
        <template #actions>
          <NuxtLink
            class="btn btn-primary"
            to="/prospects/import"
          >
            Add or import
          </NuxtLink>
          <NuxtLink
            class="btn btn-secondary"
            to="/settings/prospects"
          >
            Desk settings
          </NuxtLink>
        </template>
      </AppPageHeader>
      <AppAlert v-if="error || formError">
        {{ formError || 'Could not load the prospect desk.' }}
      </AppAlert>
      <AppButton
        v-if="error && !formError"
        class="mt-1"
        type="button"
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
      <AppAlert
        v-if="notice"
        tone="success"
      >
        {{ notice }}
      </AppAlert>
    </div>

    <section
      class="space-y-3"
      aria-labelledby="prospect-outreach-status"
    >
      <div>
        <h2
          id="prospect-outreach-status"
          class="font-display text-lg font-semibold text-ink"
        >
          Outreach status
        </h2>
        <p class="mt-1 text-sm text-muted">
          Sending stays behind mailbox, pause, weekday window, and daily-cap gates. Resume only after you have checked the bounces.
        </p>
      </div>
      <AppAlert
        v-if="data?.senderPaused"
        tone="warning"
      >
        Sending is paused. {{ data.senderPausedReason || 'Resume when you have checked the bounces.' }}
        <AppButton
          class="ml-3"
          type="button"
          variant="secondary"
          :loading="resuming"
          @click="resume"
        >
          Resume sending
        </AppButton>
      </AppAlert>
      <AppAlert
        v-else-if="data && !data.mailboxReady"
        tone="info"
      >
        Nothing sends yet. Still needed in Desk settings: {{ (data.mailboxMissing?.length ? data.mailboxMissing : ['the mailbox connection and postal address']).join(', ') }}.
        <NuxtLink
          to="/settings/prospects"
          class="font-medium underline"
        >Open Desk settings</NuxtLink>
      </AppAlert>
      <ProspectStartSending
        v-else-if="data?.sending.held"
        :hold="data.sending"
        @started="sendingStarted"
      />
      <AppAlert v-else-if="data?.capReached">
        Today's cap of {{ data.sendingCap }} is reached. Approved businesses stay in the backlog.
      </AppAlert>
      <AppAlert v-else-if="data?.blockCode && data.blockCode !== 'outside_window'">
        {{ data.blockReason }}
      </AppAlert>
      <AppAlert
        v-else-if="data?.sendWindowNotice"
        tone="info"
      >
        {{ data.sendWindowNotice }}
      </AppAlert>
      <div class="stat-grid grid-cols-2 lg:!grid-cols-5">
        <button
          type="button"
          :class="cardClass('needs_you')"
          :aria-pressed="view === 'needs_you'"
          @click="selectView('needs_you')"
        >
          <p class="text-sm text-muted">
            Needs you
          </p>
          <p class="text-2xl tabular-nums">
            {{ data?.needsYou ?? '—' }}
          </p>
        </button>
        <button
          type="button"
          :class="cardClass('awaiting_approval')"
          :aria-pressed="view === 'awaiting_approval'"
          @click="selectView('awaiting_approval')"
        >
          <p class="text-sm text-muted">
            Awaiting your OK
          </p>
          <p class="text-2xl tabular-nums">
            {{ data?.awaitingApproval ?? '—' }}
          </p>
        </button>
        <button
          type="button"
          :class="cardClass('ready')"
          :aria-pressed="view === 'ready'"
          @click="selectView('ready')"
        >
          <p class="text-sm text-muted">
            Ready
          </p>
          <p class="text-2xl tabular-nums">
            {{ data?.ready ?? '—' }}
          </p>
        </button>
        <button
          type="button"
          :class="cardClass('sending')"
          :aria-pressed="view === 'sending'"
          @click="selectView('sending')"
        >
          <p class="text-sm text-muted">
            Sending today
          </p>
          <p class="text-2xl tabular-nums">
            {{ data ? `${data.sendingToday} / ${data.sendingCap}` : '—' }}
          </p>
        </button>
        <button
          type="button"
          :class="[cardClass('all'), 'col-span-2 lg:col-span-1']"
          :aria-pressed="view === 'all'"
          @click="selectView('all')"
        >
          <p class="text-sm text-muted">
            All prospects
          </p>
          <p class="text-2xl tabular-nums">
            {{ data?.stored ?? '—' }}
          </p>
        </button>
      </div>
      <p class="text-xs text-muted">
        Review: Needs you and Awaiting your OK. Outreach: Ready and Sending today. Stored: All prospects.
      </p>
    </section>

    <section
      class="space-y-3"
      aria-labelledby="prospect-review-queue"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2
            id="prospect-review-queue"
            class="font-display text-lg font-semibold text-ink"
          >
            {{ queueHeading }}
          </h2>
          <p class="mt-1 text-sm text-muted">
            {{ queueDescription }}
          </p>
        </div>
        <div
          role="group"
          aria-label="Prospect lists"
          class="sales-segmented flex-wrap"
        >
          <button
            v-for="name in reviewViews"
            :key="name"
            type="button"
            class="sales-segment px-3"
            :aria-pressed="view === name"
            @click="selectView(name)"
          >
            {{ name === 'needs_you' ? 'Needs you' : 'Awaiting your OK' }}
          </button>
          <button
            v-for="name in outreachViews"
            :key="name"
            type="button"
            class="sales-segment px-3"
            :aria-pressed="view === name"
            @click="selectView(name)"
          >
            {{ name === 'ready' ? 'Ready' : 'Sending' }}
          </button>
          <button
            type="button"
            class="sales-segment px-3"
            :aria-pressed="view === 'all'"
            @click="selectView('all')"
          >
            All
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm text-muted">
          Showing {{ viewLabel }}
        </p>
        <div
          v-if="view === 'all' && data"
          class="flex min-w-0 flex-wrap gap-3"
        >
          <select
            class="control max-w-full"
            aria-label="Filter by state"
            :value="filterState"
            @change="setFilter('state', ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Any state
            </option>
            <option
              v-for="option in data.states"
              :key="option"
              :value="option"
            >
              {{ label(option) }}
            </option>
          </select>
          <select
            class="control max-w-full"
            aria-label="Filter by reason"
            :value="filterReason"
            @change="setFilter('reason', ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Any reason
            </option>
            <option
              v-for="(count, option) in data.rejectedByReason"
              :key="option"
              :value="option"
            >
              {{ label(option) }} ({{ count }})
            </option>
          </select>
        </div>
      </div>
      <SalesLoading
        v-if="pending && !data"
        label="Loading prospects"
      />
      <AppEmpty
        v-else-if="data && !data.items.length"
        :title="emptyCopy.title"
        :description="emptyCopy.description"
      >
        <div class="flex flex-wrap justify-center gap-2">
          <NuxtLink
            v-if="view === 'awaiting_approval' || view === 'all'"
            class="btn btn-primary"
            to="/prospects/import"
          >
            Add or import
          </NuxtLink>
          <AppButton
            v-if="(data.awaitingApproval ?? 0) > 0 && view === 'needs_you'"
            type="button"
            variant="secondary"
            @click="selectView('awaiting_approval')"
          >
            Open Awaiting your OK
          </AppButton>
        </div>
      </AppEmpty>
      <SalesRowGroup
        v-else-if="data"
        as="ul"
        :title="viewLabel"
        :count="data.items.length"
        :aria-busy="pending || undefined"
      >
        <li
          v-for="item in data.items"
          :key="item.id"
          class="sales-row"
          data-testid="prospect-row"
        >
          <div class="w-full min-w-0 space-y-2">
            <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <NuxtLink
                :to="`/prospects/${item.id}`"
                class="sales-row-title [overflow-wrap:anywhere] hover:underline"
              >
                {{ item.name }}
              </NuxtLink>
              <AppBadge tone="brand">
                {{ outreachLabel(item.outreachStatus) }}
              </AppBadge>
              <AppBadge
                v-if="item.status && item.status !== 'new' && item.status !== 'review'"
                :tone="item.status === 'do_not_contact' ? 'danger' : 'muted'"
              >
                {{ prospectStatusLabel(item.status) }}
              </AppBadge>
            </div>
            <p class="sales-row-meta [overflow-wrap:anywhere]">
              {{ [item.city, item.state].filter(Boolean).join(', ') || 'No place' }}
              <span v-if="item.step">
                · Touch {{ item.step }}
              </span>
              <span v-if="item.why">
                · {{ item.why }}
              </span>
              <span v-if="view === 'all' && item.rejectionReason">
                · {{ label(item.rejectionReason) }}
              </span>
            </p>
            <p
              v-if="!item.review"
              class="sales-row-meta [overflow-wrap:anywhere]"
            >
              {{ item.email || item.website || 'No public contact yet' }}
              <template v-if="item.email && item.emailSourceUrl">
                · found at {{ item.emailSourceUrl }}
              </template>
            </p>
            <template v-if="item.review">
              <p
                v-if="item.review.blockedReason"
                class="rounded-sm bg-warning-50 px-3 py-2 text-sm text-warning-800 [overflow-wrap:anywhere]"
                data-testid="prospect-blocked"
              >
                <strong>Blocked.</strong> {{ item.review.blockedReason }}
              </p>
              <label
                v-else
                class="touch-row"
              >
                <input
                  type="checkbox"
                  :checked="!unselected.has(item.id)"
                  :disabled="acting"
                  :aria-label="`Approve ${item.name}`"
                  data-testid="prospect-select"
                  @change="toggleSelected(item.id)"
                >
                <span class="font-medium text-ink">{{ unselected.has(item.id) ? 'Not selected' : 'Selected to approve' }}</span>
              </label>
              <dl class="space-y-1 text-sm [overflow-wrap:anywhere]">
                <div>
                  <dt class="inline text-muted">
                    To:
                  </dt>
                  <dd class="inline">
                    {{ item.review.to || 'No email' }}
                  </dd>
                </div>
                <div>
                  <dt class="inline text-muted">
                    Found on:
                  </dt>
                  <dd class="inline">
                    {{ item.emailSourceUrl || 'No page saved (added or imported by hand)' }}
                  </dd>
                </div>
                <div>
                  <dt class="inline text-muted">
                    From:
                  </dt>
                  <dd class="inline">
                    {{ data.config.fromName }} &lt;{{ data.config.mailboxUsername || 'no mailbox set yet' }}&gt;
                  </dd>
                </div>
              </dl>
              <div
                v-for="touch in item.review.touches"
                :key="touch.step"
                class="rounded-sm bg-canvas px-3 py-2 text-sm"
                data-testid="prospect-touch"
              >
                <p class="text-xs text-muted">
                  {{ touchPlanLabel(touch) }}
                </p>
                <p class="mt-1 font-medium text-ink [overflow-wrap:anywhere]">
                  Subject: {{ touch.subject }}
                </p>
                <!-- eslint-disable-next-line vue/singleline-html-element-content-newline -->
                <p class="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{{ touch.body }}</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <AppButton
                  type="button"
                  variant="secondary"
                  :disabled="acting"
                  @click="act(item.id, 'skip')"
                >
                  Skip
                </AppButton>
                <AppButton
                  type="button"
                  variant="secondary"
                  :disabled="acting"
                  @click="act(item.id, 'do-not-contact')"
                >
                  Do not contact
                </AppButton>
              </div>
            </template>
          </div>
        </li>
      </SalesRowGroup>
      <div
        v-if="view === 'awaiting_approval' && data?.items.length"
        class="sticky bottom-0 z-10 border-t border-line bg-paper px-4 py-3 shadow-lg"
        data-testid="prospect-approve-bar"
      >
        <template v-if="confirmingApprove">
          <p class="text-sm font-medium text-ink">
            Approve {{ businesses(selectedIds.length) }}? Each one gets all three touches without asking again.
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <AppButton
              type="button"
              data-testid="prospect-approve-confirm"
              :loading="acting"
              @click="approve(selectedIds)"
            >
              Yes, approve {{ selectedIds.length }}
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              :disabled="acting"
              @click="cancelApprove"
            >
              Cancel
            </AppButton>
          </div>
        </template>
        <div
          v-else
          class="flex flex-wrap items-center justify-between gap-2"
        >
          <p class="text-sm text-muted">
            {{ selectedIds.length }} of {{ data.items.length }} selected<template v-if="blockedCount">
              · {{ blockedCount }} blocked
            </template>
          </p>
          <AppButton
            type="button"
            :disabled="!selectedIds.length || acting"
            @click="beginApprove"
          >
            Approve selected ({{ selectedIds.length }})
          </AppButton>
        </div>
      </div>
    </section>

    <section
      aria-labelledby="prospect-discovery"
    >
      <AppPanel title="Find businesses on the map">
        <p
          id="prospect-discovery"
          class="mb-3 text-sm text-muted"
        >
          Discovery stores candidates for review. It never sends mail. Coverage is thin for home-based trades; import a list for those.
        </p>
        <form
          class="grid gap-4 sm:grid-cols-2"
          @submit.prevent="discover"
        >
          <AppField label="State">
            <select
              v-model="state"
              class="control"
            >
              <option
                v-for="code in data?.config.practiceStates ?? []"
                :key="code"
                :value="code"
              >
                {{ code }}
              </option>
            </select>
          </AppField>
          <div class="sm:col-span-2 form-actions">
            <AppButton
              type="submit"
              :loading="starting || runIsActive"
            >
              {{ runIsActive ? 'Working…' : 'Find businesses' }}
            </AppButton>
            <AppButton
              v-if="(data?.rejected ?? 0) > 0"
              variant="secondary"
              :loading="rechecking"
              :disabled="runIsActive"
              @click="recheck"
            >
              Look for emails again
            </AppButton>
          </div>
        </form>
        <p class="mt-3 text-sm text-muted [overflow-wrap:anywhere]">
          Searches OpenStreetMap for: {{ (data?.config.targetCategories ?? []).map(prospectCategoryLabel).join(', ') }}.
          Change the list in Desk settings. Coverage is thin for home-based trades; import a list for those.
          Look for emails again re-reads the websites of set-aside businesses, contact pages included.
        </p>
        <div
          v-if="run && runIsActive"
          class="mt-3 flex items-start gap-3 rounded-md bg-brand-50 px-3 py-2 text-sm text-navy-800"
          role="status"
          aria-live="polite"
        >
          <span
            class="mt-0.5 inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent"
            aria-hidden="true"
          />
          <div class="min-w-0 [overflow-wrap:anywhere]">
            <p class="font-medium">
              {{ runName }} is running · {{ runElapsed }}
            </p>
            <p>{{ run.detail || 'Starting…' }}</p>
            <p class="mt-1 text-muted">
              <template v-if="run.stateCode !== 'RECHECK'">
                So far: {{ run.storedCount }} ready for your OK, {{ run.rejectedCount }} set aside.
              </template>
              You can leave this page; it keeps going.
            </p>
          </div>
        </div>
        <AppAlert
          v-else-if="run && run.status === 'failed'"
          class="mt-3"
        >
          {{ runName }} stopped after {{ runElapsed }}. {{ run.error }}
        </AppAlert>
        <AppAlert
          v-else-if="run"
          tone="success"
          class="mt-3"
        >
          <template v-if="run.stateCode === 'RECHECK'">
            {{ runName }} finished in {{ runElapsed }}: {{ run.storedCount }} now ready for your OK, {{ run.rejectedCount }} still without a usable email.
          </template>
          <template v-else>
            {{ runName }} finished in {{ runElapsed }}: {{ run.storedCount }} ready for your OK, {{ run.rejectedCount }} set aside (no email found, or not a fit).
          </template>
          <span v-if="run.detail">{{ run.detail }}.</span>
        </AppAlert>
        <p class="mt-3 text-sm">
          <NuxtLink
            class="font-medium underline"
            to="/prospects/import"
          >
            Add or import a list
          </NuxtLink>
        </p>
      </AppPanel>
    </section>
  </section>
</template>
