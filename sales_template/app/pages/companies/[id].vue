<script setup lang="ts">
import { COMPANY_LIFECYCLES, companyLifecycleLabel } from '#shared/utils/catalog'
import { activityTypeLabel, opportunityStageLabel } from '#shared/utils/pipeline'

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
const { data: activities, error: activitiesError, pending: activitiesPending, refresh: refreshActivities } = await useFetch<Activity[]>('/api/activities', {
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

function opportunityTone(stage: string): 'success' | 'danger' | 'brand' {
  if (stage === 'won') {
    return 'success'
  }
  if (stage === 'lost') {
    return 'danger'
  }
  return 'brand'
}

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
    await refreshActivities()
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
    class="company-record [overflow-wrap:anywhere]"
    :loading="pending && !company"
  >
    <template #toolbar>
      <NuxtLink
        to="/companies"
        class="btn btn-subtle company-back"
      >Back to companies</NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Company
      </p>
      <h1 class="record-identity-name">
        {{ company?.name || 'Company' }}
      </h1>
      <div
        v-if="company"
        class="mt-2 flex flex-wrap items-center gap-2"
      >
        <AppBadge tone="brand">
          {{ companyLifecycleLabel(company.lifecycle) }}
        </AppBadge>
        <AppBadge :tone="company.active ? 'success' : 'muted'">
          {{ company.active ? 'Active' : 'Inactive' }}
        </AppBadge>
        <AppBadge
          v-if="company.doNotContact"
          tone="warning"
        >
          Do not contact
        </AppBadge>
      </div>
      <p
        v-if="company?.city || company?.state || company?.phone"
        class="record-meta"
      >
        <span v-if="company?.city || company?.state">
          {{ [company.city, company.state].filter(Boolean).join(', ') }}
        </span>
        <span v-if="company?.phone">
          <span v-if="company?.city || company?.state">· </span>{{ company.phone }}
        </span>
      </p>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this company.' }}
      <button
        v-if="error && !formError"
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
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
        {{ company.website || 'No website added' }}
      </p>
      <p
        v-if="company.notes"
        class="mt-3 whitespace-pre-wrap text-sm"
      >
        {{ company.notes }}
      </p>
    </AppPanel>
    <AppButton
      v-if="company"
      class="mb-1"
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
        class="company-panels grid min-w-0 items-start gap-5 lg:grid-cols-2 [overflow-wrap:anywhere]"
      >
        <AppPanel title="Contacts">
          <AppAlert v-if="contactsError">
            Could not load contacts.
            <button
              type="button"
              class="underline"
              @click="refreshContacts()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="contactsPending && !contacts?.length"
            label="Loading contacts"
            :rows="2"
          />
          <ul
            v-else-if="contacts?.length"
            class="detail-rows"
          >
            <li
              v-for="contact in contacts"
              :key="contact.id"
              class="detail-row"
            >
              <NuxtLink
                :to="`/contacts/${contact.id}`"
                class="detail-row-main"
              >
                <span class="detail-row-title">{{ contact.firstName }} {{ contact.lastName }}</span>
                <span class="detail-row-meta">{{ contact.title || 'No title added' }} | {{ contact.email || contact.phone || 'No communication details' }}</span>
              </NuxtLink>
            </li>
          </ul>
          <p
            v-else
            class="detail-empty"
          >
            No contacts yet.
          </p>
          <NuxtLink
            :to="`/contacts?accountId=${id}`"
            class="btn btn-subtle detail-panel-link"
          >
            Manage contacts
          </NuxtLink>
        </AppPanel>
        <AppPanel title="Opportunities">
          <AppAlert v-if="opportunitiesError">
            Could not load opportunities.
            <button
              type="button"
              class="underline"
              @click="refreshOpps()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="opportunitiesPending && !opportunities?.length"
            label="Loading opportunities"
            :rows="2"
          />
          <ul
            v-else-if="opportunities?.length"
            class="detail-rows"
          >
            <li
              v-for="opportunity in opportunities"
              :key="opportunity.id"
              class="detail-row"
            >
              <NuxtLink
                :to="`/opportunities/${opportunity.id}`"
                class="detail-row-main"
              >
                <span class="detail-row-title">{{ opportunity.name }}</span>
              </NuxtLink>
              <AppBadge :tone="opportunityTone(opportunity.stage)">
                {{ opportunityStageLabel(opportunity.stage) }}
              </AppBadge>
            </li>
          </ul>
          <p
            v-else
            class="detail-empty"
          >
            No opportunities yet.
          </p>
          <NuxtLink
            :to="`/opportunities?accountId=${id}`"
            class="btn btn-subtle detail-panel-link"
          >
            Manage opportunities
          </NuxtLink>
        </AppPanel>
        <AppPanel title="Open activities">
          <AppAlert v-if="activitiesError">
            Could not load activities.
            <button
              type="button"
              class="underline"
              @click="refreshActivities()"
            >
              Retry
            </button>
          </AppAlert>
          <SalesLoading
            v-else-if="activitiesPending && !activities?.length"
            label="Loading activities"
            :rows="2"
          />
          <ul
            v-else-if="activities?.length"
            class="detail-rows"
          >
            <li
              v-for="activity in activities"
              :key="activity.id"
              class="detail-row"
            >
              <div class="detail-row-main">
                <span class="detail-row-title">{{ activity.description }}</span>
                <span class="detail-row-meta">
                  {{ activityTypeLabel(activity.type) }}
                  · {{ activity.dueAt ? new Date(activity.dueAt).toLocaleString() : 'No due date' }}
                </span>
              </div>
            </li>
          </ul>
          <p
            v-else
            class="detail-empty"
          >
            No open activities.
          </p>
          <NuxtLink
            to="/activities"
            class="btn btn-subtle detail-panel-link"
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

<style>
.company-record .company-back {
  margin-left: 0;
  padding-left: 1rem;
  align-self: flex-start;
}

@media (min-width: 640px) {
  .company-record .company-back {
    padding-left: 1.25rem;
  }
}

.company-record .detail-panel-link {
  margin-top: 0.5rem;
  margin-left: -0.875rem;
}

.company-record .detail-rows {
  display: flex;
  flex-direction: column;
}

.company-record .detail-row {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  border-top: 1px solid var(--color-line);
  padding: 0.75rem 0;
}

.company-record .detail-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.company-record .detail-row-main {
  display: grid;
  min-width: 0;
  flex: 1 1 auto;
  gap: 0.125rem;
}

.company-record .detail-row-title {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
  color: var(--color-ink);
}

.company-record .detail-row-meta {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.company-record .detail-empty {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.company-record .sales-loading {
  gap: 0.5rem;
}
</style>
