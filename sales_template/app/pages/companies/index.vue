<script setup lang="ts">
import { COMPANY_LIFECYCLES, companyLifecycleLabel } from '#shared/utils/catalog'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Companies',
})

type Company = {
  id: number
  name: string
  notes: string | null
  website: string | null
  phone: string | null
  city: string | null
  state: string | null
  active: boolean
  lifecycle: string
  doNotContact: boolean
}

const search = ref('')
const lifecycle = ref('')
const name = ref('')
const website = ref('')
const phone = ref('')
const city = ref('')
const state = ref('')
const notes = ref('')
const errorMessage = ref('')
const saving = ref(false)
const creating = ref(false)

const query = computed(() => ({
  search: search.value || undefined,
  lifecycle: lifecycle.value || undefined,
}))
const { data: companies, error, pending, refresh } = await useFetch<Company[]>('/api/companies', { query })

async function create() {
  errorMessage.value = ''
  saving.value = true
  try {
    const created = await $fetch<Company>('/api/companies', {
      method: 'POST',
      body: {
        name: name.value,
        website: website.value || undefined,
        phone: phone.value || undefined,
        city: city.value || undefined,
        state: state.value || undefined,
        notes: notes.value || undefined,
      },
    })
    name.value = ''
    website.value = ''
    phone.value = ''
    city.value = ''
    state.value = ''
    notes.value = ''
    await refresh()
    await navigateTo(`/companies/${created.id}`)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that company.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="directory [overflow-wrap:anywhere]">
    <AppPageHeader
      title="Companies"
      description="Build relationships, meet the right people and move deals forward."
    >
      <template #actions>
        <AppButton
          type="button"
          variant="secondary"
          :aria-expanded="creating"
          aria-controls="company-create"
          @click="creating = !creating"
        >
          {{ creating ? 'Cancel' : 'New company' }}
        </AppButton>
      </template>
    </AppPageHeader>
    <AppAlert v-if="error || errorMessage">
      {{ errorMessage || 'Could not load companies.' }}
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
      id="company-create"
      title="New company"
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
          >
        </AppField>
        <AppField label="Website">
          <input
            v-model="website"
            class="control"
          >
        </AppField>
        <AppField label="Phone">
          <input
            v-model="phone"
            class="control"
          >
        </AppField>
        <AppField label="City">
          <input
            v-model="city"
            class="control"
          >
        </AppField>
        <AppField label="State / region">
          <input
            v-model="state"
            class="control"
          >
        </AppField>
        <AppField label="Notes">
          <input
            v-model="notes"
            class="control"
          >
        </AppField>
        <div class="sm:col-span-2 form-actions">
          <AppButton
            type="submit"
            :loading="saving"
          >
            Create company
          </AppButton>
        </div>
      </form>
    </AppPanel>
    <div class="grid gap-3 sm:grid-cols-2">
      <AppField label="Search">
        <input
          v-model="search"
          class="control"
          placeholder="Search companies"
          type="search"
          maxlength="200"
        >
      </AppField>
      <AppField label="Lifecycle">
        <select
          v-model="lifecycle"
          class="control"
        >
          <option value="">
            All
          </option>
          <option
            v-for="code in COMPANY_LIFECYCLES"
            :key="code"
            :value="code"
          >
            {{ companyLifecycleLabel(code) }}
          </option>
        </select>
      </AppField>
    </div>
    <SalesLoading
      v-if="pending"
      label="Loading companies"
    />
    <AppEmpty
      v-else-if="!error && !companies?.length"
      :title="search || lifecycle ? 'No matching companies' : 'No companies yet'"
      description="Try another search or create a company to begin."
    />
    <ul
      v-else-if="!error"
      class="record-list"
    >
      <li
        v-for="company in companies"
        :key="company.id"
        class="record-item"
      >
        <div class="record-row">
          <div>
            <NuxtLink
              :to="`/companies/${company.id}`"
              class="record-item-title"
            >
              {{ company.name }}
            </NuxtLink>
            <p class="record-item-meta">
              {{ companyLifecycleLabel(company.lifecycle) }}
              <span v-if="company.doNotContact">
                · Do not contact
              </span>
              <span v-if="company.city || company.state">
                · {{ [company.city, company.state].filter(Boolean).join(', ') }}
              </span>
            </p>
            <p class="record-item-meta">
              {{ company.phone || 'No phone added' }} | {{ company.website || 'No website added' }}
            </p>
          </div>
          <AppBadge :tone="company.active ? 'success' : 'muted'">
            {{ company.active ? 'Active' : 'Inactive' }}
          </AppBadge>
        </div>
      </li>
    </ul>
  </section>
</template>
