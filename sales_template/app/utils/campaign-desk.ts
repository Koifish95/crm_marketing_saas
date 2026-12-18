/**
 * Pure helpers for the Campaigns list and detail (issue #10).
 * No Vue, no fetch: filters, labels, create/save payloads and outcome copy.
 */
import { campaignStatusLabel, isCampaignStatus } from '#shared/utils/catalog'
import { formatUsdGrouped } from '#shared/utils/money'

export type CampaignListRow = {
  id: number
  name: string
  description?: string | null
  status: string
  budgetCents: number | null
}

export type CampaignPerformance = {
  id: number
  name: string
  clicks: number
  leads: number
  clickToLead: number | null
  opportunities: number
  wonCount: number
  lostCount?: number
  wonOneTimeCents: number
  wonMrrCents: number
  budgetCents: number | null
  openOneTimeCents?: number
  openMrrCents?: number
}

export type TrackingOutcome = {
  id: number
  label: string
  campaignId: number
  sourceId: number
  clicks: number
  leads: number
  clickToLead: number | null
}

/** Same dollar-to-cents conversion the campaign save form already used. */
export function campaignBudgetCentsFromDollars(budget: string): number | null {
  const dollars = budget.trim()
  return dollars ? Math.round(Number(dollars) * 100) : null
}

export function campaignBudgetDollarsFromCents(cents: number | null | undefined) {
  return cents != null ? String(cents / 100) : ''
}

export function campaignListQuery(search: string, status: string) {
  return {
    search: search.trim() || undefined,
    status: isCampaignStatus(status) ? status : undefined,
  }
}

export function campaignDetailPath(id: number) {
  return `/campaigns/${id}`
}

export function campaignCreateError(name: string) {
  const trimmed = name.trim()
  if (!trimmed) {
    return 'Campaign name is required.'
  }
  if (trimmed.length > 200) {
    return 'Campaign name must be 200 characters or fewer.'
  }
  return ''
}

export function campaignCreateBody(name: string) {
  return { name: name.trim(), status: 'draft' as const }
}

export function campaignSaveBody(input: { name: string, description: string, budget: string }) {
  return {
    name: input.name,
    description: input.description,
    budgetCents: campaignBudgetCentsFromDollars(input.budget),
  }
}

export function campaignBudgetLabel(cents: number | null | undefined) {
  if (cents == null) {
    return 'No planning budget'
  }
  return formatUsdGrouped(cents)
}

export function campaignClickToLeadLabel(value: number | null | undefined) {
  if (value == null) {
    return '—'
  }
  return `${Math.round(value * 1000) / 10}%`
}

export function campaignPerformanceFor(id: number, rows: CampaignPerformance[] | null | undefined) {
  return rows?.find(row => row.id === id) ?? null
}

export function campaignTrackingFor(campaignId: number, rows: TrackingOutcome[] | null | undefined) {
  return (rows ?? []).filter(row => row.campaignId === campaignId)
}

export function campaignOutcomeSummary(perf: CampaignPerformance | null) {
  if (!perf) {
    return 'Outcomes unavailable'
  }
  return `${perf.clicks} clicks · ${perf.leads} leads · ${perf.wonCount} won`
}

export function campaignStatusTone(status: string) {
  if (status === 'active') {
    return 'success' as const
  }
  if (status === 'completed') {
    return 'brand' as const
  }
  if (status === 'archived') {
    return 'muted' as const
  }
  return 'neutral' as const
}

export function campaignHasListFilters(search: string, status: string) {
  return Boolean(search.trim() || isCampaignStatus(status))
}

export { campaignStatusLabel }
