<script setup lang="ts">
import { leadStageLabel, type LeadStage } from '#shared/utils/pipeline'
import { LEAD_SCREENING_TIERS, type LeadScreeningTier, leadScreeningLabel, leadScreeningTone, parseScreeningReasons } from '#shared/utils/screening'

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
        ownerUserId: ownerUserId.value ? Number(ownerUserId.value) : undefined,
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

function companyName(accountId: number | null) {
  if (!accountId) {
    return 'No company yet'
  }
  return companies.value?.find(row => row.id === accountId)?.name || `Company #${accountId}`
}
</script>

<template>
  <AppRecordWorkspace :loading="pending && !lead">
    <template #header>
      <p class="record-kind">
        Lead
      </p>
      <h1 class="record-identity-name">
        {{ lead?.displayName || 'Lead' }}
      </h1>
      <p class="record-meta">
        {{ lead ? leadStageLabel(lead.stage) : '' }}
        · {{ companyName(lead?.accountId ?? null) }}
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
    <div
      v-if="lead && converted"
      class="mb-4 flex flex-wrap gap-2 text-sm"
    >
      <NuxtLink
        v-if="lead.convertedAccountId"
        :to="`/companies/${lead.convertedAccountId}`"
        class="btn btn-subtle text-sm"
      >
        Company
      </NuxtLink>
      <NuxtLink
        v-if="lead.convertedContactId"
        :to="`/contacts/${lead.convertedContactId}`"
        class="btn btn-subtle text-sm"
      >
        Contact
      </NuxtLink>
      <NuxtLink
        v-if="lead.convertedOpportunityId"
        :to="`/opportunities/${lead.convertedOpportunityId}`"
        class="btn btn-subtle text-sm"
      >
        Opportunity
      </NuxtLink>
    </div>
    <AppAlert
      v-if="lead?.possibleDuplicateLeadId"
      tone="warning"
    >
      Possible duplicate of
      <NuxtLink :to="`/leads/${lead.possibleDuplicateLeadId}`">
        Lead #{{ lead.possibleDuplicateLeadId }}
      </NuxtLink>
      . Review only — nothing was auto-merged.
    </AppAlert>
    <div
      v-if="lead && jobDetails.length"
      class="mb-4 rounded-lg border border-line p-4"
    >
      <p class="mb-2 text-sm font-medium">
        Job details (from the website form)
      </p>
      <dl class="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <template
          v-for="[label, value] in jobDetails"
          :key="label"
        >
          <dt class="text-muted">
            {{ label }}
          </dt>
          <dd>{{ value }}</dd>
        </template>
      </dl>
    </div>
    <div
      v-if="lead"
      class="mb-4 space-y-2 rounded-lg border border-line p-4"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm font-medium">Screening</span>
        <AppBadge :tone="leadScreeningTone(lead.screening)">
          {{ leadScreeningLabel(lead.screening) }}
        </AppBadge>
        <span class="text-xs text-muted">
          {{ lead.screeningSetByUserId ? 'set by staff' : screeningReasons.length ? 'set by the rules' : '' }}
        </span>
      </div>
      <ul
        v-if="screeningReasons.length"
        class="list-disc pl-5 text-sm text-muted"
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
    <form
      v-if="lead"
      class="form-measure space-y-4"
      @submit.prevent="save"
    >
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
        v-if="lead.capturedSourceName || lead.capturedTrackingLinkLabel"
        class="text-sm text-muted"
      >
        Original captured:
        {{ lead.capturedSourceName || 'No source' }}
        · {{ lead.capturedCampaignName || 'No campaign' }}
        <span v-if="lead.capturedTrackingLinkLabel">
          · {{ lead.capturedTrackingLinkLabel }}
        </span>
      </p>
      <AppField label="Owner">
        <select
          v-model="ownerUserId"
          class="control"
        >
          <option
            v-for="person in assignees"
            :key="person.id"
            :value="String(person.id)"
          >
            {{ person.displayName }}
          </option>
        </select>
      </AppField>
      <div class="flex flex-wrap gap-2">
        <AppButton
          type="submit"
          :loading="saving"
        >
          Save
        </AppButton>
        <AppButton
          v-for="stage in (['new', 'contacted', 'qualified'] as const)"
          :key="stage"
          type="button"
          variant="secondary"
          :disabled="converted || lead.stage === stage || saving || dirty"
          @click="setStage(stage)"
        >
          {{ leadStageLabel(stage) }}
        </AppButton>
      </div>
      <p
        v-if="dirty && !converted"
        class="text-sm text-muted"
      >
        Save changes before changing stage.
      </p>
    </form>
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
