<script setup lang="ts">
import {
  offerDetailPath,
  offerPriceLabel,
  offerPricingTypeLabel,
  offerStatusLabel,
  type OfferCatalogRow,
} from '~/utils/offer-catalog'

defineProps<{
  offer: OfferCatalogRow
}>()
</script>

<template>
  <li class="offer-compare-row">
    <div class="offer-compare-name">
      <NuxtLink
        :to="offerDetailPath(offer.id)"
        class="record-item-title"
      >
        {{ offer.name }}
      </NuxtLink>
      <p
        v-if="offer.description"
        class="record-item-meta"
      >
        {{ offer.description }}
      </p>
    </div>
    <p class="offer-compare-type">
      {{ offerPricingTypeLabel(offer.pricingType) }}
    </p>
    <p class="offer-compare-price">
      {{ offerPriceLabel(offer) }}
    </p>
    <AppBadge :tone="offer.active ? 'success' : 'muted'">
      {{ offerStatusLabel(offer.active) }}
    </AppBadge>
  </li>
</template>

<style scoped>
.offer-compare-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.35rem 0.75rem;
  align-items: start;
  padding: 0.9rem 1rem;
}

.offer-compare-name {
  min-width: 0;
}

.offer-compare-type,
.offer-compare-price {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-ink);
  overflow-wrap: anywhere;
}

.offer-compare-price {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

@media (min-width: 640px) {
  .offer-compare-row {
    grid-template-columns: minmax(0, 2.2fr) minmax(5.5rem, 0.7fr) minmax(7rem, 0.8fr) auto;
    align-items: center;
    padding-left: 1.25rem;
    padding-right: 1.25rem;
  }

  .offer-compare-name {
    grid-column: auto;
  }
}
</style>
