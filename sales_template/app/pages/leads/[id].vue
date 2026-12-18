<script setup lang="ts">
import { leadStageLabel, type LeadStage } from '#shared/utils/pipeline'
import { LEAD_SCREENING_TIERS, type LeadScreeningTier, leadScreeningLabel, leadScreeningTone, parseScreeningReasons } from '#shared/utils/screening'
import { leadDateText, leadWaitingText, mailtoHref, telHref } from '#shared/utils/lead-triage'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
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
}
type Company = { id: number, name: string }
type Source = { id: number, name: string, code: string, active: boolean }
type Campaign = { id: number, name: string }

const { data: assignees } = await useFetch<Assignee[]>('/api/assignees')
const { data: companies } = await useFetch<Company[]>('/api/companies')
const { data: sources } = await useFetch<Source[]>('/api/sources')
const { data: campaigns } = await useFetch<Campaign[]>('/api/campaigns')
const { data: lead, error, pending, refresh } = await useFetch<Lead>(() => `/api/leads/${id.value}`)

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
// Re-mounts the history list so a screening move shows its note right away.
const historyKey = ref(0)

watch(lead, (value) => {
  if (!value) {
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

const screeningReasons = computed(() => parseScreeningReasons(lead.value?.screeningReasons))
const jobDetails = computed(() => [
  ['Service', lead.value?.jobService],
  ['Address', lead.value?.jobAddress],
  ['ZIP', lead.value?.jobZip],
  ['Timeline', lead.value?.jobTimeline],
].filter((row): row is [string, string] => Boolean(row[1])))

async function moveScreening(tier: LeadScreeningTier) {
  formError.value = ''
  notice.value = ''
  screeningSaving.value = true
  try {
    await $fetch(`/api/leads/${id.value}/screening`, { method: 'POST', body: { tier } })
    await refresh()
    historyKey.value++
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
const waitingText = computed(() => {
  if (lead.value?.stage !== 'new' || nowMs.value === null) {
    return ''
  }
  return leadWaitingText(lead.value.createdAt, nowMs.value)
})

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
      </div>
      <p class="record-meta mt-2 text-sm text-muted [overflow-wrap:anywhere]">
        {{ companyName(lead?.accountId ?? null) }}
        <template v-if="lead">
          · Owner {{ ownerName(lead.ownerUserId) }}
          <span v-if="receivedText"> · {{ receivedText }}</span>
        </template>
      </p>
    </template>
    <template #actions>
      <AppButton
        v-if="lead && !converted"
        :loading="converting"
        @click="convert"
      >
        Convert Lead
      </AppButton>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this lead.' }}
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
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
        <AppPanel
          title="Reach out"
          data-testid="lead-reach-out"
        >
          <dl class="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt class="text-muted">
              Email
            </dt>
            <dd class="min-w-0 [overflow-wrap:anywhere]">
              {{ lead.email || 'None' }}
            </dd>
            <dt class="text-muted">
              Phone
            </dt>
            <dd class="min-w-0 [overflow-wrap:anywhere]">
              {{ lead.phone || 'None' }}
            </dd>
            <template v-if="lead.reachabilityNote">
              <dt class="text-muted">
                Note
              </dt>
              <dd class="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
                {{ lead.reachabilityNote }}
              </dd>
            </template>
          </dl>
          <div
            v-if="mailtoHref(lead.email) || lead.phone"
            class="mt-4 flex flex-wrap gap-2"
          >
            <a
              v-if="mailtoHref(lead.email)"
              :href="mailtoHref(lead.email)"
              class="btn btn-secondary"
            >Email</a>
            <a
              v-if="lead.phone"
              :href="telHref(lead.phone)"
              class="btn btn-secondary"
            >Call</a>
          </div>
          <p
            v-if="lead.stage === 'new'"
            class="mt-4 text-sm text-muted"
          >
            <template v-if="waitingText">
              Waiting {{ waitingText }} for a first response.
            </template>
            After you reach out, mark it Contacted.
          </p>
        </AppPanel>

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
              :disabled="converted || lead.stage === stage || saving || dirty"
              @click="setStage(stage)"
            >
              {{ leadStageLabel(stage) }}
            </AppButton>
          </div>
          <p
            v-if="dirty && !converted"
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
                :disabled="lead.screening === tier || screeningSaving"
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

        <AppPanel
          v-if="jobDetails.length"
          title="Job details"
          description="From the website form."
        >
          <dl class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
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
        </AppPanel>
      </div>

      <AppPanel
        title="Details and assignment"
        class="min-w-0"
      >
        <form
          class="space-y-4"
          @submit.prevent="save"
        >
          <AppField label="Owner">
            <select
              v-model="ownerUserId"
              class="control"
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
              :disabled="converted"
            >
          </AppField>
          <AppField label="Email">
            <input
              v-model="email"
              class="control"
              :disabled="converted"
            >
          </AppField>
          <AppField label="Phone">
            <input
              v-model="phone"
              class="control"
              :disabled="converted"
            >
          </AppField>
          <AppField label="Reachability note">
            <textarea
              v-model="reachabilityNote"
              class="control"
              rows="2"
              :disabled="converted"
            />
          </AppField>
          <AppField label="Submitted company name">
            <input
              v-model="intakeCompanyName"
              class="control"
            >
          </AppField>
          <AppField label="Current source">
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
                {{ source.name }}{{ source.active ? '' : ' (inactive)' }}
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
          <div class="flex flex-wrap items-center gap-2">
            <AppButton
              type="submit"
              :loading="saving"
            >
              Save
            </AppButton>
            <span
              v-if="dirty"
              class="text-sm text-muted"
            >Unsaved changes</span>
          </div>
        </form>
      </AppPanel>
    </div>
    <template #tabs>
      <div
        v-if="lead"
        class="mt-8 space-y-6"
      >
        <SalesHistory
          :key="historyKey"
          record-kind="lead"
          :record-id="lead.id"
        />
      </div>
    </template>
  </AppRecordWorkspace>
</template>
