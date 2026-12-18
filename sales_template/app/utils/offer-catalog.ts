/**
 * Pure helpers for the Offers catalog and detail (issue #10).
 * Pricing conversion stays Math.round(Number(price || '0') * 100).
 */
import { isOfferPricingType, offerPricingTypeLabel } from '#shared/utils/catalog'
import { formatUsdGrouped } from '#shared/utils/money'

export type OfferCatalogRow = {
  id: number
  name: string
  description: string | null
  pricingType: string
  defaultUnitPriceCents: number
  active: boolean
}

export type OfferCatalogFilters = {
  search: string
  pricingType: string
  active: '' | 'true' | 'false'
}

/** Same conversion the offer create and save forms already used. */
export function offerPriceCentsFromDollars(price: string) {
  return Math.round(Number(price || '0') * 100)
}

export function offerPriceDollarsFromCents(cents: number) {
  return String(cents / 100)
}

export function offerDetailPath(id: number) {
  return `/offers/${id}`
}

export function offerCreateError(name: string, price: string) {
  if (!name.trim()) {
    return 'Offer name is required.'
  }
  if (name.trim().length > 200) {
    return 'Offer name must be 200 characters or fewer.'
  }
  if (!price.trim()) {
    return 'Default price is required.'
  }
  const cents = offerPriceCentsFromDollars(price)
  if (!Number.isFinite(cents) || !Number.isInteger(cents) || cents < 0) {
    return 'Default price must be zero or more.'
  }
  return ''
}

export function offerSaveError(name: string, price: string) {
  return offerCreateError(name, price)
}

export function offerCreateBody(input: { name: string, pricingType: string, price: string }) {
  return {
    name: input.name,
    pricingType: input.pricingType,
    defaultUnitPriceCents: offerPriceCentsFromDollars(input.price),
  }
}

export function offerSaveBody(input: {
  name: string
  description: string
  pricingType: string
  price: string
  active: boolean
}) {
  return {
    name: input.name,
    description: input.description,
    pricingType: input.pricingType,
    defaultUnitPriceCents: offerPriceCentsFromDollars(input.price),
    active: input.active,
  }
}

export function offerPriceLabel(offer: Pick<OfferCatalogRow, 'pricingType' | 'defaultUnitPriceCents'>) {
  const amount = formatUsdGrouped(offer.defaultUnitPriceCents)
  return offer.pricingType === 'monthly' ? `${amount} / month` : amount
}

export function offerHasCatalogFilters(filters: OfferCatalogFilters) {
  return Boolean(filters.search.trim() || filters.pricingType || filters.active)
}

export function offerListQuery(search: string, active: string) {
  return {
    search: search.trim() || undefined,
    active: active === 'true' || active === 'false' ? active : undefined,
  }
}

function byPriceThenName(a: OfferCatalogRow, b: OfferCatalogRow) {
  return a.defaultUnitPriceCents - b.defaultUnitPriceCents || a.name.localeCompare(b.name)
}

export function filterOfferCatalog(offers: OfferCatalogRow[], filters: OfferCatalogFilters) {
  const search = filters.search.trim().toLowerCase()
  return offers.filter((row) => {
    if (filters.pricingType && row.pricingType !== filters.pricingType) {
      return false
    }
    if (filters.active === 'true' && !row.active) {
      return false
    }
    if (filters.active === 'false' && row.active) {
      return false
    }
    if (search && !row.name.toLowerCase().includes(search) && !(row.description ?? '').toLowerCase().includes(search)) {
      return false
    }
    return true
  })
}

export function groupOfferCatalog(offers: OfferCatalogRow[]) {
  const monthly = offers.filter(row => row.pricingType === 'monthly').sort(byPriceThenName)
  const oneTime = offers.filter(row => row.pricingType === 'one_time').sort(byPriceThenName)
  const other = offers.filter(row => row.pricingType !== 'monthly' && row.pricingType !== 'one_time').sort(byPriceThenName)
  return [
    { key: 'monthly', title: offerPricingTypeLabel('monthly'), rows: monthly },
    { key: 'one_time', title: offerPricingTypeLabel('one_time'), rows: oneTime },
    ...(other.length ? [{ key: 'other', title: 'Other', rows: other }] : []),
  ]
}

export function offerStatusLabel(active: boolean) {
  return active ? 'Active' : 'Inactive'
}

export { isOfferPricingType, offerPricingTypeLabel }
