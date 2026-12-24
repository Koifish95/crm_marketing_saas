<script setup lang="ts">
import { CAMPAIGN_STATUSES, campaignStatusLabel } from '#shared/utils/catalog'
import {
  campaignBudgetLabel,
  campaignCreateBody,
  campaignCreateError,
  campaignDetailPath,
  campaignHasListFilters,
  campaignListQuery,
  campaignOutcomeSummary,
  campaignPerformanceFor,
  campaignStatusTone,
  type CampaignListRow,
  type CampaignPerformance,
} from '~/utils/campaign-desk'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Campaigns',
})

type IntakeConfig = { enabled: boolean, unavailableText: string }
type DashboardCampaigns = { campaigns: CampaignPerformance[], period?: { deletedLeadsCounted?: boolean } }

const route = useRoute()
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const status = ref(typeof route.query.status === 'string' ? route.query.status : '')
const name = ref('')
const errorMessage = ref('')
const saving = ref(false)
const toggling = ref(false)
const creating = ref(false)

const query = computed(() => campaignListQuery(search.value, status.value))
const filtered = computed(() => campaignHasListFilters(search.value, status.value))
const { data: campaigns, error, pending, refresh } = await useFetch<CampaignListRow[]>('/api/campaigns', { query })
const { data: intake, refresh: refreshIntake } = await useFetch<IntakeConfig>('/api/settings/intake')
const { data: dashboard, error: outcomesError, pending: outcomesPending, refresh: refreshOutcomes } = await useFetch<DashboardCampaigns>('/api/dashboard', {
  query: { preset: 'this_year' },
})

function performanceFor(id: number) {
  return campaignPerformanceFor(id, dashboard.value?.campaigns)
}

async function create() {
  errorMessage.value = campaignCreateError(name.value)
  if (errorMessage.value) {
    return
  }
  saving.value = true
  try {
    const created = await $fetch<CampaignListRow>('/api/campaigns', {
      method: 'POST',
      body: campaignCreateBody(name.value),
    })
    name.value = ''
    await refresh()
    await navigateTo(campaignDetailPath(created.id))
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that campaign.'
  } finally {
    saving.value = false
  }
}

async function toggleIntake() {
  toggling.value = true
  try {
    await $fetch('/api/settings/intake', {
      method: 'PATCH',
      body: { enabled: !intake.value?.enabled },
    })
    await refreshIntake()
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not update public intake.'
  } finally {
    toggling.value = false
  }
}

watch([search, status], () => {
  const next: Record<string, string> = {}
  if (search.value.trim()) {
    next.search = search.value.trim()
  }
  if (status.value) {
    next.status = status.value
  }
  navigateTo({ path: '/campaigns', query: next }, { replace: true })
})
</script>

<template>
  <section class="campaign-desk space-y-6 [overflow-wrap:anywhere]">
    <AppPageHeader
      title="Campaigns"
      description="Bounded marketing campaigns. Tracking links encode Campaign + Source. Public intake can be turned off without taking the CRM down."
    >
      <template #actions>
        <AppButton
          type="button"
          variant="secondary"
          :aria-expanded="creating"
          aria-controls="campaign-create"
          @click="creating = !creating"
        >
          {{ creating ? 'Cancel' : 'New campaign' }}
        </AppButton>
      </template>
    </AppPageHeader>
    <AppAlert v-if="error || errorMessage">
      {{ errorMessage || 'Could not load campaigns.' }}
      <button
        v-if="error"
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
    </AppAlert>
    <AppPanel title="Public intake">
      <p class="mb-3 text-sm text-muted">
        Untracked form: /inquire. Tracked links use /t/{token}.
        {{ intake?.enabled ? 'Intake is accepting submissions.' : (intake?.unavailableText || 'Intake is off.') }}
      </p>
      <AppButton
        :loading="toggling"
        variant="secondary"
        @click="toggleIntake"
      >
        {{ intake?.enabled ? 'Disable public intake' : 'Enable public intake' }}
      </AppButton>
    </AppPanel>
    <AppPanel
      v-if="creating"
      id="campaign-create"
      title="New campaign"
    >
      <form
        class="grid gap-4 sm:grid-cols-2"
        @submit.prevent="create"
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
        <div class="sm:col-span-2 form-actions">
          <AppButton
            type="submit"
            :loading="saving"
          >
            Create campaign
          </AppButton>
        </div>
      </form>
    </AppPanel>
    <div class="grid gap-3 sm:grid-cols-2">
      <AppField label="Search">
        <input
          v-model="search"
          class="control"
          placeholder="Search campaigns"
          type="search"
          maxlength="200"
        >
      </AppField>
      <AppField label="Status">
        <select
          v-model="status"
          class="control"
        >
          <option value="">
            All
          </option>
          <option
            v-for="code in CAMPAIGN_STATUSES"
            :key="code"
            :value="code"
          >
            {{ campaignStatusLabel(code) }}
          </option>
        </select>
      </AppField>
    </div>
    <SalesLoading
      v-if="pending"
      label="Loading campaigns"
    />
    <AppEmpty
      v-else-if="!error && !campaigns?.length"
      :title="filtered ? 'No matching campaigns' : 'No campaigns yet'"
      :description="filtered ? 'Try another search or status.' : 'Create a campaign to start tracking sources and outcomes.'"
    />
    <ul
      v-else-if="!error"
      class="record-list"
    >
      <li
        v-for="campaign in campaigns"
        :key="campaign.id"
        class="record-item"
      >
        <div class="record-row">
          <div>
            <NuxtLink
              :to="campaignDetailPath(campaign.id)"
              class="record-item-title"
            >
              {{ campaign.name }}
            </NuxtLink>
            <p class="record-item-meta">
              {{ campaignBudgetLabel(campaign.budgetCents) }}
            </p>
            <p class="record-item-meta">
              {{ outcomesPending ? 'Loading outcomes…' : campaignOutcomeSummary(performanceFor(campaign.id)) }}
            </p>
          </div>
          <AppBadge :tone="campaignStatusTone(campaign.status)">
            {{ campaignStatusLabel(campaign.status) }}
          </AppBadge>
        </div>
      </li>
    </ul>
    <p
      v-if="dashboard?.period?.deletedLeadsCounted"
      class="text-xs text-muted"
    >
      Deleted leads in this period are still counted. An inquiry that never answered was still an inquiry.
    </p>
    <AppAlert
      v-if="outcomesError"
      tone="warning"
    >
      Could not load campaign outcomes.
      <button
        type="button"
        class="underline"
        @click="refreshOutcomes()"
      >
        Retry
      </button>
    </AppAlert>
    <p class="text-xs text-muted">
      Lifecycle {{ CAMPAIGN_STATUSES.map(campaignStatusLabel).join(' → ') }}. A campaign may span multiple sources.
    </p>
  </section>
</template>

<style scoped>
.campaign-desk :deep(.record-item-title),
.campaign-desk :deep(.record-item-meta) {
  overflow-wrap: anywhere;
}
</style>
