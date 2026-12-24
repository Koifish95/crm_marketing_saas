<script setup lang="ts">
import { OFFER_PRICING_TYPES, offerPricingTypeLabel } from '#shared/utils/catalog'
import {
  offerPriceDollarsFromCents,
  offerPriceLabel,
  offerSaveBody,
  offerSaveError,
  offerStatusLabel,
} from '~/utils/offer-catalog'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

type Offer = {
  id: number
  name: string
  description: string | null
  pricingType: string
  defaultUnitPriceCents: number
  active: boolean
}

const { data: offer, error, pending, refresh } = await useFetch<Offer>(() => `/api/offers/${id.value}`)
useHead({
  title: computed(() => offer.value?.name || 'Offer'),
})

const name = ref('')
const description = ref('')
const pricingType = ref('one_time')
const price = ref('')
const active = ref(true)
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const editingDetails = ref(false)

function fillForm(value: Offer) {
  name.value = value.name
  description.value = value.description || ''
  pricingType.value = value.pricingType
  price.value = offerPriceDollarsFromCents(value.defaultUnitPriceCents)
  active.value = value.active
}

function toggleDetails() {
  if (editingDetails.value && offer.value) {
    fillForm(offer.value)
    formError.value = ''
    notice.value = ''
  }
  editingDetails.value = !editingDetails.value
}

watch(offer, (value) => {
  if (!value || editingDetails.value) {
    return
  }
  fillForm(value)
}, { immediate: true })

async function save() {
  formError.value = offerSaveError(name.value, price.value)
  notice.value = ''
  if (formError.value) {
    return
  }
  saving.value = true
  try {
    await $fetch(`/api/offers/${id.value}`, {
      method: 'PATCH',
      body: offerSaveBody({
        name: name.value,
        description: description.value,
        pricingType: pricingType.value,
        price: price.value,
        active: active.value,
      }),
    })
    await refresh()
    notice.value = 'Saved. Opportunities you already priced keep their prices.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not save.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <AppRecordWorkspace
    class="offer-record [overflow-wrap:anywhere]"
    :loading="pending && !offer"
  >
    <template #toolbar>
      <NuxtLink
        to="/offers"
        class="btn btn-subtle"
      >Back to offers</NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Offer
      </p>
      <h1 class="record-identity-name">
        {{ offer?.name || 'Offer' }}
      </h1>
      <p class="record-meta">
        {{ offer ? offerPricingTypeLabel(offer.pricingType) : '' }}
        <span v-if="offer">
          · {{ offerPriceLabel(offer) }}
        </span>
      </p>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this offer.' }}
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <AppPanel
      v-if="offer"
      title="Pricing and status"
    >
      <dl class="offer-facts">
        <div>
          <dt>Pricing type</dt>
          <dd>{{ offerPricingTypeLabel(offer.pricingType) }}</dd>
        </div>
        <div>
          <dt>Default unit price</dt>
          <dd>{{ offerPriceLabel(offer) }}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <AppBadge :tone="offer.active ? 'success' : 'muted'">
              {{ offerStatusLabel(offer.active) }}
            </AppBadge>
          </dd>
        </div>
      </dl>
      <p class="mt-3 whitespace-pre-wrap text-sm">
        {{ offer.description || 'No description added.' }}
      </p>
      <p class="mt-3 text-sm text-muted">
        Changing this offer does not change opportunities you already priced.
      </p>
    </AppPanel>
    <AppButton
      v-if="offer"
      class="mb-4"
      type="button"
      variant="secondary"
      :aria-expanded="editingDetails"
      aria-controls="offer-edit"
      @click="toggleDetails"
    >
      {{ editingDetails ? 'Hide details' : 'Edit details' }}
    </AppButton>
    <form
      v-if="offer && editingDetails"
      id="offer-edit"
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
      <AppField label="Description">
        <textarea
          v-model="description"
          class="control"
          rows="3"
        />
      </AppField>
      <AppField label="Pricing type">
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
        label="Default unit price (USD)"
        required
      >
        <input
          v-model="price"
          class="control"
          inputmode="decimal"
          required
        >
      </AppField>
      <label class="touch-row">
        <input
          v-model="active"
          type="checkbox"
        >
        Active
      </label>
      <AppButton
        type="submit"
        :loading="saving"
      >
        Save
      </AppButton>
    </form>
  </AppRecordWorkspace>
</template>

<style scoped>
.offer-record :deep(.record-identity-name),
.offer-record :deep(.record-meta) {
  overflow-wrap: anywhere;
}

.offer-facts {
  display: grid;
  gap: 0.85rem;
}

.offer-facts dt {
  font-size: 0.75rem;
  color: var(--color-muted);
}

.offer-facts dd {
  margin: 0.2rem 0 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}

@media (min-width: 640px) {
  .offer-facts {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
