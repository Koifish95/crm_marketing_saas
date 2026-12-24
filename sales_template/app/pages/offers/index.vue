<script setup lang="ts">
import { OFFER_PRICING_TYPES, offerPricingTypeLabel } from '#shared/utils/catalog'
import {
  filterOfferCatalog,
  groupOfferCatalog,
  offerCreateBody,
  offerCreateError,
  offerDetailPath,
  offerHasCatalogFilters,
  offerListQuery,
  type OfferCatalogFilters,
  type OfferCatalogRow,
} from '~/utils/offer-catalog'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Offers',
})

const route = useRoute()
const name = ref('')
const pricingType = ref('one_time')
const price = ref('')
const errorMessage = ref('')
const saving = ref(false)
const creating = ref(false)
const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const pricingFilter = ref(typeof route.query.pricingType === 'string' ? route.query.pricingType : '')
const activeFilter = ref(typeof route.query.active === 'string' ? route.query.active : '')

const query = computed(() => offerListQuery(search.value, activeFilter.value))
const filters = computed<OfferCatalogFilters>(() => ({
  search: search.value,
  pricingType: pricingFilter.value,
  active: activeFilter.value === 'true' || activeFilter.value === 'false' ? activeFilter.value : '',
}))
const filtered = computed(() => offerHasCatalogFilters(filters.value))
const { data: offers, error, pending, refresh } = await useFetch<OfferCatalogRow[]>('/api/offers', { query })
const visibleOffers = computed(() => filterOfferCatalog(offers.value ?? [], filters.value))
const groups = computed(() => groupOfferCatalog(visibleOffers.value).filter(group => group.rows.length))

async function create() {
  errorMessage.value = offerCreateError(name.value, price.value)
  if (errorMessage.value) {
    return
  }
  saving.value = true
  try {
    const created = await $fetch<OfferCatalogRow>('/api/offers', {
      method: 'POST',
      body: offerCreateBody({
        name: name.value,
        pricingType: pricingType.value,
        price: price.value,
      }),
    })
    name.value = ''
    price.value = ''
    await refresh()
    await navigateTo(offerDetailPath(created.id))
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that offer.'
  } finally {
    saving.value = false
  }
}

watch([search, pricingFilter, activeFilter], () => {
  const next: Record<string, string> = {}
  if (search.value.trim()) {
    next.search = search.value.trim()
  }
  if (pricingFilter.value) {
    next.pricingType = pricingFilter.value
  }
  if (activeFilter.value === 'true' || activeFilter.value === 'false') {
    next.active = activeFilter.value
  }
  navigateTo({ path: '/offers', query: next }, { replace: true })
})
</script>

<template>
  <section class="offer-catalog space-y-6 [overflow-wrap:anywhere]">
    <AppPageHeader
      title="Offers"
      description="The services you sell and their usual prices. Changing an offer does not change opportunities you already priced."
    >
      <template #actions>
        <AppButton
          type="button"
          variant="secondary"
          :aria-expanded="creating"
          aria-controls="offer-create"
          @click="creating = !creating"
        >
          {{ creating ? 'Cancel' : 'New offer' }}
        </AppButton>
      </template>
    </AppPageHeader>
    <AppAlert v-if="error || errorMessage">
      {{ errorMessage || 'Could not load offers.' }}
      <button
        v-if="error"
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
    </AppAlert>
    <AppPanel
      v-if="creating"
      id="offer-create"
      title="New offer"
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
        <AppField label="Type">
          <select
            v-model="pricingType"
            class="control"
          >
            <option
              v-for="type in OFFER_PRICING_TYPES"
              :key="type"
              :value="type"
            >
              {{ offerPricingTypeLabel(type) }}
            </option>
          </select>
        </AppField>
        <AppField
          label="Default price (USD)"
          required
        >
          <input
            v-model="price"
            class="control"
            inputmode="decimal"
            required
          >
        </AppField>
        <div class="sm:col-span-2 form-actions">
          <AppButton
            type="submit"
            :loading="saving"
          >
            Create offer
          </AppButton>
        </div>
      </form>
    </AppPanel>
    <div class="grid gap-3 sm:grid-cols-2">
      <AppField label="Search">
        <input
          v-model="search"
          class="control"
          placeholder="Search offers"
          type="search"
          maxlength="200"
        >
      </AppField>
      <AppField label="Pricing type">
        <select
          v-model="pricingFilter"
          class="control"
        >
          <option value="">
            All types
          </option>
          <option
            v-for="type in OFFER_PRICING_TYPES"
            :key="type"
            :value="type"
          >
            {{ offerPricingTypeLabel(type) }}
          </option>
        </select>
      </AppField>
      <AppField label="Status">
        <select
          v-model="activeFilter"
          class="control"
        >
          <option value="">
            All
          </option>
          <option value="true">
            Active
          </option>
          <option value="false">
            Inactive
          </option>
        </select>
      </AppField>
    </div>
    <SalesLoading
      v-if="pending"
      label="Loading offers"
    />
    <AppEmpty
      v-else-if="!error && !visibleOffers.length"
      :title="filtered ? 'No matching offers' : 'No offers yet'"
      :description="filtered ? 'Try another search, type or status.' : 'Add a service and its usual price, ready to use when you quote.'"
    />
    <div
      v-else-if="!error"
      class="space-y-5"
    >
      <section
        v-for="group in groups"
        :key="group.key"
        class="offer-group"
      >
        <header class="offer-group-head">
          <h2>{{ group.title }}</h2>
          <p>Lowest default price first, so quotes are easy to compare.</p>
        </header>
        <ul class="offer-compare-list">
          <li
            class="offer-compare-head"
            aria-hidden="true"
          >
            <span>Offer</span>
            <span>Type</span>
            <span>Price</span>
            <span>Status</span>
          </li>
          <OffersCatalogRow
            v-for="offer in group.rows"
            :key="offer.id"
            :offer="offer"
          />
        </ul>
      </section>
    </div>
  </section>
</template>

<style scoped>
.offer-group-head h2 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink);
}

.offer-group-head p {
  margin: 0.2rem 0 0.6rem;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.offer-compare-list {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow: hidden;
  background: var(--color-paper);
}

.offer-compare-list > :deep(li + li) {
  border-top: 1px solid var(--color-line);
}

.offer-compare-head {
  display: none;
}

@media (min-width: 640px) {
  .offer-compare-head {
    display: grid;
    grid-template-columns: minmax(0, 2.2fr) minmax(5.5rem, 0.7fr) minmax(7rem, 0.8fr) auto;
    gap: 0.75rem;
    padding: 0.65rem 1.25rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-muted);
  }
}
</style>
