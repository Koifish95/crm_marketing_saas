<script setup lang="ts">
import { formatUsdGrouped } from '#shared/utils/money'
import { OFFER_PRICING_TYPES, offerPricingTypeLabel } from '#shared/utils/catalog'

/**
 * Commercial lines on the opportunity record. Same endpoints as before the
 * redesign. Totals (one-time and MRR) are computed by the server from these
 * lines; the page refreshes the opportunity and proposal after a change.
 */
type Line = {
  id: number
  description: string
  quantity: number
  pricingType: string
  unitPriceCents: number
  oneTimeCents: number
  mrrCents: number
  offerId: number | null
}
type Offer = { id: number, name: string, pricingType: string, defaultUnitPriceCents: number, active: boolean }

const props = defineProps<{
  opportunityId: number
  lines: Line[] | null | undefined
  offers: Offer[] | null | undefined
  error?: boolean
}>()

const emit = defineEmits<{
  changed: []
  error: [message: string]
  retry: []
}>()

const adding = ref(!props.lines?.length)
const lineDescription = ref('')
const lineQuantity = ref('1')
const linePrice = ref('')
const lineType = ref('one_time')
const lineOfferId = ref('')
const editingLineId = ref<number | null>(null)
const editOfferId = ref('')
const editDescription = ref('')
const editQuantity = ref('1')
const editPrice = ref('')
const editType = ref('one_time')

const rows = computed(() => props.lines ?? [])

async function addLine() {
  try {
    await $fetch(`/api/opportunities/${props.opportunityId}/lines`, {
      method: 'POST',
      body: {
        offerId: lineOfferId.value ? Number(lineOfferId.value) : undefined,
        description: lineDescription.value || undefined,
        quantity: Number(lineQuantity.value || '1'),
        pricingType: lineType.value,
        unitPriceCents: linePrice.value ? Math.round(Number(linePrice.value) * 100) : undefined,
      },
    })
    lineDescription.value = ''
    linePrice.value = ''
    lineOfferId.value = ''
    emit('changed')
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    emit('error', err.data?.message || 'Could not add line.')
  }
}

function startEditLine(line: Line) {
  editingLineId.value = line.id
  editOfferId.value = line.offerId ? String(line.offerId) : ''
  editDescription.value = line.description
  editQuantity.value = String(line.quantity)
  editType.value = line.pricingType
  editPrice.value = (line.unitPriceCents / 100).toFixed(2)
}

function cancelEditLine() {
  editingLineId.value = null
}

function applyOfferToEdit() {
  const offer = props.offers?.find(row => String(row.id) === editOfferId.value)
  if (!offer) {
    return
  }
  editDescription.value = offer.name
  editType.value = offer.pricingType
  editPrice.value = (offer.defaultUnitPriceCents / 100).toFixed(2)
}

async function saveEditLine() {
  if (!editingLineId.value) {
    return
  }
  try {
    await $fetch(`/api/opportunities/${props.opportunityId}/lines/${editingLineId.value}`, {
      method: 'PATCH',
      body: {
        offerId: editOfferId.value ? Number(editOfferId.value) : null,
        description: editDescription.value,
        quantity: Number(editQuantity.value || '1'),
        pricingType: editType.value,
        unitPriceCents: Math.round(Number(editPrice.value) * 100),
      },
    })
    editingLineId.value = null
    emit('changed')
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    emit('error', err.data?.message || 'Could not save line.')
  }
}

async function removeLine(lineId: number) {
  try {
    await $fetch(`/api/opportunities/${props.opportunityId}/lines/${lineId}`, { method: 'DELETE' })
    if (editingLineId.value === lineId) {
      editingLineId.value = null
    }
    emit('changed')
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    emit('error', err.data?.message || 'Could not remove line.')
  }
}
</script>

<template>
  <AppPanel
    title="Commercial lines"
    description="What you are quoting. The one-time and monthly totals are added up from these lines."
  >
    <template #actions>
      <AppButton
        variant="secondary"
        :aria-expanded="adding ? 'true' : 'false'"
        aria-controls="opp-line-add"
        @click="adding = !adding"
      >
        {{ adding ? 'Hide add line' : 'Add line' }}
      </AppButton>
    </template>
    <form
      v-show="adding"
      id="opp-line-add"
      class="mb-5 grid gap-4 border-b border-line pb-5 sm:grid-cols-2"
      @submit.prevent="addLine"
    >
      <AppField label="Offer">
        <select
          v-model="lineOfferId"
          class="control"
        >
          <option value="">
            Custom line
          </option>
          <option
            v-for="offer in offers"
            :key="offer.id"
            :value="String(offer.id)"
          >
            {{ offer.name }}
          </option>
        </select>
      </AppField>
      <AppField label="Description">
        <input
          v-model="lineDescription"
          class="control"
        >
      </AppField>
      <AppField label="Qty">
        <input
          v-model="lineQuantity"
          class="control"
          type="number"
          min="1"
        >
      </AppField>
      <AppField label="Type">
        <select
          v-model="lineType"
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
      <AppField label="Quoted unit price (USD)">
        <input
          v-model="linePrice"
          class="control"
          inputmode="decimal"
        >
      </AppField>
      <div class="sm:col-span-2 form-actions">
        <AppButton type="submit">
          Add line
        </AppButton>
      </div>
    </form>
    <AppAlert
      v-if="error"
      tone="warning"
    >
      Could not load commercial lines.
      <button
        type="button"
        class="ml-1 font-medium underline"
        @click="emit('retry')"
      >
        Try again
      </button>
    </AppAlert>
    <p
      v-else-if="!rows.length"
      class="text-sm text-muted"
    >
      No lines yet. Add an offer or a custom line to set the value.
    </p>
    <ul
      v-else
      class="opp-lines"
    >
      <li
        v-for="line in rows"
        :key="line.id"
        class="opp-line"
      >
        <div class="opp-line-row">
          <div class="min-w-0">
            <p class="font-medium text-ink [overflow-wrap:anywhere]">
              {{ line.quantity }} × {{ line.description }}
            </p>
            <p class="text-sm text-muted">
              {{ offerPricingTypeLabel(line.pricingType) }}
              · {{ formatUsdGrouped(line.unitPriceCents) }}{{ line.pricingType === 'monthly' ? '/mo' : '' }} each
            </p>
          </div>
          <div class="flex shrink-0 flex-wrap gap-2">
            <AppButton
              v-if="editingLineId !== line.id"
              variant="subtle"
              :aria-label="`Edit line ${line.description}`"
              @click="startEditLine(line)"
            >
              Edit
            </AppButton>
            <AppButton
              variant="subtle"
              :aria-label="`Remove line ${line.description}`"
              @click="removeLine(line.id)"
            >
              Remove
            </AppButton>
          </div>
        </div>
        <form
          v-if="editingLineId === line.id"
          class="mt-3 grid gap-4 sm:grid-cols-2"
          @submit.prevent="saveEditLine"
        >
          <AppField label="Offer">
            <select
              v-model="editOfferId"
              class="control"
              @change="applyOfferToEdit"
            >
              <option value="">
                Custom line
              </option>
              <option
                v-for="offer in offers"
                :key="offer.id"
                :value="String(offer.id)"
              >
                {{ offer.name }}
              </option>
            </select>
          </AppField>
          <AppField label="Description">
            <input
              v-model="editDescription"
              class="control"
              required
            >
          </AppField>
          <AppField label="Qty">
            <input
              v-model="editQuantity"
              class="control"
              type="number"
              min="1"
              required
            >
          </AppField>
          <AppField label="Type">
            <select
              v-model="editType"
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
          <AppField label="Quoted unit price (USD)">
            <input
              v-model="editPrice"
              class="control"
              inputmode="decimal"
              required
            >
          </AppField>
          <div class="sm:col-span-2 form-actions flex flex-wrap gap-2">
            <AppButton type="submit">
              Save line
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              @click="cancelEditLine"
            >
              Cancel
            </AppButton>
          </div>
        </form>
      </li>
    </ul>
  </AppPanel>
</template>
