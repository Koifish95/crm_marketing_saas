<script setup lang="ts">
import { validateOpportunityCreate, type OpportunityCreateErrors } from '~/utils/opportunity-desk'

/**
 * New opportunity form, shown on demand in a SalesDrawer. Same API and same
 * result as before: POST /api/opportunities (stage Working), then the detail page.
 */
const props = defineProps<{
  companies: Array<{ id: number, name: string }>
  defaultAccountId?: string
}>()

const emit = defineEmits<{
  created: [id: number]
  cancel: []
}>()

const accountId = ref(props.defaultAccountId ?? '')
const name = ref('')
const amount = ref('')
const errors = ref<OpportunityCreateErrors>({})
const errorMessage = ref('')
const saving = ref(false)
const formEl = ref<HTMLFormElement | null>(null)

async function create() {
  errorMessage.value = ''
  const result = validateOpportunityCreate({ accountId: accountId.value, name: name.value, amount: amount.value })
  errors.value = result.errors
  if (!result.body) {
    await nextTick()
    formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
    return
  }
  saving.value = true
  try {
    const created = await $fetch<{ id: number }>('/api/opportunities', {
      method: 'POST',
      body: result.body,
    })
    name.value = ''
    amount.value = ''
    emit('created', created.id)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that opportunity.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form
    ref="formEl"
    class="grid gap-4 sm:grid-cols-2"
    novalidate
    @submit.prevent="create"
  >
    <AppAlert
      v-if="errorMessage"
      class="sm:col-span-2"
    >
      {{ errorMessage }}
    </AppAlert>
    <div class="sm:col-span-2">
      <AppField
        label="Company"
        required
        :error="errors.accountId"
      >
        <select
          v-model="accountId"
          class="control"
          required
          :aria-invalid="errors.accountId ? 'true' : undefined"
          data-field="accountId"
        >
          <option value="">
            Select a company
          </option>
          <option
            v-for="company in companies"
            :key="company.id"
            :value="String(company.id)"
          >
            {{ company.name }}
          </option>
        </select>
      </AppField>
    </div>
    <div class="sm:col-span-2">
      <AppField
        label="Name"
        required
        :error="errors.name"
      >
        <input
          v-model="name"
          class="control"
          required
          maxlength="200"
          autocomplete="off"
          :aria-invalid="errors.name ? 'true' : undefined"
          data-field="name"
        >
      </AppField>
    </div>
    <div class="sm:col-span-2">
      <AppField
        label="Amount (USD)"
        hint="Optional one-time price. You can add monthly and setup prices on the full record."
        :error="errors.amount"
      >
        <input
          v-model="amount"
          class="control"
          inputmode="decimal"
          autocomplete="off"
          :aria-invalid="errors.amount ? 'true' : undefined"
          data-field="amount"
        >
      </AppField>
    </div>
    <p
      v-if="!companies.length"
      class="text-sm text-muted sm:col-span-2"
    >
      Add the Company first. <NuxtLink
        to="/companies"
        class="font-medium text-ink underline"
      >Go to Companies</NuxtLink>
    </p>
    <div class="sm:col-span-2 form-actions flex flex-wrap gap-2">
      <AppButton
        type="submit"
        :loading="saving"
      >
        Create opportunity
      </AppButton>
      <AppButton
        variant="secondary"
        @click="emit('cancel')"
      >
        Cancel
      </AppButton>
    </div>
  </form>
</template>
