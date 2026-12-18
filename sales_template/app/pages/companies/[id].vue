<script setup lang="ts">
import { COMPANY_LIFECYCLES, companyLifecycleLabel } from '#shared/utils/catalog'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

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
type Contact = { id: number, firstName: string, lastName: string, title: string | null, email: string | null, phone: string | null }
type Opportunity = { id: number, name: string, stage: string }
type Activity = { id: number, description: string, status: string, type: string, dueAt: string | Date | null }

const { data: company, error, pending, refresh } = await useFetch<Company>(() => `/api/companies/${id.value}`)
const { data: contacts, error: contactsError, pending: contactsPending, refresh: refreshContacts } = await useFetch<Contact[]>('/api/contacts', {
  query: computed(() => ({ accountId: String(id.value) })),
})
const { data: opportunities, error: opportunitiesError, pending: opportunitiesPending, refresh: refreshOpps } = await useFetch<Opportunity[]>('/api/opportunities', {
  query: computed(() => ({ accountId: String(id.value) })),
})
const { data: activities, error: activitiesError, pending: activitiesPending } = await useFetch<Activity[]>('/api/activities', {
  query: computed(() => ({ accountId: String(id.value), queue: 'open' })),
})

useHead({
  title: computed(() => company.value?.name || 'Company'),
})

const name = ref('')
const notes = ref('')
const website = ref('')
const phone = ref('')
const city = ref('')
const state = ref('')
const active = ref(true)
const doNotContact = ref(false)
const lifecycle = ref('prospect')
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const editingDetails = ref(false)

function fillForm(value: Company) {
  name.value = value.name
  notes.value = value.notes || ''
  website.value = value.website || ''
  phone.value = value.phone || ''
  city.value = value.city || ''
  state.value = value.state || ''
  active.value = value.active
  doNotContact.value = Boolean(value.doNotContact)
  lifecycle.value = value.lifecycle || 'prospect'
}

function toggleDetails() {
  if (editingDetails.value && company.value) {
    fillForm(company.value)
    formError.value = ''
    notice.value = ''
  }
  editingDetails.value = !editingDetails.value
}

watch(company, (value) => {
  if (!value || editingDetails.value) {
    return
  }
  fillForm(value)
}, { immediate: true })

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch(`/api/companies/${id.value}`, {
      method: 'PATCH',
      body: {
        name: name.value,
        notes: notes.value,
        website: website.value,
        phone: phone.value,
        city: city.value,
        state: state.value,
        active: active.value,
        doNotContact: doNotContact.value,
        lifecycle: lifecycle.value,
      },
    })
    await refresh()
    await refreshContacts()
    await refreshOpps()
    notice.value = 'Saved.'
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
    class="[overflow-wrap:anywhere]"
    :loading="pending && !company"
  >
    <template #toolbar>
      <NuxtLink
        to="/companies"
        class="btn btn-subtle"
      >Back to companies</NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Company
      </p>
      <h1 class="record-identity-name">
        {{ company?.name || 'Company' }}
      </h1>
      <p class="record-meta">
        {{ company ? companyLifecycleLabel(company.lifecycle) : '' }}
        <span v-if="company?.city || company?.state">
          · {{ [company.city, company.state].filter(Boolean).join(', ') }}
        </span>
        <span v-if="company?.phone">
          · {{ company.phone }}
        </span>
        <span v-if="company?.doNotContact">
          · Do not contact
        </span>
      </p>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this company.' }}
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <AppPanel
      v-if="company"
      title="Relationship overview"
      class="[overflow-wrap:anywhere]"
    >
      <p class="text-sm text-muted">
        {{ company.phone || 'No phone added' }} | {{ company.website || 'No website added' }}
      </p>
      <p
        v-if="company.notes"
        class="mt-3 whitespace-pre-wrap text-sm"
      >
        {{ company.notes }}
      </p>
      <AppBadge
        class="mt-3"
        :tone="company.active ? 'success' : 'muted'"
      >
        {{ company.active ? 'Active' : 'Inactive' }}
      </AppBadge>
    </AppPanel>
    <AppButton
      v-if="company"
      class="mb-4"
      type="button"
      variant="secondary"
      :aria-expanded="editingDetails"
      aria-controls="company-edit"
      @click="toggleDetails"
    >
      {{ editingDetails ? 'Hide details' : 'Edit details' }}
    </AppButton>
    <form
      v-if="company && editingDetails"
      id="company-edit"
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
        <textarea
          v-model="notes"
          class="control"
          rows="3"
        />
      </AppField>
      <AppField label="Lifecycle">
        <select
          v-model="lifecycle"
          class="control"
        >
          <option
            v-for="code in COMPANY_LIFECYCLES"
            :key="code"
            :value="code"
          >
            {{ companyLifecycleLabel(code) }}
          </option>
        </select>
      </AppField>
      <label class="touch-row">
        <input
          v-model="active"
          type="checkbox"
        >
        Active record
      </label>
      <label class="touch-row">
        <input
          v-model="doNotContact"
          type="checkbox"
        >
        Do not contact
      </label>
      <AppButton
        type="submit"
        :loading="saving"
      >
        Save
      </AppButton>
    </form>
    <template #tabs>
      <div
        v-if="company"
        class="grid min-w-0 gap-5 lg:grid-cols-2 [overflow-wrap:anywhere]"
      >
        <AppPanel title="Contacts">
          <AppAlert v-if="contactsError">
            Could not load contacts. <button
              type="button"
              class="underline"
              @click="refreshContacts()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="contactsPending"
            label="Loading contacts"
          />
          <ul
            v-else
            class="space-y-2 text-sm"
          >
            <li
              v-for="contact in contacts"
              :key="contact.id"
            >
              <NuxtLink :to="`/contacts/${contact.id}`">
                {{ contact.firstName }} {{ contact.lastName }}
              </NuxtLink>
              <p class="text-muted">
                {{ contact.title || 'No title added' }} | {{ contact.email || contact.phone || 'No communication details' }}
              </p>
            </li>
          </ul>
          <p
            v-if="!contactsError && !contactsPending && !contacts?.length"
            class="text-sm text-muted"
          >
            No contacts yet.
          </p>
          <NuxtLink
            :to="`/contacts?accountId=${id}`"
            class="btn btn-subtle mt-3 text-sm"
          >
            Manage contacts
          </NuxtLink>
        </AppPanel>
        <AppPanel title="Opportunities">
          <AppAlert v-if="opportunitiesError">
            Could not load opportunities. <button
              type="button"
              class="underline"
              @click="refreshOpps()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="opportunitiesPending"
            label="Loading opportunities"
          />
          <ul
            v-else
            class="space-y-2 text-sm"
          >
            <li
              v-for="opportunity in opportunities"
              :key="opportunity.id"
            >
              <NuxtLink :to="`/opportunities/${opportunity.id}`">
                {{ opportunity.name }}
                <span class="text-muted">
                  · {{ opportunity.stage }}
                </span>
              </NuxtLink>
            </li>
          </ul>
          <p
            v-if="!opportunitiesError && !opportunitiesPending && !opportunities?.length"
            class="text-sm text-muted"
          >
            No opportunities yet.
          </p>
          <NuxtLink
            :to="`/opportunities?accountId=${id}`"
            class="btn btn-subtle mt-3 text-sm"
          >
            Manage opportunities
          </NuxtLink>
        </AppPanel>
        <AppPanel title="Open activities">
          <AppAlert v-if="activitiesError">
            Could not load activities.
          </AppAlert>
          <SalesLoading
            v-else-if="activitiesPending"
            label="Loading activities"
          />
          <ul
            v-else
            class="space-y-2 text-sm"
          >
            <li
              v-for="activity in activities"
              :key="activity.id"
            >
              {{ activity.description }}
              <span class="text-muted">
                · {{ activity.type }}
                · {{ activity.dueAt ? new Date(activity.dueAt).toLocaleString() : 'No due date' }}
              </span>
            </li>
          </ul>
          <p
            v-if="!activitiesError && !activitiesPending && !activities?.length"
            class="text-sm text-muted"
          >
            No open activities.
          </p>
          <NuxtLink
            to="/activities"
            class="btn btn-subtle mt-3 text-sm"
          >
            Activity queue
          </NuxtLink>
        </AppPanel>
        <SalesHistory
          record-kind="company"
          :record-id="company.id"
        />
      </div>
    </template>
  </AppRecordWorkspace>
</template>
