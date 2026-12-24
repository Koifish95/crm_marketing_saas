<script setup lang="ts">
import {
  LEAD_CALL_RESULTS,
  type LeadCallOutcome,
  leadCallResultLabel,
  leadStageLabel,
  type LeadStage,
} from '#shared/utils/pipeline'
import { LEAD_SCREENING_TIERS, type LeadScreeningTier, leadScreeningLabel, leadScreeningTone, parseScreeningReasons } from '#shared/utils/screening'
import { leadContactStatusText, leadDateText, mailtoHref, shortMessage, smsHref, telHref } from '#shared/utils/lead-triage'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
  // Another lead (the duplicate link) starts a fresh page: no opened message, form edits or call result carry over.
  key: route => `lead-${String(route.params.id)}`,
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

type Assignee = { id: number, displayName: string }
type Lead = {
  id: number
  displayName: string
  email: string | null
  phone: string | null
  reachabilityNote: string | null
  accountId: number | null
  stage: LeadStage
  ownerUserId: number | null
  convertedAccountId: number | null
  convertedContactId: number | null
  convertedOpportunityId: number | null
  sourceId: number | null
  campaignId: number | null
  sourceDetail: string | null
  sourceName: string | null
  campaignName: string | null
  capturedSourceName: string | null
  capturedCampaignName: string | null
  capturedTrackingLinkLabel: string | null
  capturedAt: string | Date | null
  intakeCompanyName: string | null
  possibleDuplicateLeadId: number | null
  screening: string
  screeningReasons: string | null
  screeningSetByUserId: number | null
  jobService: string | null
  jobAddress: string | null
  jobZip: string | null
  jobTimeline: string | null
  createdAt: string | null
  websiteMessage: string | null
  deletedAt: string | Date | null
  deletedByUserId: number | null
  deletedByName: string | null
}
type LeadActivity = { id: number, type: string, status: string, outcome: string | null, completedAt: string | null }
type Company = { id: number, name: string }
type Source = { id: number, name: string, code: string, active: boolean }
type Campaign = { id: number, name: string }

const { data: assignees } = await useFetch<Assignee[]>('/api/assignees')
const { data: companies } = await useFetch<Company[]>('/api/companies')
const { data: sources } = await useFetch<Source[]>('/api/sources')
const { data: campaigns } = await useFetch<Campaign[]>('/api/campaigns')
const { data: lead, error, pending, refresh } = await useFetch<Lead>(() => `/api/leads/${id.value}`)
const { data: activities, refresh: refreshActivities } = await useFetch<LeadActivity[]>('/api/activities', {
  query: computed(() => ({ leadId: String(id.value) })),
})
const { data: me } = await useFetch<{ accessRights?: string[] }>('/api/auth/me')
// Hides the call buttons only; the server makes the same check.
const canManage = computed(() => Boolean(me.value?.accessRights?.includes('MANAGE_SALES')))

useHead({
  title: computed(() => lead.value?.displayName || 'Lead'),
})

const displayName = ref('')
const email = ref('')
const phone = ref('')
const reachabilityNote = ref('')
const ownerUserId = ref('')
const sourceId = ref('')
const campaignId = ref('')
const sourceDetail = ref('')
const intakeCompanyName = ref('')
const saving = ref(false)
const converting = ref(false)
const notice = ref('')
const formError = ref('')
const screeningSaving = ref(false)
// Refreshed after a screening move or a call result so the new note shows right away.
const history = ref<{ refresh: () => Promise<void> } | null>(null)
let keepEdits = false

watch(lead, (value) => {
  if (!value || keepEdits) {
    return
  }
  displayName.value = value.displayName
  email.value = value.email || ''
  phone.value = value.phone || ''
  reachabilityNote.value = value.reachabilityNote || ''
  ownerUserId.value = value.ownerUserId ? String(value.ownerUserId) : ''
  sourceId.value = value.sourceId ? String(value.sourceId) : ''
  campaignId.value = value.campaignId ? String(value.campaignId) : ''
  sourceDetail.value = value.sourceDetail || ''
  intakeCompanyName.value = value.intakeCompanyName || ''
}, { immediate: true })

const converted = computed(() => lead.value?.stage === 'converted')
const deleted = computed(() => Boolean(lead.value?.deletedAt))
const deleting = ref(false)
const restoring = ref(false)
const canUndoDelete = ref(false)

const dirty = computed(() => {
  const value = lead.value
  if (!value) {
    return false
  }
  return displayName.value !== value.displayName
    || email.value !== (value.email || '')
    || phone.value !== (value.phone || '')
    || reachabilityNote.value !== (value.reachabilityNote || '')
    || ownerUserId.value !== (value.ownerUserId ? String(value.ownerUserId) : '')
    || sourceId.value !== (value.sourceId ? String(value.sourceId) : '')
    || campaignId.value !== (value.campaignId ? String(value.campaignId) : '')
    || sourceDetail.value !== (value.sourceDetail || '')
    || intakeCompanyName.value !== (value.intakeCompanyName || '')
})

/** Reloads the lead for an action outside the details form, so unsaved edits in it survive. */
async function refreshKeepingEdits() {
  keepEdits = dirty.value
  try {
    await refresh()
    await nextTick()
  } finally {
    keepEdits = false
  }
}

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch(`/api/leads/${id.value}`, {
      method: 'PATCH',
      body: {
        displayName: displayName.value,
        email: email.value || null,
        phone: phone.value || null,
        reachabilityNote: reachabilityNote.value || null,
        // Only when changed: the server refuses a deactivated owner, which would block every other edit.
        ownerUserId: ownerUserId.value && Number(ownerUserId.value) !== lead.value?.ownerUserId ? Number(ownerUserId.value) : undefined,
        sourceId: sourceId.value ? Number(sourceId.value) : null,
        campaignId: campaignId.value ? Number(campaignId.value) : null,
        sourceDetail: sourceDetail.value || null,
        intakeCompanyName: intakeCompanyName.value || null,
      },
    })
    await refresh()
    notice.value = 'Saved.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not save.'
  } finally {
    saving.value = false
  }
}

async function setStage(stage: Exclude<LeadStage, 'converted'>) {
  if (dirty.value) {
    return
  }
  formError.value = ''
  saving.value = true
  try {
    await $fetch(`/api/leads/${id.value}`, { method: 'PATCH', body: { stage } })
    await refresh()
    notice.value = `Moved to ${leadStageLabel(stage)}.`
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not change stage.'
  } finally {
    saving.value = false
  }
}

async function convert() {
  formError.value = ''
  converting.value = true
  try {
    const result = await $fetch<{ opportunity: { id: number } }>(`/api/leads/${id.value}/convert`, { method: 'POST' })
    await refresh()
    await navigateTo(`/opportunities/${result.opportunity.id}`)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not convert this lead.'
  } finally {
    converting.value = false
  }
}

async function deleteThisLead() {
  formError.value = ''
  notice.value = ''
  canUndoDelete.value = false
  deleting.value = true
  try {
    await $fetch(`/api/leads/${id.value}/delete`, { method: 'POST' })
    await refresh()
    await history.value?.refresh()
    notice.value = 'Lead deleted.'
    canUndoDelete.value = true
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not delete this lead.'
    if (formError.value.includes('became an opportunity')) {
      await refresh()
    }
  } finally {
    deleting.value = false
  }
}

async function restoreThisLead() {
  formError.value = ''
  notice.value = ''
  canUndoDelete.value = false
  restoring.value = true
  try {
    await $fetch(`/api/leads/${id.value}/restore`, { method: 'POST' })
    await refresh()
    await history.value?.refresh()
    notice.value = 'Lead restored.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not restore this lead.'
  } finally {
    restoring.value = false
  }
}

const screeningReasons = computed(() => parseScreeningReasons(lead.value?.screeningReasons))
const jobDetails = computed(() => [
  ['Service', lead.value?.jobService],
  ['Address', lead.value?.jobAddress],
  ['ZIP', lead.value?.jobZip],
  ['Timeline', lead.value?.jobTimeline],
].filter((row): row is [string, string] => Boolean(row[1])))

const callSaving = ref<LeadCallOutcome | ''>('')
const callError = ref('')
const callNotice = ref('')

async function recordCall(outcome: LeadCallOutcome) {
  if (callSaving.value) {
    return
  }
  callError.value = ''
  callNotice.value = ''
  notice.value = ''
  callSaving.value = outcome
  const wasNew = lead.value?.stage === 'new'
  try {
    await $fetch(`/api/leads/${id.value}/call`, { method: 'POST', body: { outcome } })
    callNotice.value = `Call saved: ${leadCallResultLabel(outcome)}.${wasNew ? ' Moved to Contacted.' : ''}`
    await Promise.all([refreshKeepingEdits(), refreshActivities(), history.value?.refresh()])
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    callError.value = err.data?.message || 'Could not save that call.'
  } finally {
    callSaving.value = ''
  }
}

const showWholeMessage = ref(false)
const shortenedMessage = computed(() => shortMessage(lead.value?.websiteMessage || ''))

// Below the desktop layout the details form starts closed. CSS keeps it open on desktop.
const detailsOpen = ref(false)

/** The browser cannot point at a missing field while the form is closed, so open it first. */
async function showInvalidField(event: Event) {
  if (detailsOpen.value) {
    return
  }
  detailsOpen.value = true
  await nextTick()
  ;(event.target as HTMLInputElement).reportValidity()
}

async function moveScreening(tier: LeadScreeningTier) {
  formError.value = ''
  notice.value = ''
  screeningSaving.value = true
  try {
    await $fetch(`/api/leads/${id.value}/screening`, { method: 'POST', body: { tier } })
    await refreshKeepingEdits()
    await history.value?.refresh()
    notice.value = `Moved to ${leadScreeningLabel(tier)}.`
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not move this lead.'
  } finally {
    screeningSaving.value = false
  }
}

const listPath = useLeadListPath()
const stageSteps = ['new', 'contacted', 'qualified'] as const

function ownerName(ownerUserId: number | null) {
  if (!ownerUserId) {
    return 'Unassigned'
  }
  return assignees.value?.find(person => person.id === ownerUserId)?.displayName || `User #${ownerUserId}`
}

// Assignees are active users only, so a deactivated current owner needs its own
// option. Without one the select would show blank.
const missingOwner = computed(() => {
  const ownerId = lead.value?.ownerUserId
  if (!ownerId || assignees.value?.some(person => person.id === ownerId)) {
    return null
  }
  return { id: ownerId, label: assignees.value ? `${ownerName(ownerId)} (inactive)` : ownerName(ownerId) }
})

// Waiting time is client-only so server and browser render the same HTML.
const nowMs = ref<number | null>(null)
onMounted(() => {
  nowMs.value = Date.now()
})
// Dates use the browser's time zone, so they wait for mount too.
const receivedText = computed(() => {
  const date = nowMs.value === null ? '' : leadDateText(lead.value?.createdAt)
  return date ? `Received ${date}` : ''
})
const deletedWhen = computed(() => {
  if (nowMs.value === null || !lead.value?.deletedAt) {
    return ''
  }
  const when = new Date(lead.value.deletedAt)
  if (Number.isNaN(when.getTime())) {
    return ''
  }
  return ` on ${when.toLocaleString()}`
})
const contactText = computed(() => lead.value && nowMs.value !== null
  ? leadContactStatusText(lead.value, activities.value, nowMs.value)
  : '')

function companyName(accountId: number | null) {
  if (!accountId) {
    return 'No company yet'
  }
  return companies.value?.find(row => row.id === accountId)?.name || `Company #${accountId}`
}
</script>

<template>
  <AppRecordWorkspace :loading="pending && !lead">
    <template #toolbar>
      <NuxtLink
        :to="listPath"
        class="btn btn-subtle -ml-2 self-start"
        data-testid="lead-back"
      >
        <span aria-hidden="true">←</span> Back to leads
      </NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Lead
      </p>
      <h1 class="record-identity-name [overflow-wrap:anywhere]">
        {{ lead?.displayName || 'Lead' }}
      </h1>
      <p
        v-if="lead"
        class="mt-1 min-h-5 text-sm font-medium text-ink"
        data-testid="lead-contact-status"
      >
        {{ contactText }}
      </p>
      <div
        v-if="lead"
        class="mt-2 flex flex-wrap items-center gap-2"
      >
        <AppBadge tone="brand">
          {{ leadStageLabel(lead.stage) }}
        </AppBadge>
        <AppBadge :tone="leadScreeningTone(lead.screening)">
          {{ leadScreeningLabel(lead.screening) }}
        </AppBadge>
        <AppBadge
          v-if="lead.possibleDuplicateLeadId"
          tone="warning"
        >
          Possible duplicate
        </AppBadge>
        <AppBadge
          v-if="deleted"
          tone="danger"
        >
          Deleted
        </AppBadge>
      </div>
      <p
        v-if="lead && deleted"
        class="mt-2 text-sm text-ink"
        data-testid="lead-deleted-status"
      >
        Deleted
        <span v-if="deletedWhen">{{ deletedWhen }}</span>
        <span v-if="lead.deletedByName"> by {{ lead.deletedByName }}</span>
        .
      </p>
      <p class="record-meta mt-2 text-sm text-muted [overflow-wrap:anywhere]">
        {{ companyName(lead?.accountId ?? null) }}
        <template v-if="lead">
          · Owner {{ ownerName(lead.ownerUserId) }}
          <span v-if="receivedText"> · {{ receivedText }}</span>
        </template>
      </p>
      <div
        v-if="lead"
        class="mt-4 max-w-3xl space-y-4 border-t border-line pt-4"
        data-testid="lead-reach-out"
      >
        <section
          v-if="lead.websiteMessage || jobDetails.length"
          aria-labelledby="lead-asked-for"
          data-testid="lead-asked-for"
        >
          <h2
            id="lead-asked-for"
            class="sales-heading text-base"
          >
            What they asked for
          </h2>
          <p
            v-if="lead.websiteMessage"
            id="lead-message"
            class="mt-1 whitespace-pre-line text-base text-ink [overflow-wrap:anywhere]"
          >
            {{ showWholeMessage ? lead.websiteMessage : shortenedMessage || lead.websiteMessage }}
          </p>
          <AppButton
            v-if="shortenedMessage"
            variant="subtle"
            class="-ml-3.5"
            aria-controls="lead-message"
            :aria-expanded="showWholeMessage"
            @click="showWholeMessage = !showWholeMessage"
          >
            {{ showWholeMessage ? 'Show less' : 'Show all' }}
          </AppButton>
          <dl
            v-if="jobDetails.length"
            class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm"
          >
            <template
              v-for="[label, value] in jobDetails"
              :key="label"
            >
              <dt class="text-muted">
                {{ label }}
              </dt>
              <dd class="min-w-0 [overflow-wrap:anywhere]">
                {{ value }}
              </dd>
            </template>
          </dl>
        </section>
        <div>
          <div
            v-if="lead.phone || mailtoHref(lead.email)"
            class="flex flex-wrap gap-2"
          >
            <a
              v-if="lead.phone"
              :href="telHref(lead.phone)"
              class="btn btn-primary min-w-20"
            >Call</a>
            <a
              v-if="lead.phone"
              :href="smsHref(lead.phone)"
              class="btn btn-secondary min-w-20"
            >Text</a>
            <a
              v-if="mailtoHref(lead.email)"
              :href="mailtoHref(lead.email)"
              class="btn btn-secondary min-w-20"
            >Email</a>
          </div>
          <p
            v-if="lead.phone || lead.email"
            class="mt-2 text-sm text-muted [overflow-wrap:anywhere]"
          >
            {{ [lead.phone, lead.email].filter(Boolean).join(' · ') }}
          </p>
          <p
            v-if="lead.reachabilityNote"
            class="mt-2 whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]"
          >
            {{ lead.reachabilityNote }}
          </p>
        </div>
        <div v-if="!deleted">
          <div
            v-if="canManage"
            role="group"
            aria-labelledby="lead-call-result"
            data-testid="lead-call-result"
          >
            <p
              id="lead-call-result"
              class="text-sm text-muted"
            >
              After a call, record how it went{{ lead.stage === 'new' ? '. This also moves the lead to Contacted.' : '.' }}
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <AppButton
                v-for="result in LEAD_CALL_RESULTS"
                :key="result.outcome"
                variant="secondary"
                :loading="callSaving === result.outcome"
                :disabled="Boolean(callSaving) || saving"
                @click="recordCall(result.outcome)"
              >
                {{ result.label }}
              </AppButton>
            </div>
            <AppAlert
              v-if="callError"
              class="mt-3"
            >
              {{ callError }}
            </AppAlert>
            <AppAlert
              v-else-if="callNotice"
              class="mt-3"
              tone="success"
            >
              {{ callNotice }}
            </AppAlert>
          </div>
        </div>
      </div>
    </template>
    <template #actions>
      <AppButton
        v-if="lead && !converted && !deleted && canManage"
        :loading="converting"
        @click="convert"
      >
        Convert Lead
      </AppButton>
      <AppButton
        v-if="lead && deleted && canManage"
        :loading="restoring"
        @click="restoreThisLead"
      >
        Restore
      </AppButton>
      <AppButton
        v-if="lead && !converted && !deleted && canManage"
        variant="secondary"
        :loading="deleting"
        @click="deleteThisLead"
      >
        Delete
      </AppButton>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this lead.' }}
      <NuxtLink
        v-if="lead?.convertedOpportunityId && formError.includes('became an opportunity')"
        :to="`/opportunities/${lead.convertedOpportunityId}`"
        class="ml-1 font-medium underline"
      >
        Open the opportunity
      </NuxtLink>
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
      <AppButton
        v-if="canUndoDelete"
        variant="subtle"
        class="ml-2"
        :loading="restoring"
        @click="restoreThisLead"
      >
        Undo
      </AppButton>
    </AppAlert>
    <AppPanel
      v-if="lead && converted"
      title="Converted"
      description="This lead is kept as history. Work continues on the records below."
    >
      <div class="flex flex-wrap gap-2 text-sm">
        <NuxtLink
          v-if="lead.convertedAccountId"
          :to="`/companies/${lead.convertedAccountId}`"
          class="btn btn-secondary text-sm"
        >
          Company
        </NuxtLink>
        <NuxtLink
          v-if="lead.convertedContactId"
          :to="`/contacts/${lead.convertedContactId}`"
          class="btn btn-secondary text-sm"
        >
          Contact
        </NuxtLink>
        <NuxtLink
          v-if="lead.convertedOpportunityId"
          :to="`/opportunities/${lead.convertedOpportunityId}`"
          class="btn btn-primary text-sm"
        >
          Opportunity
        </NuxtLink>
      </div>
    </AppPanel>
    <AppAlert
      v-if="lead?.possibleDuplicateLeadId"
      tone="warning"
    >
      Possible duplicate of
      <NuxtLink
        :to="`/leads/${lead.possibleDuplicateLeadId}`"
        class="font-medium underline"
      >
        Lead #{{ lead.possibleDuplicateLeadId }}
      </NuxtLink>
      . Review only — nothing was auto-merged.
    </AppAlert>
    <div
      v-if="lead"
      class="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
    >
      <div class="min-w-0 space-y-5">
        <AppPanel title="Stage">
          <div
            role="group"
            aria-label="Lead stage"
            class="flex flex-wrap gap-2"
          >
            <AppButton
              v-for="stage in stageSteps"
              :key="stage"
              type="button"
              variant="secondary"
              :aria-pressed="lead.stage === stage"
              :disabled="converted || deleted || lead.stage === stage || saving || dirty"
              @click="setStage(stage)"
            >
              {{ leadStageLabel(stage) }}
            </AppButton>
          </div>
          <p
            v-if="dirty && !converted && !deleted"
            class="mt-3 text-sm text-muted"
          >
            Save changes before changing stage.
          </p>
          <p
            v-else-if="converted"
            class="mt-3 text-sm text-muted"
          >
            Converted leads stay Converted.
          </p>
          <p
            v-else-if="deleted"
            class="mt-3 text-sm text-muted"
          >
            Restore this lead before changing it.
          </p>
          <p
            v-else
            class="mt-3 text-xs text-muted"
          >
            Convert is an explicit action at the top, not a stage button.
          </p>
        </AppPanel>

        <AppPanel title="Screening">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <AppBadge :tone="leadScreeningTone(lead.screening)">
                {{ leadScreeningLabel(lead.screening) }}
              </AppBadge>
              <span class="text-xs text-muted">
                {{ lead.screeningSetByUserId ? 'set by staff' : screeningReasons.length ? 'set by the rules' : '' }}
              </span>
            </div>
            <ul
              v-if="screeningReasons.length"
              class="list-disc pl-5 text-sm text-muted [overflow-wrap:anywhere]"
            >
              <li
                v-for="reason in screeningReasons"
                :key="reason"
              >
                {{ reason }}
              </li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <AppButton
                v-for="tier in LEAD_SCREENING_TIERS"
                :key="tier"
                type="button"
                variant="secondary"
                :disabled="lead.screening === tier || screeningSaving || deleted"
                @click="moveScreening(tier)"
              >
                Move to {{ leadScreeningLabel(tier) }}
              </AppButton>
            </div>
            <p
              v-if="lead.screening === 'spam'"
              class="text-xs text-muted"
            >
              Spam is kept but hidden from the Leads list. Later leads from the same email or phone also go to Spam.
            </p>
          </div>
        </AppPanel>
      </div>

      <AppPanel
        title="Details and assignment"
        class="min-w-0"
      >
        <template #actions>
          <AppBadge
            v-if="dirty"
            tone="warning"
          >
            Not saved
          </AppBadge>
          <AppButton
            variant="secondary"
            class="lg:hidden"
            aria-controls="lead-details-fields"
            :aria-expanded="detailsOpen"
            @click="detailsOpen = !detailsOpen"
          >
            {{ detailsOpen ? 'Hide details' : 'Show details' }}
          </AppButton>
        </template>
        <form
          @submit.prevent="save"
          @invalid.capture="showInvalidField"
        >
          <div
            id="lead-details-fields"
            class="space-y-4"
            :class="{ 'max-lg:hidden': !detailsOpen }"
          >
            <AppField label="Owner">
              <select
                v-model="ownerUserId"
                class="control"
                :disabled="converted || deleted"
              >
                <option
                  value=""
                  disabled
                >
                  Unassigned
                </option>
                <option
                  v-if="missingOwner"
                  :value="String(missingOwner.id)"
                >
                  {{ missingOwner.label }}
                </option>
                <option
                  v-for="person in assignees"
                  :key="person.id"
                  :value="String(person.id)"
                >
                  {{ person.displayName }}
                </option>
              </select>
            </AppField>
            <AppField
              label="Display name"
              required
            >
              <input
                v-model="displayName"
                class="control"
                required
                :disabled="converted || deleted"
              >
            </AppField>
            <AppField label="Email">
              <input
                v-model="email"
                class="control"
                :disabled="converted || deleted"
              >
            </AppField>
            <AppField label="Phone">
              <input
                v-model="phone"
                class="control"
                :disabled="converted || deleted"
              >
            </AppField>
            <AppField label="Reachability note">
              <textarea
                v-model="reachabilityNote"
                class="control"
                rows="2"
                :disabled="converted || deleted"
              />
            </AppField>
            <AppField label="Submitted company name">
              <input
                v-model="intakeCompanyName"
                class="control"
                :disabled="converted || deleted"
              >
            </AppField>
            <AppField label="Current source">
              <select
                v-model="sourceId"
                class="control"
                :disabled="converted || deleted"
              >
                <option value="">
                  None
                </option>
                <option
                  v-for="source in sources"
                  :key="source.id"
                  :value="String(source.id)"
                >
                  {{ source.name }}{{ source.active ? '' : ' (inactive)' }}
                </option>
              </select>
            </AppField>
            <AppField label="Current campaign">
              <select
                v-model="campaignId"
                class="control"
                :disabled="converted || deleted"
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
                :disabled="converted || deleted"
              >
            </AppField>
            <p
              v-if="lead.capturedSourceName || lead.capturedCampaignName || lead.capturedTrackingLinkLabel"
              class="text-sm text-muted [overflow-wrap:anywhere]"
            >
              Original captured:
              {{ lead.capturedSourceName || 'No source' }}
              · {{ lead.capturedCampaignName || 'No campaign' }}
              <span v-if="lead.capturedTrackingLinkLabel">
                · {{ lead.capturedTrackingLinkLabel }}
              </span>
            </p>
          </div>
          <SettingsSaveBar
            v-if="!deleted"
            :class="{ 'max-lg:hidden': !detailsOpen && !dirty }"
            :dirty="dirty"
            :saving="saving"
            submit-label="Save"
          />
        </form>
      </AppPanel>
    </div>
    <template #tabs>
      <div
        v-if="lead"
        class="mt-8 space-y-6"
      >
        <SalesHistory
          ref="history"
          record-kind="lead"
          :record-id="lead.id"
          :locked="deleted"
        />
      </div>
    </template>
  </AppRecordWorkspace>
</template>
