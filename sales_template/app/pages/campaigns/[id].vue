<script setup lang="ts">
import { CAMPAIGN_STATUSES, campaignStatusLabel } from '#shared/utils/catalog'
import { toBusinessDate } from '#shared/utils/time'
import {
  campaignBudgetDollarsFromCents,
  campaignBudgetLabel,
  campaignClickToLeadLabel,
  campaignPerformanceFor,
  campaignSaveBody,
  campaignStatusTone,
  campaignTrackingFor,
  type CampaignPerformance,
  type TrackingOutcome,
} from '~/utils/campaign-desk'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

type Source = { id: number, name: string, code: string, active: boolean }
type Campaign = {
  id: number
  name: string
  description: string | null
  status: string
  startsAt: string | Date | null
  endsAt: string | Date | null
  budgetCents: number | null
}
type TrackingLink = {
  id: number
  campaignId: number
  sourceId: number
  label: string
  token: string
  active: boolean
  clickCount: number
}
type DashboardPayload = {
  campaigns: CampaignPerformance[]
  trackingLinks: TrackingOutcome[]
  period?: { deletedLeadsCounted?: boolean }
}

const { data: sources, error: sourcesError, pending: sourcesPending, refresh: refreshSources } = await useFetch<Source[]>('/api/sources')
const { data: campaign, error, pending, refresh } = await useFetch<Campaign>(() => `/api/campaigns/${id.value}`)
const { data: links, error: linksError, pending: linksPending, refresh: refreshLinks } = await useFetch<TrackingLink[]>('/api/tracking-links', {
  query: computed(() => ({ campaignId: String(id.value) })),
})
const { data: dashboard, error: outcomesError, pending: outcomesPending, refresh: refreshOutcomes } = await useFetch<DashboardPayload>('/api/dashboard', {
  query: { preset: 'this_year' },
})

useHead({
  title: computed(() => campaign.value?.name || 'Campaign'),
})

const name = ref('')
const description = ref('')
const budget = ref('')
const sourceName = ref('')
const linkLabel = ref('')
const linkSourceId = ref('')
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const editingDetails = ref(false)
// Same value on the server and in the browser, so the tracking URLs hydrate cleanly.
const requestUrl = useRequestURL()
const origin = computed(() => requestUrl.origin)
const performance = computed(() => campaignPerformanceFor(id.value, dashboard.value?.campaigns))
const trackingOutcomes = computed(() => campaignTrackingFor(id.value, dashboard.value?.trackingLinks))

function fillForm(value: Campaign) {
  name.value = value.name
  description.value = value.description || ''
  budget.value = campaignBudgetDollarsFromCents(value.budgetCents)
}

function toggleDetails() {
  if (editingDetails.value && campaign.value) {
    fillForm(campaign.value)
    formError.value = ''
    notice.value = ''
  }
  editingDetails.value = !editingDetails.value
}

watch(campaign, (value) => {
  if (!value || editingDetails.value) {
    return
  }
  fillForm(value)
}, { immediate: true })

function sourceLabel(sourceId: number) {
  return sources.value?.find(row => row.id === sourceId)?.name || `Source #${sourceId}`
}

function trackingOutcome(linkId: number) {
  return trackingOutcomes.value.find(row => row.id === linkId)
}

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch(`/api/campaigns/${id.value}`, {
      method: 'PATCH',
      body: campaignSaveBody({
        name: name.value,
        description: description.value,
        budget: budget.value,
      }),
    })
    await refresh()
    await refreshOutcomes()
    notice.value = 'Saved.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not save.'
  } finally {
    saving.value = false
  }
}

async function setStatus(status: string) {
  saving.value = true
  try {
    await $fetch(`/api/campaigns/${id.value}`, { method: 'PATCH', body: { status } })
    await refresh()
    notice.value = `Moved to ${campaignStatusLabel(status)}.`
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not change status.'
  } finally {
    saving.value = false
  }
}

async function addSource() {
  formError.value = ''
  try {
    await $fetch('/api/sources', { method: 'POST', body: { name: sourceName.value } })
    sourceName.value = ''
    await refreshSources()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not add source.'
  }
}

async function toggleSource(source: Source) {
  await $fetch(`/api/sources/${source.id}`, {
    method: 'PATCH',
    body: { active: !source.active },
  })
  await refreshSources()
}

async function addLink() {
  formError.value = ''
  try {
    await $fetch('/api/tracking-links', {
      method: 'POST',
      body: {
        campaignId: id.value,
        sourceId: Number(linkSourceId.value),
        label: linkLabel.value,
      },
    })
    linkLabel.value = ''
    await refreshLinks()
    await refreshOutcomes()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not create tracking link.'
  }
}

async function toggleLink(link: TrackingLink) {
  await $fetch(`/api/tracking-links/${link.id}`, {
    method: 'PATCH',
    body: { active: !link.active },
  })
  await refreshLinks()
}

async function copyLink(token: string) {
  if (!import.meta.client) {
    return
  }
  await navigator.clipboard.writeText(`${origin.value}/t/${token}`)
  notice.value = 'Copied tracking URL.'
}

function dateLabel(value: string | Date | null) {
  if (!value) {
    return 'Not set'
  }
  const ms = new Date(value).getTime()
  // Business time zone on server and browser alike, so the date hydrates cleanly.
  return Number.isNaN(ms) ? 'Not set' : toBusinessDate(ms)
}
</script>

<template>
  <AppRecordWorkspace
    class="campaign-record [overflow-wrap:anywhere]"
    :loading="pending && !campaign"
  >
    <template #toolbar>
      <NuxtLink
        to="/campaigns"
        class="btn btn-subtle campaign-back"
      >Back to campaigns</NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Campaign
      </p>
      <h1 class="record-identity-name">
        {{ campaign?.name || 'Campaign' }}
      </h1>
      <p class="record-meta">
        {{ campaign ? campaignStatusLabel(campaign.status) : '' }}
        <span v-if="campaign">
          · {{ campaignBudgetLabel(campaign.budgetCents) }}
        </span>
      </p>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this campaign.' }}
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <AppPanel
      v-if="campaign"
      title="Campaign overview"
    >
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <AppBadge :tone="campaignStatusTone(campaign.status)">
          {{ campaignStatusLabel(campaign.status) }}
        </AppBadge>
        <span class="text-sm text-muted">
          {{ dateLabel(campaign.startsAt) }} – {{ dateLabel(campaign.endsAt) }}
        </span>
      </div>
      <p class="whitespace-pre-wrap text-sm">
        {{ campaign.description || 'No objective added.' }}
      </p>
    </AppPanel>
    <AppPanel
      v-if="campaign"
      title="Attribution and outcomes"
      description="The clicks, leads and sales this campaign brought in."
    >
      <CampaignsOutcomes
        :performance="outcomesError ? null : performance ? { ...performance, budgetCents: campaign.budgetCents } : { id: campaign.id, name: campaign.name, clicks: 0, leads: 0, clickToLead: null, opportunities: 0, wonCount: 0, wonOneTimeCents: 0, wonMrrCents: 0, budgetCents: campaign.budgetCents }"
        :budget-cents="campaign.budgetCents"
        :pending="outcomesPending"
        :error="Boolean(outcomesError)"
      />
      <p
        v-if="dashboard?.period?.deletedLeadsCounted"
        class="mt-3 text-xs text-muted"
      >
        Leads you have since deleted are still counted.
      </p>
    </AppPanel>
    <div
      v-if="campaign"
      class="campaign-controls"
    >
      <AppButton
        type="button"
        variant="secondary"
        :aria-expanded="editingDetails"
        aria-controls="campaign-edit"
        @click="toggleDetails"
      >
        {{ editingDetails ? 'Hide details' : 'Edit details' }}
      </AppButton>
      <AppButton
        v-for="status in CAMPAIGN_STATUSES"
        :key="status"
        type="button"
        variant="secondary"
        :disabled="campaign.status === status || saving"
        @click="setStatus(status)"
      >
        {{ campaignStatusLabel(status) }}
      </AppButton>
    </div>
    <form
      v-if="campaign && editingDetails"
      id="campaign-edit"
      class="form-measure space-y-4"
      @submit.prevent="save"
    >
      <AppField
        label="Name"
        required
      >
        <input
          v-model="name"
          class="control"
          required
          maxlength="200"
        >
      </AppField>
      <AppField label="Objective / description">
        <textarea
          v-model="description"
          class="control"
          rows="3"
        />
      </AppField>
      <AppField
        label="Planning budget (USD)"
        hint="What you plan to spend. Actual spending is not tracked here."
      >
        <input
          v-model="budget"
          class="control"
          inputmode="decimal"
        >
      </AppField>
      <AppButton
        type="submit"
        :loading="saving"
      >
        Save
      </AppButton>
    </form>
    <template #tabs>
      <div
        v-if="campaign"
        class="mt-8 grid gap-6 lg:grid-cols-2"
      >
        <AppPanel title="Tracking links">
          <p class="mb-3 text-sm text-muted">
            Make a link for each place you share this campaign, so you can see where its leads come from.
          </p>
          <form
            class="mb-4 space-y-3"
            @submit.prevent="addLink"
          >
            <AppField
              label="Label"
              required
            >
              <input
                v-model="linkLabel"
                class="control"
                required
                placeholder="September IT — Instagram bio"
              >
            </AppField>
            <AppField
              label="Source"
              required
            >
              <select
                v-model="linkSourceId"
                class="control"
                required
              >
                <option value="">
                  Choose a source
                </option>
                <option
                  v-for="source in sources?.filter(row => row.active)"
                  :key="source.id"
                  :value="String(source.id)"
                >
                  {{ source.name }}
                </option>
              </select>
            </AppField>
            <AppButton type="submit">
              Create tracking link
            </AppButton>
          </form>
          <AppAlert v-if="linksError">
            Could not load tracking links.
            <button
              type="button"
              class="underline"
              @click="refreshLinks()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="linksPending"
            label="Loading tracking links"
          />
          <p
            v-else-if="!links?.length"
            class="text-sm text-muted"
          >
            No tracking links yet.
          </p>
          <ul
            v-else
            class="space-y-3 text-sm"
          >
            <li
              v-for="link in links"
              :key="link.id"
              class="border-t border-line pt-3"
            >
              <p class="font-medium">
                {{ link.label }}
              </p>
              <p class="text-muted">
                {{ sourceLabel(link.sourceId) }} · {{ link.clickCount }} clicks · {{ outcomesError ? '—' : (trackingOutcome(link.id)?.leads ?? 0) }} leads · {{ campaignClickToLeadLabel(outcomesError ? null : (trackingOutcome(link.id)?.clickToLead ?? null)) }} · {{ link.active ? 'Active' : 'Inactive' }}
              </p>
              <p class="mt-1 break-all text-xs">
                {{ origin }}/t/{{ link.token }}
              </p>
              <div class="mt-2 flex flex-wrap gap-2">
                <AppButton
                  variant="subtle"
                  @click="copyLink(link.token)"
                >
                  Copy URL
                </AppButton>
                <AppButton
                  variant="secondary"
                  @click="toggleLink(link)"
                >
                  {{ link.active ? 'Deactivate' : 'Activate' }}
                </AppButton>
              </div>
            </li>
          </ul>
        </AppPanel>
        <AppPanel title="Sources">
          <p class="mb-3 text-sm text-muted">
            The places your leads come from. Turning one off keeps it on the leads that already have it.
          </p>
          <form
            class="mb-3 space-y-4"
            @submit.prevent="addSource"
          >
            <input
              v-model="sourceName"
              class="control"
              placeholder="New source name"
              required
            >
            <div class="form-actions">
              <AppButton type="submit">
                Add
              </AppButton>
            </div>
          </form>
          <AppAlert v-if="sourcesError">
            Could not load sources.
            <button
              type="button"
              class="underline"
              @click="refreshSources()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="sourcesPending"
            label="Loading sources"
          />
          <ul
            v-else
            class="space-y-2 text-sm"
          >
            <li
              v-for="source in sources"
              :key="source.id"
            >
              {{ source.name }}
              <span class="text-muted">
                · {{ source.active ? 'Active' : 'Inactive' }}
              </span>
              <button
                type="button"
                class="ml-2 text-xs underline"
                @click="toggleSource(source)"
              >
                {{ source.active ? 'Deactivate' : 'Activate' }}
              </button>
            </li>
          </ul>
        </AppPanel>
      </div>
    </template>
  </AppRecordWorkspace>
</template>

<style scoped>
/* Same left edge as the other record back links (companies, contacts) on a phone. */
.campaign-back {
  margin-left: 0;
  padding-left: 1rem;
  align-self: flex-start;
}

@media (min-width: 640px) {
  .campaign-back {
    padding-left: 1.25rem;
  }
}

.campaign-record :deep(.record-identity-name),
.campaign-record :deep(.record-meta) {
  overflow-wrap: anywhere;
}

.campaign-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 1rem 0;
}
</style>
