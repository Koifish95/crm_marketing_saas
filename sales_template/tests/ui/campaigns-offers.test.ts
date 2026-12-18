import { afterEach, describe, expect, it } from 'vitest'
import {
  campaignBudgetCentsFromDollars,
  campaignCreateBody,
  campaignCreateError,
  campaignDetailPath,
  campaignHasListFilters,
  campaignListQuery,
  campaignOutcomeSummary,
  campaignPerformanceFor,
  campaignSaveBody,
  campaignTrackingFor,
} from '../../app/utils/campaign-desk'
import {
  filterOfferCatalog,
  groupOfferCatalog,
  offerCreateBody,
  offerCreateError,
  offerDetailPath,
  offerPriceCentsFromDollars,
  offerPriceDollarsFromCents,
  offerPriceLabel,
  offerSaveBody,
} from '../../app/utils/offer-catalog'
import { createCampaignSchema, createOfferSchema, patchOfferSchema } from '../../shared/schemas/sales'
import {
  createCampaign,
  createSource,
  createTrackingLink,
  listCampaigns,
  listSources,
  recordTrackingClick,
  updateCampaign,
} from '../../server/services/acquisition'
import {
  addOpportunityLine,
  createOffer,
  listOffers,
  listOpportunityLines,
  updateOffer,
} from '../../server/services/commercial'
import { submitPublicIntake, writePublicIntakeConfig } from '../../server/services/public-intake'
import { salesDashboard } from '../../server/services/reporting'
import { createCompany, createOpportunity } from '../../server/services/sales'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

describe('campaign desk helpers', () => {
  it('keeps list and detail paths, create payload and budget conversion', () => {
    expect(campaignDetailPath(12)).toBe('/campaigns/12')
    expect(campaignCreateBody('  Spring push  ')).toEqual({ name: 'Spring push', status: 'draft' })
    expect(campaignBudgetCentsFromDollars('')).toBeNull()
    expect(campaignBudgetCentsFromDollars('19.995')).toBe(2000)
    expect(campaignSaveBody({ name: 'Launch', description: 'Q1', budget: '12.5' })).toEqual({
      name: 'Launch',
      description: 'Q1',
      budgetCents: 1250,
    })
    expect(campaignListQuery('  ads ', 'active')).toEqual({ search: 'ads', status: 'active' })
    expect(campaignListQuery('', 'nope')).toEqual({ search: undefined, status: undefined })
    expect(campaignHasListFilters('', '')).toBe(false)
    expect(campaignCreateError('')).toBe('Campaign name is required.')
    expect(campaignCreateError('ok')).toBe('')
  })

  it('maps dashboard rows onto a campaign and its tracking links', () => {
    const rows = [{
      id: 4,
      name: 'Launch',
      clicks: 10,
      leads: 2,
      clickToLead: 0.2,
      opportunities: 1,
      wonCount: 1,
      wonOneTimeCents: 50000,
      wonMrrCents: 0,
      budgetCents: 10000,
    }]
    expect(campaignPerformanceFor(4, rows)?.leads).toBe(2)
    expect(campaignPerformanceFor(9, rows)).toBeNull()
    expect(campaignOutcomeSummary(rows[0]!)).toBe('10 clicks · 2 leads · 1 won')
    expect(campaignOutcomeSummary(null)).toBe('Outcomes unavailable')
    expect(campaignTrackingFor(4, [
      { id: 1, label: 'A', campaignId: 4, sourceId: 1, clicks: 3, leads: 1, clickToLead: 1 / 3 },
      { id: 2, label: 'B', campaignId: 8, sourceId: 1, clicks: 9, leads: 0, clickToLead: 0 },
    ])).toHaveLength(1)
  })
})

describe('offer catalog helpers', () => {
  it('preserves dollar conversion, labels monthly prices, and groups for comparison', () => {
    expect(offerDetailPath(3)).toBe('/offers/3')
    expect(offerPriceCentsFromDollars('')).toBe(0)
    expect(offerPriceCentsFromDollars('19.995')).toBe(2000)
    expect(offerPriceDollarsFromCents(19900)).toBe('199')
    expect(offerCreateBody({ name: 'Setup', pricingType: 'one_time', price: '500' })).toEqual({
      name: 'Setup',
      pricingType: 'one_time',
      defaultUnitPriceCents: 50000,
    })
    expect(offerSaveBody({
      name: 'Monthly plan',
      description: 'Keep quoted lines',
      pricingType: 'monthly',
      price: '199',
      active: false,
    })).toEqual({
      name: 'Monthly plan',
      description: 'Keep quoted lines',
      pricingType: 'monthly',
      defaultUnitPriceCents: 19900,
      active: false,
    })
    expect(offerPriceLabel({ pricingType: 'monthly', defaultUnitPriceCents: 19900 })).toBe('$199.00 / month')
    expect(offerPriceLabel({ pricingType: 'one_time', defaultUnitPriceCents: 100000 })).toBe('$1,000.00')
    expect(offerCreateError('', '10')).toBe('Offer name is required.')
    expect(offerCreateError('Setup', '')).toBe('Default price is required.')
    expect(offerCreateError('Setup', '12.50')).toBe('')
  })

  it('filters by type and status, then sorts each group by price', () => {
    const offers = [
      { id: 1, name: 'Premium monthly', description: null, pricingType: 'monthly', defaultUnitPriceCents: 39900, active: true },
      { id: 2, name: 'Setup', description: 'Onboarding', pricingType: 'one_time', defaultUnitPriceCents: 100000, active: true },
      { id: 3, name: 'Monthly plan', description: null, pricingType: 'monthly', defaultUnitPriceCents: 19900, active: true },
      { id: 4, name: 'Legacy setup', description: null, pricingType: 'one_time', defaultUnitPriceCents: 25000, active: false },
    ]
    const activeMonthly = filterOfferCatalog(offers, { search: '', pricingType: 'monthly', active: 'true' })
    expect(activeMonthly.map(row => row.name)).toEqual(['Premium monthly', 'Monthly plan'])
    const groups = groupOfferCatalog(filterOfferCatalog(offers, { search: '', pricingType: '', active: '' }))
    expect(groups[0]?.rows.map(row => row.name)).toEqual(['Monthly plan', 'Premium monthly'])
    expect(groups[1]?.rows.map(row => row.name)).toEqual(['Legacy setup', 'Setup'])
  })
})

describe('campaign and offer behavior against the sales database', () => {
  it('rejects blank campaign and offer names and keeps offer cents as integers', () => {
    expect(createCampaignSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(createOfferSchema.safeParse({ name: 'Setup', pricingType: 'one_time', defaultUnitPriceCents: 12.5 }).success).toBe(false)
    expect(patchOfferSchema.safeParse({ defaultUnitPriceCents: -1 }).success).toBe(false)
    expect(createOfferSchema.safeParse({ name: 'Setup', pricingType: 'one_time', defaultUnitPriceCents: 50000 }).success).toBe(true)
  })

  it('lists campaigns by status and shows attribution after a tracked lead', async () => {
    dbHandle = await openTestDatabase()
    const draft = await createCampaign(dbHandle.db, { name: 'Quiet draft' })
    const live = await createCampaign(dbHandle.db, { name: 'Live launch', status: 'active', budgetCents: 25000 })
    await updateCampaign(dbHandle.db, live.id, { description: 'Spring ads' })
    const listed = await listCampaigns(dbHandle.db, { status: 'active' })
    expect(listed.map(row => row.id)).toEqual([live.id])
    expect((await listCampaigns(dbHandle.db, { search: 'draft' })).map(row => row.id)).toEqual([draft.id])

    const sources = await listSources(dbHandle.db, { active: true })
    const facebook = sources.find(row => row.code === 'facebook') ?? await createSource(dbHandle.db, { name: 'Facebook ads' })
    const link = await createTrackingLink(dbHandle.db, {
      campaignId: live.id,
      sourceId: facebook.id,
      label: 'Facebook ad',
    })
    await recordTrackingClick(dbHandle.db, link.token)
    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, await ownerId())
    await submitPublicIntake(dbHandle.db, {
      token: link.token,
      idempotencyKey: 'campaign-desk-12345678',
      values: { firstName: 'Pat', lastName: 'Lee', email: 'pat-campaign@example.com' },
    })
    const report = await salesDashboard(dbHandle.db, { preset: 'this_year' })
    const performance = campaignPerformanceFor(live.id, report.campaigns)
    expect(performance?.clicks).toBe(1)
    expect(performance?.leads).toBe(1)
    expect(campaignTrackingFor(live.id, report.trackingLinks)[0]?.leads).toBe(1)
  })

  it('updates an offer price without rewriting an existing opportunity line', async () => {
    dbHandle = await openTestDatabase()
    const catalog = await listOffers(dbHandle.db)
    const monthly = catalog.find(row => row.pricingType === 'monthly') ?? await createOffer(dbHandle.db, {
      name: 'Care plan',
      pricingType: 'monthly',
      defaultUnitPriceCents: 19900,
    })
    const company = await createCompany(dbHandle.db, { name: 'Quote Co' })
    const opportunity = await createOpportunity(dbHandle.db, {
      accountId: company.id,
      name: 'Quoted deal',
      ownerUserId: await ownerId(),
    })
    const line = await addOpportunityLine(dbHandle.db, {
      opportunityId: opportunity.id,
      offerId: monthly.id,
      quantity: 2,
    })
    expect(line.unitPriceCents).toBe(monthly.defaultUnitPriceCents)
    await updateOffer(dbHandle.db, monthly.id, { defaultUnitPriceCents: 24900, active: false })
    const kept = (await listOpportunityLines(dbHandle.db, opportunity.id)).find(row => row.id === line.id)
    expect(kept?.unitPriceCents).toBe(monthly.defaultUnitPriceCents)
    expect(kept?.mrrCents).toBe(2 * monthly.defaultUnitPriceCents)
    const updated = (await listOffers(dbHandle.db, { active: false })).find(row => row.id === monthly.id)
    expect(updated?.defaultUnitPriceCents).toBe(24900)
    expect(updated?.active).toBe(false)
  })
})
