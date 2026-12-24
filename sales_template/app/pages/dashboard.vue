<script setup lang="ts">
import { NuxtLink } from '#components'
import { REPORT_RANGE_PRESETS } from '#shared/utils/catalog'
import { leadWaitingText, smsHref, telHref } from '#shared/utils/lead-triage'
import { activityTypeLabel, opportunityStageLabel } from '#shared/utils/pipeline'

definePageMeta({
  layout: 'internal',
  middleware: 'auth',
})

useHead({
  title: 'Dashboard',
})

type WorkActivity = {
  id: number
  description: string
  type: string
  dueAt: string | Date | null
  opportunityId: number | null
  opportunityName: string | null
  leadId: number | null
  leadName: string | null
  accountId: number | null
}

type Dashboard = {
  current: {
    openOpportunityCount: number
    openPipelineOneTimeCents: number
    openPipelineMrrCents: number
    leadsByStage: Record<string, number>
    activities: { overdue: number, dueToday: number, upcoming: number, open: number }
  }
  period: {
    newLeads: number
    newOpportunities: number
    wonCount: number
    lostCount: number
    wonOneTimeCents: number
    wonMrrCents: number
    winRate: number | null
    leadToOpportunity: number | null
    deletedLeadsCounted?: boolean
  }
  sources: Array<{ id: number | null, name: string, leads: number, opportunities: number, wonCount: number, lostCount: number, wonOneTimeCents: number, wonMrrCents: number }>
  campaigns: Array<{ id: number, name: string, clicks: number, leads: number, clickToLead: number | null, opportunities: number, wonCount: number, wonOneTimeCents: number, wonMrrCents: number, budgetCents: number | null }>
  trackingLinks: Array<{ id: number, label: string, clicks: number, leads: number, clickToLead: number | null }>
  proposals: { draft: number, issued: number, sent: number, accepted: number, declined: number, pastValidThrough: number }
  work: {
    overdue: WorkActivity[]
    dueToday: WorkActivity[]
    openOpportunities: Array<{
      id: number
      name: string
      companyName: string
      stage: string
      amountCents: number
      mrrCents: number
      nextActivity: { description: string, type: string, dueAt: string | Date | null, bucket: string } | null
    }>
  }
  waitingLeads?: {
    total: number
    items: Array<{
      id: number
      displayName: string
      askedAbout: string
      createdAt: string | Date | null
      phone: string | null
    }>
  }
}

const { user } = useUserSession()
const canSeeLeads = computed(() => user.value?.role === 'ADMIN' || user.value?.role === 'STAFF')

const preset = ref('this_month')
const start = ref('')
const end = ref('')
const query = computed(() => ({
  preset: preset.value,
  start: preset.value === 'custom' ? start.value || undefined : undefined,
  end: preset.value === 'custom' ? end.value || undefined : undefined,
}))
const { data, error, pending } = await useFetch<Dashboard>('/api/dashboard', { query })

function pct(value: number | null) {
  if (value == null) {
    return '—'
  }
  return `${Math.round(value * 1000) / 10}%`
}

function usd(cents: number) {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function dueLabel(value: string | Date | null) {
  if (!value) {
    return 'No due date'
  }
  return new Date(value).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

const nowMs = ref<number | null>(null)
onMounted(() => {
  nowMs.value = Date.now()
})

function waitingLabel(createdAt: string | Date | null) {
  if (nowMs.value === null) {
    return ''
  }
  const waiting = leadWaitingText(createdAt, nowMs.value)
  return waiting ? `Waiting ${waiting}` : ''
}

const showMonthly = computed(() => {
  const d = data.value
  if (!d) {
    return false
  }
  return d.current.openPipelineMrrCents !== 0 || d.period.wonMrrCents !== 0
})

const waitingLeadsPath = '/leads?stage=new&screening=real'

function recordLink(activity: WorkActivity) {
  if (activity.opportunityId) {
    return {
      to: `/opportunities/${activity.opportunityId}`,
      label: activity.opportunityName || 'Opportunity',
    }
  }
  if (activity.leadId) {
    return {
      to: `/leads/${activity.leadId}`,
      label: activity.leadName || 'Lead',
    }
  }
  if (activity.accountId) {
    return {
      to: `/companies/${activity.accountId}`,
      label: 'Company',
    }
  }
  return null
}

const sourceRows = computed(() => (data.value?.sources ?? [])
  .filter(row => row.leads || row.opportunities || row.wonCount || row.name === 'Unattributed'))

const metricGroups = computed(() => {
  const d = data.value
  if (!d) {
    return []
  }
  return [
    {
      title: 'Leads now',
      to: '/leads',
      rows: [
        { label: 'New', value: d.current.leadsByStage.new },
        { label: 'Contacted', value: d.current.leadsByStage.contacted },
        { label: 'Qualified', value: d.current.leadsByStage.qualified },
      ],
    },
    {
      title: 'Activity queue',
      to: '/activities',
      rows: [
        { label: 'Overdue', value: d.current.activities.overdue },
        { label: 'Due today', value: d.current.activities.dueToday },
        { label: 'Upcoming', value: d.current.activities.upcoming },
        { label: 'Open', value: d.current.activities.open },
      ],
    },
    {
      title: 'Period outcomes',
      to: undefined,
      span: 'sm:col-span-2',
      rows: [
        { label: 'New leads', value: d.period.newLeads },
        { label: 'New opportunities', value: d.period.newOpportunities },
        { label: 'Won / Lost', value: `${d.period.wonCount} / ${d.period.lostCount}` },
        { label: 'Win rate', value: pct(d.period.winRate) },
        { label: 'Won one-time', value: usd(d.period.wonOneTimeCents) },
        ...(showMonthly.value ? [{ label: 'Won per month', value: usd(d.period.wonMrrCents) }] : []),
      ],
      note: d.period.deletedLeadsCounted
        ? `Lead to job ${pct(d.period.leadToOpportunity)}. Deleted leads in this period are still counted. An inquiry that never answered was still an inquiry.`
        : `Lead to job ${pct(d.period.leadToOpportunity)}`,
    },
    {
      title: 'Proposals now',
      to: '/proposals',
      span: 'sm:col-span-3',
      wide: true,
      rows: [
        { label: 'Draft', value: d.proposals.draft },
        { label: 'Issued', value: d.proposals.issued },
        { label: 'Sent', value: d.proposals.sent },
        { label: 'Accepted', value: d.proposals.accepted },
        { label: 'Declined', value: d.proposals.declined },
        { label: 'Past valid-through', value: d.proposals.pastValidThrough },
      ],
    },
  ]
})

const presetLabel: Record<string, string> = {
  this_month: 'This month',
  last_month: 'Last month',
  last_30_days: 'Last 30 days',
  this_quarter: 'This quarter',
  this_year: 'This year',
  custom: 'Custom range',
}
</script>

<template>
  <section class="space-y-6">
    <AppPageHeader
      title="Dashboard"
      description="New website requests come first. Then overdue work and what is due today."
    />
    <AppAlert v-if="error">
      Could not load the dashboard. Check the reporting period below, or refresh and try again.
    </AppAlert>
    <SalesLoading
      v-else-if="pending && !data"
      label="Loading dashboard"
    />
    <template v-else-if="data">
      <template v-if="canSeeLeads && data.waitingLeads">
        <p
          v-if="!data.waitingLeads.total"
          class="text-sm text-muted"
        >
          No new leads waiting for a first call.
        </p>
        <AppPanel
          v-else
          title="New leads waiting"
        >
          <template #actions>
            <NuxtLink
              :to="waitingLeadsPath"
              class="text-sm font-medium text-brand-700"
            >
              See waiting leads
            </NuxtLink>
          </template>
          <SalesRowGroup
            as="ul"
            title="Waiting for a first call"
            :count="data.waitingLeads.total"
          >
            <li
              v-for="lead in data.waitingLeads.items"
              :key="lead.id"
              class="sales-row"
            >
              <div class="w-full min-w-0 space-y-1.5">
                <NuxtLink
                  :to="`/leads/${lead.id}`"
                  class="sales-row-title [overflow-wrap:anywhere] hover:underline"
                >
                  {{ lead.displayName }}
                </NuxtLink>
                <p class="sales-row-meta [overflow-wrap:anywhere]">
                  {{ lead.askedAbout }}
                  <span v-if="waitingLabel(lead.createdAt)"> · {{ waitingLabel(lead.createdAt) }}</span>
                </p>
                <div
                  v-if="lead.phone"
                  class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
                >
                  <a
                    :href="telHref(lead.phone)"
                    class="inline-flex min-h-11 items-center text-brand-700 underline-offset-2 hover:underline sm:min-h-0"
                    :aria-label="`Call ${lead.displayName}`"
                  >Call</a>
                  <a
                    :href="smsHref(lead.phone)"
                    class="inline-flex min-h-11 items-center text-brand-700 underline-offset-2 hover:underline sm:min-h-0"
                    :aria-label="`Text ${lead.displayName}`"
                  >Text</a>
                </div>
              </div>
            </li>
          </SalesRowGroup>
          <p
            v-if="data.waitingLeads.total > data.waitingLeads.items.length"
            class="mt-3 text-sm"
          >
            <NuxtLink
              :to="waitingLeadsPath"
              class="font-medium text-brand-700"
            >
              {{ data.waitingLeads.total - data.waitingLeads.items.length }} more waiting
            </NuxtLink>
          </p>
        </AppPanel>
      </template>

      <div class="stat-grid">
        <NuxtLink
          to="/activities?queue=overdue"
          class="stat-cell stat-link"
        >
          <p class="text-sm text-muted">
            Overdue activities
          </p>
          <p class="mt-1 font-display text-2xl font-semibold tabular-nums">
            {{ data.current.activities.overdue }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/activities?queue=due_today"
          class="stat-cell stat-link"
        >
          <p class="text-sm text-muted">
            Due today
          </p>
          <p class="mt-1 font-display text-2xl font-semibold tabular-nums">
            {{ data.current.activities.dueToday }}
          </p>
        </NuxtLink>
        <NuxtLink
          to="/opportunities"
          class="stat-cell stat-link"
        >
          <p class="text-sm text-muted">
            Open opportunities
          </p>
          <p class="mt-1 font-display text-2xl font-semibold tabular-nums">
            {{ data.current.openOpportunityCount }}
          </p>
        </NuxtLink>
      </div>

      <AppPanel title="Work today">
        <div class="grid gap-6">
          <SalesRowGroup
            title="Overdue"
            :count="data.current.activities.overdue"
            as="ul"
          >
            <template #actions>
              <NuxtLink
                to="/activities?queue=overdue"
                class="text-sm font-medium text-brand-700"
              >
                Open overdue queue
              </NuxtLink>
            </template>
            <li
              v-for="activity in data.work.overdue"
              :key="activity.id"
              class="sales-row"
            >
              <div class="min-w-0">
                <p class="sales-row-title">
                  {{ activity.description }}
                </p>
                <p class="sales-row-meta">
                  {{ activityTypeLabel(activity.type) }}
                  · {{ dueLabel(activity.dueAt) }}
                  <template v-if="recordLink(activity)">
                    ·
                    <NuxtLink
                      :to="recordLink(activity)?.to"
                      class="font-medium text-brand-700"
                    >
                      {{ recordLink(activity)?.label }}
                    </NuxtLink>
                  </template>
                  <span v-else>
                    · Unattached
                  </span>
                </p>
              </div>
            </li>
            <li
              v-if="!data.work.overdue.length"
              class="sales-row"
            >
              <p class="text-sm text-muted">
                Nothing overdue.
              </p>
            </li>
          </SalesRowGroup>
          <SalesRowGroup
            title="Due today"
            :count="data.current.activities.dueToday"
            as="ul"
          >
            <template #actions>
              <NuxtLink
                to="/activities?queue=due_today"
                class="text-sm font-medium text-brand-700"
              >
                Open due-today queue
              </NuxtLink>
            </template>
            <li
              v-for="activity in data.work.dueToday"
              :key="activity.id"
              class="sales-row"
            >
              <div class="min-w-0">
                <p class="sales-row-title">
                  {{ activity.description }}
                </p>
                <p class="sales-row-meta">
                  {{ activityTypeLabel(activity.type) }}
                  · {{ dueLabel(activity.dueAt) }}
                  <template v-if="recordLink(activity)">
                    ·
                    <NuxtLink
                      :to="recordLink(activity)?.to"
                      class="font-medium text-brand-700"
                    >
                      {{ recordLink(activity)?.label }}
                    </NuxtLink>
                  </template>
                  <span v-else>
                    · Unattached
                  </span>
                </p>
              </div>
            </li>
            <li
              v-if="!data.work.dueToday.length"
              class="sales-row"
            >
              <p class="text-sm text-muted">
                Nothing due today.
              </p>
            </li>
          </SalesRowGroup>
          <SalesRowGroup
            title="Active opportunities"
            :count="data.current.openOpportunityCount"
            as="ul"
          >
            <li
              v-for="opportunity in data.work.openOpportunities"
              :key="opportunity.id"
              class="sales-row"
            >
              <div class="min-w-0">
                <NuxtLink
                  :to="`/opportunities/${opportunity.id}`"
                  class="sales-row-title text-brand-700"
                >
                  {{ opportunity.name }}
                </NuxtLink>
                <p class="sales-row-meta">
                  {{ opportunity.companyName }}
                  · {{ opportunityStageLabel(opportunity.stage) }}
                  · {{ opportunity.nextActivity ? activityTypeLabel(opportunity.nextActivity.type) : 'No next action' }}
                </p>
              </div>
            </li>
            <li
              v-if="!data.work.openOpportunities.length"
              class="sales-row"
            >
              <p class="text-sm text-muted">
                No open opportunities.
              </p>
            </li>
          </SalesRowGroup>
        </div>
      </AppPanel>
    </template>

    <AppPanel
      title="Reporting"
      description="These dates apply to new leads, new jobs, and wins. Open work stays as it is now."
    >
      <div class="flex flex-wrap items-end gap-3">
        <AppField label="Period">
          <select
            v-model="preset"
            class="control"
          >
            <option
              v-for="code in REPORT_RANGE_PRESETS"
              :key="code"
              :value="code"
            >
              {{ presetLabel[code] }}
            </option>
          </select>
        </AppField>
        <AppField
          v-if="preset === 'custom'"
          label="Start"
        >
          <input
            v-model="start"
            class="control"
            type="date"
          >
        </AppField>
        <AppField
          v-if="preset === 'custom'"
          label="End"
        >
          <input
            v-model="end"
            class="control"
            type="date"
          >
        </AppField>
      </div>
    </AppPanel>

    <template v-if="data && !error">
      <div class="stat-grid">
        <NuxtLink
          to="/opportunities"
          class="stat-cell stat-link"
        >
          <p class="text-sm text-muted">
            Open pipeline (one-time)
          </p>
          <p class="mt-1 font-display text-2xl font-semibold tabular-nums">
            {{ usd(data.current.openPipelineOneTimeCents) }}
          </p>
        </NuxtLink>
        <NuxtLink
          v-if="showMonthly"
          to="/opportunities"
          class="stat-cell stat-link"
        >
          <p class="text-sm text-muted">
            Open pipeline per month
          </p>
          <p class="mt-1 font-display text-2xl font-semibold tabular-nums">
            {{ usd(data.current.openPipelineMrrCents) }}
          </p>
        </NuxtLink>
        <component
          :is="group.to ? NuxtLink : 'div'"
          v-for="group in metricGroups"
          :key="group.title"
          :to="group.to"
          class="stat-cell"
          :class="[group.to ? 'stat-link' : '', group.span]"
        >
          <p class="text-sm font-semibold text-navy-900">
            {{ group.title }}
          </p>
          <dl
            class="mt-2 text-sm"
            :class="group.wide ? 'grid gap-x-12 gap-y-1 sm:grid-cols-3' : 'space-y-1'"
          >
            <div
              v-for="row in group.rows"
              :key="row.label"
              class="flex items-baseline justify-between gap-4"
            >
              <dt class="min-w-0 text-muted">
                {{ row.label }}
              </dt>
              <dd class="shrink-0 tabular-nums">
                {{ row.value }}
              </dd>
            </div>
          </dl>
          <p
            v-if="group.note"
            class="mt-2 text-xs text-muted"
          >
            {{ group.note }}
          </p>
        </component>
      </div>
      <AppPanel title="Where the work came from">
        <div class="table-wrap table-flush">
          <table class="data-table">
            <thead>
              <tr>
                <th>Source</th>
                <th class="num">
                  Leads
                </th>
                <th class="num">
                  Opportunities
                </th>
                <th class="num">
                  Won
                </th>
                <th class="num">
                  One-time
                </th>
                <th
                  v-if="showMonthly"
                  class="num"
                >
                  Per month
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="source in sourceRows"
                :key="String(source.id)"
              >
                <td>{{ source.name }}</td>
                <td class="num">
                  {{ source.leads }}
                </td>
                <td class="num">
                  {{ source.opportunities }}
                </td>
                <td class="num">
                  {{ source.wonCount }}
                </td>
                <td class="num">
                  {{ usd(source.wonOneTimeCents) }}
                </td>
                <td
                  v-if="showMonthly"
                  class="num"
                >
                  {{ usd(source.wonMrrCents) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-if="data.period.deletedLeadsCounted"
          class="mt-3 text-xs text-muted"
        >
          Deleted leads in this period are still counted. An inquiry that never answered was still an inquiry.
        </p>
      </AppPanel>
      <AppPanel title="Campaign performance">
        <AppEmpty
          v-if="!data.campaigns.length"
          bare
          title="No campaigns yet."
          description="Create a campaign to see its clicks, leads and wins here."
        />
        <div
          v-else
          class="table-wrap table-flush"
        >
          <table class="data-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th class="num">
                  Clicks
                </th>
                <th class="num">
                  Leads
                </th>
                <th class="num">
                  Click to lead
                </th>
                <th class="num">
                  Won
                </th>
                <th class="num">
                  One-time
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="campaign in data.campaigns"
                :key="campaign.id"
              >
                <td>
                  <NuxtLink :to="`/campaigns/${campaign.id}`">
                    {{ campaign.name }}
                  </NuxtLink>
                </td>
                <td class="num">
                  {{ campaign.clicks }}
                </td>
                <td class="num">
                  {{ campaign.leads }}
                </td>
                <td class="num">
                  {{ pct(campaign.clickToLead) }}
                </td>
                <td class="num">
                  {{ campaign.wonCount }}
                </td>
                <td class="num">
                  {{ usd(campaign.wonOneTimeCents) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-if="data.period.deletedLeadsCounted"
          class="mt-3 text-xs text-muted"
        >
          Deleted leads in this period are still counted. An inquiry that never answered was still an inquiry.
        </p>
      </AppPanel>
      <AppPanel title="Tracking link clicks">
        <AppEmpty
          v-if="!data.trackingLinks.length"
          bare
          title="No tracking links yet."
          description="Add a tracking link to a campaign to count its clicks here."
        />
        <div
          v-else
          class="table-wrap table-flush"
        >
          <table class="data-table">
            <thead>
              <tr>
                <th>Link</th>
                <th class="num">
                  Clicks
                </th>
                <th class="num">
                  Leads
                </th>
                <th class="num">
                  Click to lead
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="link in data.trackingLinks"
                :key="link.id"
              >
                <td>{{ link.label }}</td>
                <td class="num">
                  {{ link.clicks }}
                </td>
                <td class="num">
                  {{ link.leads }}
                </td>
                <td class="num">
                  {{ pct(link.clickToLead) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </AppPanel>
    </template>
    <p class="text-xs text-muted">
      Lead counts from New through Converted are current. Campaign budget is a planning number.
    </p>
  </section>
</template>
