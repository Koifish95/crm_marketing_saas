<script setup lang="ts">
import {
  ACTIVE_OPPORTUNITY_STAGES,
  ACTIVITY_TYPES,
  LOSS_REASONS,
  activityOutcomeLabel,
  activityTypeLabel,
  isTerminalOpportunityStage,
  lossReasonLabel,
  opportunityStageLabel,
  type OpportunityStage,
} from '#shared/utils/pipeline'
import { formatUsdFromCents, formatUsdGrouped } from '#shared/utils/money'
import { proposalStatusDisplay } from '#shared/utils/proposals'
import { utcNowMs } from '#shared/utils/time'
import { opportunityDueLabel } from '~/utils/opportunity-desk'
import {
  OPPORTUNITY_WORKSPACE_SECTIONS,
  completionToggle,
  formAfterSave,
  formDiffers,
  opportunityCloseRequest,
  opportunityNextAction,
  opportunityOwnerOptions,
  opportunityStatusLine,
  opportunityWorkspaceTargetFromHash,
  openActivitiesByDue,
  ownerPatchValue,
  shouldSyncForm,
  type CompletionEntryPoint,
  type OpportunityWorkspaceSection,
} from '~/utils/opportunity-workspace'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

type Company = { id: number, name: string }
type Contact = { id: number, accountId: number, firstName: string, lastName: string, title: string | null, email: string | null, phone: string | null }
type Assignee = { id: number, displayName: string }
type Opportunity = {
  id: number
  accountId: number
  primaryContactId: number | null
  sourceLeadId: number | null
  name: string
  amountCents: number | null
  mrrCents: number | null
  stage: OpportunityStage
  ownerUserId: number | null
  lossReason: string | null
  lossNotes: string | null
  notes: string | null
  sourceId: number | null
  campaignId: number | null
  sourceDetail: string | null
  sourceName: string | null
  campaignName: string | null
  capturedSourceName: string | null
  capturedCampaignName: string | null
  capturedTrackingLinkLabel: string | null
  wonAt: string | Date | null
  lostAt: string | Date | null
  /** Read from the source lead on every load. Null without a source lead. */
  sourceLead: {
    id: number
    websiteMessage: string | null
    jobService: string | null
    jobAddress: string | null
    jobZip: string | null
    jobTimeline: string | null
  } | null
}
type Line = {
  id: number
  description: string
  quantity: number
  pricingType: string
  unitPriceCents: number
  oneTimeCents: number
  mrrCents: number
  offerId: number | null
}
type Offer = { id: number, name: string, pricingType: string, defaultUnitPriceCents: number, active: boolean }
type Source = { id: number, name: string }
type Campaign = { id: number, name: string }
type Activity = {
  id: number
  description: string
  status: string
  type: string
  outcome: string | null
  dueAt: string | Date | null
  notes: string | null
}
type ProposalRevision = {
  id: number
  revision: number
  status: string
  title: string
  intro: string | null
  terms: string | null
  notes: string | null
  validThrough: string | null
  sentAt: string | Date | null
  recipientContactId: number | null
  signedPdfPath: string | null
  signedPdfOriginalName: string | null
  amountCents: number
  mrrCents: number
}
type ProposalBundle = {
  proposal: { id: number, proposalNumber: string }
  current: ProposalRevision
  revisions: ProposalRevision[]
  pastValidThrough: boolean
  label: string
}
type ServeHandoff = {
  companyName: string
  opportunityName: string
  oneTimeCents: number
  mrrCents: number
  primaryContact: { name: string, email: string | null, phone: string | null } | null
  lines: Array<{ description: string, pricingType: string, unitPriceCents: number }>
  nextSteps: string[]
}

const { data: companies } = await useFetch<Company[]>('/api/companies')
const { data: assignees } = await useFetch<Assignee[]>('/api/assignees')
const { data: sources } = await useFetch<Source[]>('/api/sources')
const { data: campaigns } = await useFetch<Campaign[]>('/api/campaigns')
const { data: offers } = await useFetch<Offer[]>('/api/offers', { query: { active: 'true' } })
const { data: opportunity, error, pending, refresh } = await useFetch<Opportunity>(() => `/api/opportunities/${id.value}`)
const { data: lines, error: linesError, refresh: refreshLines } = await useFetch<Line[]>(() => `/api/opportunities/${id.value}/lines`)
const { data: contacts } = await useFetch<Contact[]>('/api/contacts', {
  query: computed(() => ({ accountId: opportunity.value ? String(opportunity.value.accountId) : undefined })),
})
const { data: activities, error: activitiesError, refresh: refreshActivities } = await useFetch<Activity[]>('/api/activities', {
  query: computed(() => ({ opportunityId: String(id.value) })),
})
const { data: proposalBundle, error: proposalError, pending: proposalPending, refresh: refreshProposal } = await useFetch<ProposalBundle | null>(() => `/api/opportunities/${id.value}/proposal`)
const { data: handoff, refresh: refreshHandoff } = await useFetch<ServeHandoff>(() => `/api/opportunities/${id.value}/handoff`)

useHead({
  title: computed(() => opportunity.value?.name || 'Opportunity'),
})

const name = ref('')
const notes = ref('')
const primaryContactId = ref('')
const ownerUserId = ref('')
const sourceId = ref('')
const campaignId = ref('')
const sourceDetail = ref('')
const lossReason = ref('budget')
const lossNotes = ref('')
const activityDescription = ref('')
const activityType = ref('call')
const activityDue = ref('')
const completingId = ref<number | null>(null)
const completingFrom = ref<CompletionEntryPoint>('list')
const cancelOpenOnClose = ref(true)
const confirmClose = ref<'won' | 'lost' | null>(null)
const confirmEl = ref<HTMLElement | null>(null)
const activityInput = ref<HTMLInputElement | null>(null)
const saving = ref(false)
const notice = ref('')
const editingDetails = ref(false)
const showLost = ref(false)
const formError = ref('')
// Set only by a details/stage save. Lost reason and notes are never force-synced
// by that save: the PATCH does not send them, so typed Lost input must survive.
let forceDetailsSync = false
// What the running details save sent. Text typed after it was sent is kept.
let sentDetails: ReturnType<typeof detailsForm> | null = null

function detailsFrom(value: Opportunity) {
  return {
    name: value.name,
    notes: value.notes || '',
    primaryContactId: value.primaryContactId ? String(value.primaryContactId) : '',
    ownerUserId: value.ownerUserId ? String(value.ownerUserId) : '',
    sourceId: value.sourceId ? String(value.sourceId) : '',
    campaignId: value.campaignId ? String(value.campaignId) : '',
    sourceDetail: value.sourceDetail || '',
  }
}

function detailsForm() {
  return {
    name: name.value,
    notes: notes.value,
    primaryContactId: primaryContactId.value,
    ownerUserId: ownerUserId.value,
    sourceId: sourceId.value,
    campaignId: campaignId.value,
    sourceDetail: sourceDetail.value,
  }
}

function lossFrom(value: Opportunity) {
  return { lossReason: value.lossReason || 'budget', lossNotes: value.lossNotes || '' }
}

/** A refresh (after a line, task or proposal change) never overwrites edits the person has not saved. */
watch(opportunity, (value, previous) => {
  if (!value) {
    return
  }
  const detailsDirtyBefore = previous ? formDiffers(detailsFrom(previous), detailsForm()) : false
  if (shouldSyncForm({ previousId: previous?.id, nextId: value.id, dirty: detailsDirtyBefore, force: forceDetailsSync })) {
    const form = forceDetailsSync && previous?.id === value.id
      ? formAfterSave({ sent: sentDetails, current: detailsForm(), saved: detailsFrom(value) })
      : detailsFrom(value)
    name.value = form.name
    notes.value = form.notes
    primaryContactId.value = form.primaryContactId
    ownerUserId.value = form.ownerUserId
    sourceId.value = form.sourceId
    campaignId.value = form.campaignId
    sourceDetail.value = form.sourceDetail
  }
  const lossDirtyBefore = previous ? formDiffers(lossFrom(previous), { lossReason: lossReason.value, lossNotes: lossNotes.value }) : false
  if (shouldSyncForm({ previousId: previous?.id, nextId: value.id, dirty: lossDirtyBefore })) {
    lossReason.value = lossFrom(value).lossReason
    lossNotes.value = lossFrom(value).lossNotes
  }
  forceDetailsSync = false
}, { immediate: true })

const detailsDirty = computed(() => opportunity.value ? formDiffers(detailsFrom(opportunity.value), detailsForm()) : false)

// A different opportunity (same page, new id) starts with clean task and close state.
watch(id, () => {
  activityDescription.value = ''
  activityType.value = 'call'
  activityDue.value = ''
  completingId.value = null
  cancelOpenOnClose.value = true
  confirmClose.value = null
  editingDetails.value = false
  showLost.value = false
  notice.value = ''
  formError.value = ''
})

const terminal = computed(() => opportunity.value ? isTerminalOpportunityStage(opportunity.value.stage) : false)
const opportunityHeaderStatus = computed(() => opportunityStatusLine(opportunity.value?.stage))
const openActivities = computed(() => openActivitiesByDue(activities.value))
/** Open task count, or null when activities failed to load (unknown, not zero). */
const openCount = computed(() => activitiesError.value ? null : openActivities.value.length)
const doneActivities = computed(() => (activities.value || []).filter(row => row.status !== 'open'))
const nowMs = ref(utcNowMs())
const nextAction = computed(() => opportunity.value
  ? opportunityNextAction({
      stage: opportunity.value.stage,
      lossReason: opportunity.value.lossReason,
      activities: activities.value,
      activitiesFailed: Boolean(activitiesError.value),
      heldId: completingFrom.value === 'next' ? completingId.value : null,
      nowMs: nowMs.value,
    })
  : null)
const closeRequest = computed(() => opportunityCloseRequest(confirmClose.value ?? 'won', openCount.value))

const sectionMeta = computed<Record<OpportunityWorkspaceSection, string>>(() => ({
  summary: '',
  lines: String(lines.value?.length ?? 0),
  proposal: proposalError.value
    ? 'Unavailable'
    : proposalBundle.value
      ? proposalStatusDisplay(proposalBundle.value.current.status, proposalBundle.value.current.sentAt)
      : proposalBundle.value === null ? 'None' : '',
  activities: activitiesError.value ? 'Unavailable' : openActivities.value.length ? `${openActivities.value.length} open` : '',
  history: '',
}))

function companyName() {
  return companies.value?.find(row => row.id === opportunity.value?.accountId)?.name
}

const primaryContact = computed(() => contacts.value?.find(row => row.id === opportunity.value?.primaryContactId) ?? null)
const ownerOptions = computed(() => opportunityOwnerOptions(assignees.value, opportunity.value?.ownerUserId))
const ownerName = computed(() => ownerOptions.value.find(row => row.id === opportunity.value?.ownerUserId)?.label ?? null)

function contactLabel(contact: Contact) {
  return `${contact.firstName} ${contact.lastName}`.trim() || 'Unnamed contact'
}

function focusSection(section: string) {
  nextTick(() => {
    document.getElementById(section)?.focus({ preventScroll: true })
  })
}

onMounted(() => {
  nowMs.value = utcNowMs()
  const target = opportunityWorkspaceTargetFromHash(route.hash)
  if (target) {
    document.getElementById(target)?.scrollIntoView()
    focusSection(target)
  }
})

async function save(nextStage?: 'working' | 'proposal_quote' | 'decision') {
  formError.value = ''
  notice.value = ''
  saving.value = true
  sentDetails = detailsForm()
  try {
    await $fetch(`/api/opportunities/${id.value}`, {
      method: 'PATCH',
      body: {
        name: name.value,
        notes: notes.value,
        stage: nextStage,
        primaryContactId: primaryContactId.value ? Number(primaryContactId.value) : null,
        ownerUserId: ownerPatchValue(opportunity.value?.ownerUserId, ownerUserId.value),
        sourceId: sourceId.value ? Number(sourceId.value) : null,
        campaignId: campaignId.value ? Number(campaignId.value) : null,
        sourceDetail: sourceDetail.value || null,
      },
    })
    forceDetailsSync = true
    await refresh()
    notice.value = nextStage ? `Moved to ${opportunityStageLabel(nextStage)}.` : 'Saved.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not save.'
  } finally {
    forceDetailsSync = false
    sentDetails = null
    saving.value = false
  }
}

async function askClose(kind: 'won' | 'lost') {
  confirmClose.value = kind
  await nextTick()
  confirmEl.value?.focus()
}

async function requestWon() {
  if (opportunityCloseRequest('won', openCount.value).confirm) {
    await askClose('won')
    return
  }
  await markWon()
}

async function requestLost() {
  if (opportunityCloseRequest('lost', openCount.value).confirm) {
    await askClose('lost')
    return
  }
  await markLost()
}

async function markWon() {
  formError.value = ''
  saving.value = true
  try {
    await $fetch(`/api/opportunities/${id.value}/won`, {
      method: 'POST',
      body: { cancelOpenActivities: cancelOpenOnClose.value },
    })
    confirmClose.value = null
    await refresh()
    await refreshActivities()
    await refreshHandoff()
    notice.value = 'Marked Won. Next: follow the steps below to get the customer started.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not mark Won.'
  } finally {
    saving.value = false
  }
}

async function markLost() {
  formError.value = ''
  saving.value = true
  try {
    await $fetch(`/api/opportunities/${id.value}/lost`, {
      method: 'POST',
      body: {
        lossReason: lossReason.value,
        lossNotes: lossNotes.value || undefined,
        cancelOpenActivities: cancelOpenOnClose.value,
      },
    })
    confirmClose.value = null
    await refresh()
    await refreshActivities()
    notice.value = 'Marked Lost.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not mark Lost.'
  } finally {
    saving.value = false
  }
}

async function reopen() {
  formError.value = ''
  saving.value = true
  try {
    await $fetch(`/api/opportunities/${id.value}/reopen`, { method: 'POST' })
    await refresh()
    notice.value = 'Reopened to Decision.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not reopen.'
  } finally {
    saving.value = false
  }
}

async function addActivity() {
  formError.value = ''
  try {
    await $fetch('/api/activities', {
      method: 'POST',
      body: {
        opportunityId: id.value,
        description: activityDescription.value,
        type: activityType.value,
        dueAt: activityDue.value ? new Date(activityDue.value).getTime() : undefined,
      },
    })
    activityDescription.value = ''
    activityDue.value = ''
    await refreshActivities()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not add activity.'
  }
}

function toggleComplete(activity: Activity, from: CompletionEntryPoint) {
  const step = completionToggle({ completingId: completingId.value, completingFrom: completingFrom.value }, activity.id, from)
  if (step === 'close') {
    completingId.value = null
    return
  }
  if (step === 'focus') {
    // The form is already open at the other entry point: keep it (and what was typed) and move focus there.
    nextTick(() => {
      const form = document.getElementById(`complete-activity-${activity.id}`)
      form?.scrollIntoView({ block: 'nearest' })
      form?.querySelector<HTMLElement>('select, textarea, input')?.focus()
    })
    return
  }
  completingFrom.value = from
  completingId.value = activity.id
}

function startNextAction() {
  activityInput.value?.focus()
}

async function completeActivity(activity: Activity, payload: {
  outcome?: string
  notes: string
  next?: { type: string, description: string, dueAt: number }
}) {
  formError.value = ''
  try {
    await $fetch(`/api/activities/${activity.id}`, {
      method: 'PATCH',
      body: {
        completed: true,
        outcome: payload.outcome,
        notes: payload.notes || undefined,
        nextActivity: payload.next,
      },
    })
    completingId.value = null
    await refreshActivities()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not complete that activity.'
  }
}

async function onLinesChanged() {
  await refreshLines()
  await refresh()
  await refreshProposal()
}

function showError(message: string) {
  notice.value = ''
  formError.value = message
}

function showNotice(message: string) {
  formError.value = ''
  notice.value = message
}

function when(value: string | Date | null) {
  return value ? new Date(value).toLocaleString() : 'No due date'
}
</script>

<template>
  <AppRecordWorkspace>
    <template #header>
      <div class="opp-hero">
        <div class="min-w-0">
          <p class="record-kind">
            Opportunity
          </p>
          <h1 class="record-identity-name [overflow-wrap:anywhere]">
            {{ opportunity?.name || 'Opportunity' }}
          </h1>
          <div
            v-if="opportunity"
            class="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
          >
            <p
              v-if="opportunityHeaderStatus"
              class="record-status mt-0"
            >
              {{ opportunityHeaderStatus }}
            </p>
            <NuxtLink
              :to="`/companies/${opportunity.accountId}`"
              class="min-w-0 text-sm font-medium text-ink underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {{ companyName() || 'Company' }}
            </NuxtLink>
          </div>
          <dl
            v-if="opportunity"
            class="opp-money mt-4"
          >
            <div>
              <dt>One-time</dt>
              <dd>{{ formatUsdGrouped(opportunity.amountCents ?? 0) }}</dd>
            </div>
            <div>
              <dt>Recurring</dt>
              <dd>{{ formatUsdGrouped(opportunity.mrrCents ?? 0) }}/mo</dd>
            </div>
          </dl>
          <p
            v-if="opportunity"
            class="sr-only"
          >
            {{ formatUsdFromCents(opportunity.amountCents ?? 0) }} one-time, {{ formatUsdFromCents(opportunity.mrrCents ?? 0) }} per month.
          </p>
        </div>
        <section
          v-if="opportunity && nextAction"
          class="opp-next"
          aria-labelledby="opp-next-title"
        >
          <h2
            id="opp-next-title"
            class="opp-label"
          >
            Next action
          </h2>
          <template v-if="nextAction.kind === 'task'">
            <p class="mt-1 font-semibold text-ink [overflow-wrap:anywhere]">
              {{ nextAction.activity.description }}
            </p>
            <p class="mt-0.5 text-sm text-muted">
              <span
                v-if="nextAction.flag"
                class="opp-flag"
                :class="nextAction.flag === 'Overdue' ? 'is-overdue' : 'is-today'"
              >{{ nextAction.flag }}</span>
              {{ activityTypeLabel(nextAction.activity.type) }} · {{ opportunityDueLabel(nextAction.activity.dueAt) }}
            </p>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <AppButton
                :aria-expanded="completingId === nextAction.activity.id ? 'true' : 'false'"
                :aria-controls="completingId === nextAction.activity.id ? `complete-activity-${nextAction.activity.id}` : undefined"
                @click="toggleComplete(nextAction.activity, 'next')"
              >
                {{ completingId === nextAction.activity.id ? (completingFrom === 'next' ? 'Close' : 'Go to open form') : 'Complete' }}
              </AppButton>
              <a
                v-if="nextAction.moreOpen"
                href="#activities"
                class="text-sm font-medium text-ink underline underline-offset-2"
                @click="focusSection('activities')"
              >{{ nextAction.moreOpen }} more open</a>
            </div>
            <SalesActivityComplete
              v-if="completingId === nextAction.activity.id && completingFrom === 'next'"
              :id="`complete-activity-${nextAction.activity.id}`"
              class="mt-3"
              :activity-type="nextAction.activity.type"
              @cancel="completingId = null"
              @complete="payload => nextAction?.kind === 'task' && completeActivity(nextAction.activity, payload)"
            />
          </template>
          <template v-else-if="nextAction.kind === 'none'">
            <p class="mt-1 font-semibold text-ink">
              No next action
            </p>
            <p class="mt-0.5 text-sm text-muted">
              Add the next step and a date so this deal is not forgotten.
            </p>
            <a
              href="#activities"
              class="btn btn-primary mt-3"
              @click="startNextAction"
            >Add next action</a>
          </template>
          <template v-else-if="nextAction.kind === 'unavailable'">
            <p class="mt-1 font-semibold text-ink">
              Next action unavailable
            </p>
            <p class="mt-0.5 text-sm text-muted">
              Activities could not be loaded.
            </p>
            <AppButton
              variant="secondary"
              class="mt-3"
              @click="refreshActivities()"
            >
              Try again
            </AppButton>
          </template>
          <template v-else-if="nextAction.kind === 'won'">
            <p class="mt-1 font-semibold text-ink">
              Serve the customer
            </p>
            <p class="mt-0.5 text-sm text-muted">
              The sale is complete. Follow the handoff checklist.
            </p>
            <a
              href="#handoff"
              class="btn btn-secondary mt-3"
              @click="focusSection('handoff')"
            >Open handoff</a>
          </template>
          <template v-else>
            <p class="mt-1 font-semibold text-ink">
              Lost<span v-if="nextAction.reason"> · {{ nextAction.reason }}</span>
            </p>
            <p class="mt-0.5 text-sm text-muted">
              Reopen to continue working it.
            </p>
            <a
              href="#outcome"
              class="btn btn-secondary mt-3"
              @click="focusSection('outcome')"
            >Go to Reopen</a>
          </template>
        </section>
      </div>
      <LeadAskedFor
        v-if="opportunity?.sourceLead"
        :key="opportunity.sourceLead.id"
        :lead="opportunity.sourceLead"
        class="mt-4 max-w-3xl border-t border-line pt-4"
      />
    </template>

    <SalesLoading
      v-if="pending && !opportunity"
      label="Loading opportunity"
      :rows="4"
    />
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this opportunity.' }}
    </AppAlert>
    <p
      v-if="error && !opportunity"
      class="text-sm"
    >
      <NuxtLink
        to="/opportunities"
        class="font-medium underline"
      >
        Back to opportunities
      </NuxtLink>
    </p>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>

    <section
      v-if="opportunity"
      id="outcome"
      class="panel opp-outcome"
      aria-labelledby="opp-outcome-title"
      tabindex="-1"
    >
      <h2
        id="opp-outcome-title"
        class="sr-only"
      >
        Stage and outcome
      </h2>
      <div
        v-if="!terminal"
        class="space-y-4"
      >
        <div class="opp-stage-row">
          <div class="min-w-0">
            <p
              id="opp-stage-label"
              class="opp-label"
            >
              Stage
            </p>
            <div
              class="opp-stages mt-2"
              role="group"
              aria-labelledby="opp-stage-label"
            >
              <AppButton
                v-for="code in ACTIVE_OPPORTUNITY_STAGES"
                :key="code"
                type="button"
                variant="secondary"
                class="opp-stage"
                :class="{ 'is-current': opportunity.stage === code }"
                :aria-pressed="opportunity.stage === code ? 'true' : 'false'"
                :disabled="terminal || opportunity.stage === code || saving"
                @click="save(code)"
              >
                {{ opportunityStageLabel(code) }}
              </AppButton>
            </div>
          </div>
          <div class="min-w-0">
            <p
              id="opp-close-label"
              class="opp-label"
            >
              Close
            </p>
            <div
              class="opp-stages mt-2"
              role="group"
              aria-labelledby="opp-close-label"
            >
              <AppButton
                :loading="saving"
                @click="requestWon"
              >
                Mark Won
              </AppButton>
              <AppButton
                variant="secondary"
                :aria-expanded="showLost ? 'true' : 'false'"
                aria-controls="opp-lost-fields"
                @click="showLost = !showLost"
              >
                {{ showLost ? 'Hide Lost' : 'Lost…' }}
              </AppButton>
            </div>
          </div>
        </div>
        <p
          v-if="detailsDirty"
          class="text-sm text-muted"
        >
          Changing stage also saves your unsaved detail edits.
        </p>
        <p class="text-sm text-muted">
          Mark Won when the customer has signed the agreement. This does not send an invoice or record a payment.
        </p>
        <div
          v-show="showLost"
          id="opp-lost-fields"
          class="opp-close"
        >
          <AppField label="Lost reason">
            <select
              v-model="lossReason"
              class="control"
            >
              <option
                v-for="reason in LOSS_REASONS"
                :key="reason"
                :value="reason"
              >
                {{ lossReasonLabel(reason) }}
              </option>
            </select>
          </AppField>
          <AppField
            label="Lost notes"
            hint="Required when reason is Other"
          >
            <textarea
              v-model="lossNotes"
              class="control"
              rows="2"
            />
          </AppField>
          <div>
            <AppButton
              variant="secondary"
              :loading="saving"
              @click="requestLost"
            >
              Mark Lost
            </AppButton>
          </div>
        </div>
        <div
          v-if="confirmClose"
          ref="confirmEl"
          class="opp-confirm"
          role="group"
          :aria-label="`Confirm ${confirmClose === 'won' ? 'Won' : 'Lost'}`"
          tabindex="-1"
        >
          <p class="text-sm">
            {{ closeRequest.message }}
          </p>
          <label class="touch-row">
            <input
              v-model="cancelOpenOnClose"
              type="checkbox"
            >
            Cancel remaining open activities (recommended)
          </label>
          <div class="flex flex-wrap gap-2">
            <AppButton
              :loading="saving"
              @click="confirmClose === 'won' ? markWon() : markLost()"
            >
              Confirm {{ confirmClose === 'won' ? 'Won' : 'Lost' }}
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              @click="confirmClose = null"
            >
              Back
            </AppButton>
          </div>
        </div>
      </div>
      <div
        v-else
        class="space-y-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm">
            Closed as: <span class="font-semibold">{{ opportunityStageLabel(opportunity.stage) }}</span>
            <span v-if="opportunity.lossReason">
              · {{ lossReasonLabel(opportunity.lossReason) }}
            </span>
            <span
              v-if="opportunity.stage === 'lost' && opportunity.lossNotes"
              class="block text-muted [overflow-wrap:anywhere]"
            >{{ opportunity.lossNotes }}</span>
          </p>
          <AppButton
            variant="secondary"
            :loading="saving"
            @click="reopen"
          >
            Reopen
          </AppButton>
        </div>
        <div
          v-if="opportunity.stage === 'won' && handoff"
          id="handoff"
          class="opp-handoff"
          tabindex="-1"
        >
          <h3 class="font-display text-base font-semibold text-ink">
            The sale is complete. Now serve the customer.
          </h3>
          <p class="text-sm [overflow-wrap:anywhere]">
            {{ handoff.companyName }}
            · {{ formatUsdFromCents(handoff.oneTimeCents) }} one-time
            · {{ formatUsdFromCents(handoff.mrrCents) }} per month
          </p>
          <p
            v-if="handoff.primaryContact"
            class="text-sm [overflow-wrap:anywhere]"
          >
            Primary contact: {{ handoff.primaryContact.name }}
            <span v-if="handoff.primaryContact.email">
              · {{ handoff.primaryContact.email }}
            </span>
          </p>
          <ul class="space-y-1 text-sm">
            <li
              v-for="line in handoff.lines"
              :key="line.description"
              class="[overflow-wrap:anywhere]"
            >
              {{ line.description }}
              · {{ line.pricingType === 'monthly' ? 'Monthly' : 'One-time' }}
              · {{ formatUsdFromCents(line.unitPriceCents) }}
            </li>
          </ul>
          <ol class="list-decimal space-y-1 pl-5 text-sm">
            <li
              v-for="step in handoff.nextSteps"
              :key="step"
            >
              {{ step }}
            </li>
          </ol>
        </div>
      </div>
    </section>

    <template #tabs>
      <div
        v-if="opportunity"
        class="space-y-6"
      >
        <nav
          class="opp-sections"
          aria-label="Opportunity sections"
        >
          <a
            v-for="section in OPPORTUNITY_WORKSPACE_SECTIONS"
            :key="section.id"
            :href="`#${section.id}`"
            class="opp-section-link"
            :aria-current="route.hash === `#${section.id}` ? 'location' : undefined"
            @click="focusSection(section.id)"
          >
            {{ section.label }}
            <span
              v-if="sectionMeta[section.id]"
              class="opp-section-meta"
            >{{ sectionMeta[section.id] }}</span>
          </a>
        </nav>

        <section
          id="summary"
          class="opp-section"
          aria-label="Summary"
          tabindex="-1"
        >
          <AppPanel title="Summary">
            <template #actions>
              <span
                v-if="detailsDirty"
                class="text-sm text-muted"
              >Unsaved changes</span>
              <AppButton
                type="button"
                variant="secondary"
                :aria-expanded="editingDetails ? 'true' : 'false'"
                aria-controls="opp-details-form"
                @click="editingDetails = !editingDetails"
              >
                {{ editingDetails ? 'Hide details' : 'Edit details' }}
              </AppButton>
            </template>
            <dl
              v-show="!editingDetails"
              class="opp-facts"
            >
              <div>
                <dt>Company</dt>
                <dd>
                  <NuxtLink :to="`/companies/${opportunity.accountId}`">
                    {{ companyName() || 'Company' }}
                  </NuxtLink>
                </dd>
              </div>
              <div>
                <dt>Primary contact</dt>
                <dd>
                  <NuxtLink
                    v-if="primaryContact"
                    :to="`/contacts/${primaryContact.id}`"
                  >
                    {{ contactLabel(primaryContact) }}
                  </NuxtLink>
                  <span
                    v-else
                    class="text-muted"
                  >None</span>
                  <span
                    v-if="primaryContact?.email"
                    class="block text-muted"
                  >{{ primaryContact.email }}</span>
                </dd>
              </div>
              <div>
                <dt>Owner</dt>
                <dd :class="{ 'text-muted': !ownerName }">
                  {{ ownerName || 'Unassigned' }}
                </dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd :class="{ 'text-muted': !opportunity.sourceName }">
                  {{ opportunity.sourceName || 'None' }}<span v-if="opportunity.sourceDetail"> · {{ opportunity.sourceDetail }}</span>
                </dd>
              </div>
              <div>
                <dt>Campaign</dt>
                <dd :class="{ 'text-muted': !opportunity.campaignName }">
                  {{ opportunity.campaignName || 'None' }}
                </dd>
              </div>
              <div v-if="opportunity.sourceLeadId">
                <dt>Came from</dt>
                <dd>
                  <NuxtLink :to="`/leads/${opportunity.sourceLeadId}`">
                    Source Lead
                  </NuxtLink>
                </dd>
              </div>
              <div v-if="opportunity.capturedSourceName || opportunity.capturedTrackingLinkLabel">
                <dt>Original captured</dt>
                <dd>
                  {{ opportunity.capturedSourceName || 'No source' }}
                  · {{ opportunity.capturedCampaignName || 'No campaign' }}
                  <span v-if="opportunity.capturedTrackingLinkLabel">
                    · {{ opportunity.capturedTrackingLinkLabel }}
                  </span>
                </dd>
              </div>
              <div class="sm:col-span-2">
                <dt>Notes</dt>
                <dd
                  class="whitespace-pre-line"
                  :class="{ 'text-muted': !opportunity.notes }"
                >
                  {{ opportunity.notes || 'No notes' }}
                </dd>
              </div>
            </dl>
            <form
              v-show="editingDetails"
              id="opp-details-form"
              class="form-measure space-y-4"
              @submit.prevent="save()"
            >
              <AppField
                label="Name"
                required
              >
                <input
                  v-model="name"
                  class="control"
                  required
                >
              </AppField>
              <AppField label="Primary contact">
                <select
                  v-model="primaryContactId"
                  class="control"
                >
                  <option value="">
                    None
                  </option>
                  <option
                    v-for="contact in contacts"
                    :key="contact.id"
                    :value="String(contact.id)"
                  >
                    {{ contact.firstName }} {{ contact.lastName }}
                  </option>
                </select>
              </AppField>
              <AppField
                label="Current source"
              >
                <select
                  v-model="sourceId"
                  class="control"
                >
                  <option value="">
                    None
                  </option>
                  <option
                    v-for="source in sources"
                    :key="source.id"
                    :value="String(source.id)"
                  >
                    {{ source.name }}
                  </option>
                </select>
              </AppField>
              <AppField label="Current campaign">
                <select
                  v-model="campaignId"
                  class="control"
                >
                  <option value="">
                    None
                  </option>
                  <option
                    v-for="item in campaigns"
                    :key="item.id"
                    :value="String(item.id)"
                  >
                    {{ item.name }}
                  </option>
                </select>
              </AppField>
              <AppField
                label="Source detail"
                hint="Required when Source is Other"
              >
                <input
                  v-model="sourceDetail"
                  class="control"
                >
              </AppField>
              <p class="text-sm">
                One-time {{ formatUsdFromCents(opportunity.amountCents ?? 0) }}
                · {{ formatUsdFromCents(opportunity.mrrCents ?? 0) }} per month
                (added up from the commercial lines)
              </p>
              <AppField label="Owner">
                <select
                  v-model="ownerUserId"
                  class="control"
                >
                  <option
                    v-for="person in ownerOptions"
                    :key="person.id"
                    :value="String(person.id)"
                  >
                    {{ person.label }}
                  </option>
                </select>
              </AppField>
              <AppField label="Notes">
                <textarea
                  v-model="notes"
                  class="control"
                  rows="3"
                />
              </AppField>
              <div class="flex flex-wrap gap-2">
                <AppButton
                  type="submit"
                  :loading="saving"
                >
                  Save
                </AppButton>
              </div>
            </form>
          </AppPanel>
        </section>

        <section
          id="lines"
          class="opp-section"
          aria-label="Commercial lines"
          tabindex="-1"
        >
          <OpportunitiesWorkspaceLines
            :key="`lines-${opportunity.id}`"
            :opportunity-id="opportunity.id"
            :lines="lines"
            :offers="offers"
            :error="Boolean(linesError)"
            @changed="onLinesChanged"
            @error="showError"
            @retry="refreshLines()"
          />
        </section>

        <section
          id="proposal"
          class="opp-section"
          aria-label="Proposal"
          tabindex="-1"
        >
          <OpportunitiesWorkspaceProposal
            :key="`proposal-${opportunity.id}`"
            :opportunity-id="opportunity.id"
            :bundle="proposalBundle"
            :error="Boolean(proposalError)"
            :pending="proposalPending && proposalBundle === undefined"
            :contacts="contacts"
            :refresh="refreshProposal"
            @notice="showNotice"
            @error="showError"
          />
        </section>

        <section
          id="activities"
          class="opp-section"
          aria-label="Activities"
          tabindex="-1"
        >
          <AppPanel title="Activities">
            <form
              class="mb-5 grid gap-3 border-b border-line pb-5 sm:grid-cols-2"
              @submit.prevent="addActivity"
            >
              <AppField
                class="sm:col-span-2"
                label="Next action"
                required
              >
                <input
                  ref="activityInput"
                  v-model="activityDescription"
                  class="control"
                  placeholder="Call owner"
                  required
                >
              </AppField>
              <AppField label="Type">
                <select
                  v-model="activityType"
                  class="control"
                >
                  <option
                    v-for="code in ACTIVITY_TYPES"
                    :key="code"
                    :value="code"
                  >
                    {{ activityTypeLabel(code) }}
                  </option>
                </select>
              </AppField>
              <AppField
                label="Due"
                required
              >
                <input
                  v-model="activityDue"
                  class="control"
                  type="datetime-local"
                  required
                >
              </AppField>
              <div class="sm:col-span-2">
                <AppButton type="submit">
                  Add activity
                </AppButton>
              </div>
            </form>
            <AppAlert
              v-if="activitiesError"
              tone="warning"
            >
              Could not load activities.
              <button
                type="button"
                class="ml-1 font-medium underline"
                @click="refreshActivities()"
              >
                Try again
              </button>
            </AppAlert>
            <template v-else>
              <h3 class="opp-label">
                Open ({{ openActivities.length }})
              </h3>
              <p
                v-if="!openActivities.length"
                class="mt-2 text-sm text-muted"
              >
                No open activities.
              </p>
              <ul
                v-else
                class="opp-activity-list"
              >
                <li
                  v-for="activity in openActivities"
                  :key="activity.id"
                  class="opp-activity"
                >
                  <div class="opp-line-row">
                    <div class="min-w-0">
                      <p class="font-medium text-ink [overflow-wrap:anywhere]">
                        {{ activity.description }}
                      </p>
                      <p class="text-sm text-muted">
                        {{ activityTypeLabel(activity.type) }}
                        · {{ activity.status }}
                        · {{ when(activity.dueAt) }}
                      </p>
                    </div>
                    <AppButton
                      variant="secondary"
                      class="shrink-0"
                      :aria-expanded="completingId === activity.id ? 'true' : 'false'"
                      :aria-controls="completingId === activity.id ? `complete-activity-${activity.id}` : undefined"
                      @click="toggleComplete(activity, 'list')"
                    >
                      {{ completingId === activity.id ? (completingFrom === 'list' ? 'Close' : 'Go to open form') : 'Complete' }}
                    </AppButton>
                  </div>
                  <SalesActivityComplete
                    v-if="completingId === activity.id && completingFrom === 'list'"
                    :id="`complete-activity-${activity.id}`"
                    class="mt-3"
                    :activity-type="activity.type"
                    @cancel="completingId = null"
                    @complete="payload => completeActivity(activity, payload)"
                  />
                </li>
              </ul>
              <h3 class="opp-label mt-6">
                Done and cancelled ({{ doneActivities.length }})
              </h3>
              <p
                v-if="!doneActivities.length"
                class="mt-2 text-sm text-muted"
              >
                Nothing completed yet.
              </p>
              <ul
                v-else
                class="opp-activity-list"
              >
                <li
                  v-for="activity in doneActivities"
                  :key="activity.id"
                  class="opp-activity"
                >
                  <p class="[overflow-wrap:anywhere]">
                    {{ activity.description }}
                  </p>
                  <p class="text-sm text-muted">
                    {{ activityTypeLabel(activity.type) }}
                    · {{ activity.status }}
                    · {{ when(activity.dueAt) }}
                    <span v-if="activity.outcome">
                      · {{ activityOutcomeLabel(activity.outcome) }}
                    </span>
                  </p>
                  <p
                    v-if="activity.notes"
                    class="mt-1 whitespace-pre-line text-sm [overflow-wrap:anywhere]"
                  >
                    {{ activity.notes }}
                  </p>
                </li>
              </ul>
            </template>
          </AppPanel>
        </section>

        <section
          id="history"
          class="opp-section"
          aria-label="History"
          tabindex="-1"
        >
          <SalesHistory
            record-kind="opportunity"
            :record-id="opportunity.id"
          />
        </section>
      </div>
    </template>
  </AppRecordWorkspace>
</template>

<style>
.opp-hero {
  display: grid;
  gap: 1.25rem;
}

@media (min-width: 1024px) {
  .opp-hero {
    grid-template-columns: minmax(0, 1fr) minmax(18rem, 26rem);
    align-items: start;
  }
}

.opp-label {
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-muted);
}

.opp-money {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 2rem;
}

.opp-money dt {
  font-size: 0.75rem;
  color: var(--color-muted);
}

.opp-money dd {
  font-family: var(--font-display);
  font-size: 1.375rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink);
  overflow-wrap: anywhere;
}

.opp-next {
  min-width: 0;
  border-left: 3px solid var(--sales-accent);
  border-radius: 0.25rem;
  background: var(--color-canvas);
  padding: 0.875rem 1rem;
}

.opp-flag {
  margin-right: 0.375rem;
  border-radius: 0.25rem;
  padding: 0 0.375rem;
  font-size: 0.75rem;
  font-weight: 600;
}

.opp-flag.is-overdue {
  background: var(--color-danger-50);
  color: var(--color-danger-700);
}

.opp-flag.is-today {
  background: var(--color-warning-50);
  color: var(--color-warning-800);
}

.opp-outcome {
  padding: 1rem;
}

@media (min-width: 640px) {
  .opp-outcome {
    padding: 1.25rem 1.5rem;
  }
}

.opp-stages {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.opp-stage.is-current:disabled {
  opacity: 1;
  border-color: var(--sales-accent);
  background: var(--color-brand-50);
  color: var(--color-ink);
  font-weight: 600;
}

.opp-stage-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem 2rem;
}

.opp-close {
  display: grid;
  gap: 1rem 1.25rem;
  border-top: 1px solid var(--color-line);
  padding-top: 1rem;
}

@media (min-width: 768px) {
  .opp-close {
    grid-template-columns: minmax(0, 14rem) minmax(0, 1fr) auto;
    align-items: start;
  }

  .opp-close > :last-child {
    padding-top: 1.75rem;
  }
}

.opp-confirm {
  display: grid;
  gap: 0.75rem;
  border-top: 1px solid var(--color-line);
  padding-top: 0.75rem;
}

.opp-confirm:focus-visible,
.opp-section:focus-visible,
.opp-outcome:focus-visible {
  outline: 2px solid var(--sales-accent);
  outline-offset: 2px;
}

.opp-confirm:focus:not(:focus-visible),
.opp-section:focus:not(:focus-visible),
.opp-outcome:focus:not(:focus-visible) {
  outline: none;
}

.opp-handoff {
  display: grid;
  gap: 0.5rem;
  border-top: 1px solid var(--color-line);
  padding-top: 1rem;
  scroll-margin-top: 5rem;
}

.opp-sections {
  display: flex;
  gap: 0.25rem;
  overflow-x: auto;
  border-bottom: 1px solid var(--color-line);
  scrollbar-width: thin;
}

.opp-section-link {
  display: inline-flex;
  min-height: 2.75rem;
  flex-shrink: 0;
  align-items: center;
  gap: 0.375rem;
  border-bottom: 2px solid transparent;
  padding: 0 0.75rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--color-muted);
  white-space: nowrap;
}

.opp-section-link:hover,
.opp-section-link[aria-current="location"] {
  border-bottom-color: var(--sales-accent);
  color: var(--color-ink);
}

.opp-section-link:focus-visible {
  outline: 2px solid var(--sales-accent);
  outline-offset: -2px;
}

.opp-section-meta {
  border-radius: 9999px;
  background: var(--color-canvas);
  padding: 0 0.5rem;
  font-size: 0.75rem;
  color: var(--color-muted);
}

.opp-section {
  scroll-margin-top: 5rem;
}

.opp-facts {
  display: grid;
  gap: 1rem 2rem;
}

@media (min-width: 640px) {
  .opp-facts {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}

.opp-facts dt {
  font-size: 0.75rem;
  color: var(--color-muted);
}

.opp-facts dd {
  margin-top: 0.125rem;
  min-width: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}

.opp-facts dd a {
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.opp-lines,
.opp-activity-list {
  margin-top: 0.5rem;
}

.opp-line,
.opp-activity {
  border-top: 1px solid var(--color-line);
  padding: 0.75rem 0;
}

.opp-line:first-child,
.opp-activity:first-child {
  border-top: 0;
}

.opp-line-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.opp-proposal {
  display: grid;
  gap: 1.25rem;
}

@media (min-width: 768px) {
  .opp-proposal {
    grid-template-columns: 11rem minmax(0, 1fr);
  }
}

.opp-proposal-rev {
  display: flex;
  width: 100%;
  min-height: 2.75rem;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 0.25rem;
  border-radius: 0.375rem;
  padding: 0.375rem 0.625rem;
  text-align: left;
  font-size: 0.875rem;
  color: var(--color-ink);
}

.opp-proposal-rev:hover {
  background: var(--color-canvas);
}

.opp-proposal-rev.is-selected {
  background: var(--color-brand-50);
  box-shadow: inset 3px 0 0 var(--sales-accent);
}

.opp-proposal-rev:focus-visible {
  outline: 2px solid var(--sales-accent);
  outline-offset: 1px;
}
</style>
