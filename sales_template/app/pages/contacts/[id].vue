<script setup lang="ts">
import { mailtoHref, telHref } from '#shared/utils/lead-triage'
import { activityTypeLabel, opportunityStageLabel } from '#shared/utils/pipeline'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const id = computed(() => Number(route.params.id))

type Company = { id: number, name: string }
type Contact = {
  id: number
  accountId: number
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  title: string | null
}
type LinkedDeal = {
  id: number
  name: string
  stage: string
  accountId: number
  companyName?: string
  primaryContactId: number | null
}

const { data: companies, error: companiesError, pending: companiesPending, refresh: refreshCompanies } = await useFetch<Company[]>('/api/companies')
const { data: contact, error, pending, refresh } = await useFetch<Contact>(() => `/api/contacts/${id.value}`)

const { data: opportunities, error: opportunitiesError, pending: opportunitiesPending, refresh: refreshOpps } = await useFetch<LinkedDeal[]>('/api/opportunities', {
  query: computed(() => ({ primaryContactId: String(id.value) })),
})
const linkedDeals = computed(() => opportunities.value || [])
const { data: activities, error: activitiesError, pending: activitiesPending, refresh: refreshActivities } = await useFetch<{ id: number, description: string, type: string }[]>('/api/activities', {
  query: computed(() => ({ contactId: id.value, queue: 'open' })),
})

useHead({
  title: computed(() => contact.value ? `${contact.value.firstName} ${contact.value.lastName}` : 'Contact'),
})

const accountId = ref('')
const firstName = ref('')
const lastName = ref('')
const email = ref('')
const phone = ref('')
const title = ref('')
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const editing = ref(false)
const linkedCompany = computed(() => companies.value?.find(row => row.id === contact.value?.accountId))

function fillForm(value: Contact) {
  accountId.value = String(value.accountId)
  firstName.value = value.firstName
  lastName.value = value.lastName
  email.value = value.email || ''
  phone.value = value.phone || ''
  title.value = value.title || ''
}

function toggleEdit() {
  if (editing.value && contact.value) {
    fillForm(contact.value)
    formError.value = ''
    notice.value = ''
  }
  editing.value = !editing.value
}

function opportunityTone(stage: string): 'success' | 'danger' | 'brand' {
  if (stage === 'won') {
    return 'success'
  }
  if (stage === 'lost') {
    return 'danger'
  }
  return 'brand'
}

function dealCompanyName(deal: LinkedDeal) {
  return deal.companyName || companies.value?.find(row => row.id === deal.accountId)?.name || `Company #${deal.accountId}`
}

watch(contact, (value) => {
  if (!value || editing.value) {
    return
  }
  fillForm(value)
}, { immediate: true })

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch(`/api/contacts/${id.value}`, {
      method: 'PATCH',
      body: {
        accountId: Number(accountId.value),
        firstName: firstName.value,
        lastName: lastName.value,
        email: email.value,
        phone: phone.value,
        title: title.value,
      },
    })
    await refresh()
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
    class="contact-record [overflow-wrap:anywhere]"
    :loading="pending && !contact"
  >
    <template #toolbar>
      <NuxtLink
        to="/contacts"
        class="btn btn-subtle contact-back"
      >Back to contacts</NuxtLink>
    </template>
    <template #header>
      <p class="record-kind">
        Contact
      </p>
      <h1 class="record-identity-name">
        {{ contact ? `${contact.firstName} ${contact.lastName}` : 'Contact' }}
      </h1>
      <p class="record-meta">
        {{ contact?.title || 'No title added' }}
      </p>
    </template>
    <template #actions>
      <AppButton
        v-if="contact"
        type="button"
        variant="secondary"
        :aria-expanded="editing"
        aria-controls="contact-edit"
        @click="toggleEdit"
      >
        {{ editing ? 'Hide form' : 'Edit contact' }}
      </AppButton>
    </template>
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load this contact.' }}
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
    <div
      v-if="contact"
      class="grid items-start gap-5 lg:grid-cols-2 [overflow-wrap:anywhere]"
    >
      <AppPanel
        title="Communication"
        description="Reach out using the contact details on file."
      >
        <dl class="space-y-4 text-sm">
          <div>
            <dt class="text-muted">
              Email
            </dt><dd class="mt-1">
              <a
                v-if="mailtoHref(contact.email)"
                :href="mailtoHref(contact.email)"
                class="font-medium underline"
              >{{ contact.email }}</a><span v-else>{{ contact.email || 'No email added' }}</span>
            </dd>
          </div>
          <div>
            <dt class="text-muted">
              Phone
            </dt><dd class="mt-1">
              <a
                v-if="contact.phone && /[0-9]/.test(contact.phone)"
                :href="telHref(contact.phone)"
                class="font-medium underline"
              >{{ contact.phone }}</a><span v-else>{{ contact.phone || 'No phone added' }}</span>
            </dd>
          </div>
        </dl>
      </AppPanel>
      <AppPanel
        title="Linked company"
        description="Continue with the wider relationship and its deals."
      >
        <AppAlert v-if="companiesError">
          Could not load the linked company.
          <button
            type="button"
            class="underline"
            @click="refreshCompanies()"
          >
            Retry
          </button>
        </AppAlert>
        <SalesLoading
          v-else-if="companiesPending && !linkedCompany"
          label="Loading linked company"
          :rows="1"
        />
        <template v-else>
          <NuxtLink
            :to="`/companies/${contact.accountId}`"
            class="record-item-title underline"
          >{{ linkedCompany?.name || `Company #${contact.accountId}` }}</NuxtLink>
          <p class="mt-3 text-sm text-muted">
            View the company's contacts, opportunities and activity history.
          </p>
        </template>
      </AppPanel>
    </div>
    <div
      v-if="contact"
      class="grid items-start gap-5 lg:grid-cols-2"
    >
      <AppPanel title="Linked opportunities">
        <AppAlert v-if="opportunitiesError">
          Could not load linked opportunities.
          <button
            type="button"
            class="underline"
            @click="refreshOpps()"
          >
            Retry
          </button>
        </AppAlert>
        <SalesLoading
          v-else-if="opportunitiesPending && !linkedDeals.length"
          label="Loading linked opportunities"
          :rows="2"
        />
        <ul
          v-else-if="linkedDeals.length"
          class="detail-rows"
        >
          <li
            v-for="deal in linkedDeals"
            :key="deal.id"
            class="detail-row"
          >
            <NuxtLink
              :to="`/opportunities/${deal.id}`"
              class="detail-row-main"
            >
              <span class="detail-row-title">{{ deal.name }}</span>
              <span class="detail-row-meta">{{ dealCompanyName(deal) }}</span>
            </NuxtLink>
            <AppBadge :tone="opportunityTone(deal.stage)">
              {{ opportunityStageLabel(deal.stage) }}
            </AppBadge>
          </li>
        </ul>
        <p
          v-else
          class="detail-empty"
        >
          No opportunities name this person as primary contact.
        </p>
      </AppPanel>
      <AppPanel title="Open activities">
        <AppAlert v-if="activitiesError">
          Could not load contact activities.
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
          label="Loading contact activities"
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
              <span class="detail-row-meta">{{ activityTypeLabel(activity.type) }}</span>
            </div>
          </li>
        </ul>
        <p
          v-else
          class="detail-empty"
        >
          No open activities for this contact.
        </p>
        <NuxtLink
          to="/activities"
          class="btn btn-subtle detail-panel-link"
        >Activity queue</NuxtLink>
      </AppPanel>
    </div>
    <AppAlert v-if="companiesError">
      Could not load company choices.
      <button
        type="button"
        class="underline"
        @click="refreshCompanies()"
      >
        Retry companies
      </button>
    </AppAlert>
    <form
      v-if="contact && editing"
      id="contact-edit"
      class="panel p-4 form-measure grid gap-4 sm:grid-cols-2"
      @submit.prevent="save"
    >
      <AppField
        label="Company"
        required
      >
        <select
          v-model="accountId"
          class="control"
          :disabled="!!companiesError"
          required
        >
          <option
            v-for="company in companies"
            :key="company.id"
            :value="String(company.id)"
          >
            {{ company.name }}
          </option>
        </select>
      </AppField>
      <AppField label="Title">
        <input
          v-model="title"
          class="control"
        >
      </AppField>
      <AppField
        label="First name"
        required
      >
        <input
          v-model="firstName"
          class="control"
          required
        >
      </AppField>
      <AppField
        label="Last name"
        required
      >
        <input
          v-model="lastName"
          class="control"
          required
        >
      </AppField>
      <AppField label="Email">
        <input
          v-model="email"
          type="email"
          class="control"
        >
      </AppField>
      <AppField label="Phone">
        <input
          v-model="phone"
          class="control"
        >
      </AppField>
      <div class="sm:col-span-2">
        <AppButton
          type="submit"
          :loading="saving"
        >
          Save
        </AppButton>
      </div>
    </form>
    <template #tabs>
      <div
        v-if="contact"
        class="mt-8"
      >
        <SalesHistory
          record-kind="contact"
          :record-id="contact.id"
        />
      </div>
    </template>
  </AppRecordWorkspace>
</template>

<style>
.contact-record .contact-back {
  margin-left: 0;
  padding-left: 1rem;
  align-self: flex-start;
}

@media (min-width: 640px) {
  .contact-record .contact-back {
    padding-left: 1.25rem;
  }
}

.contact-record .detail-panel-link {
  margin-top: 0.5rem;
  margin-left: -0.875rem;
}

.contact-record .detail-rows {
  display: flex;
  flex-direction: column;
}

.contact-record .detail-row {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  border-top: 1px solid var(--color-line);
  padding: 0.75rem 0;
}

.contact-record .detail-row:first-child {
  border-top: 0;
  padding-top: 0;
}

.contact-record .detail-row-main {
  display: grid;
  min-width: 0;
  flex: 1 1 auto;
  gap: 0.125rem;
}

.contact-record .detail-row-title {
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 600;
  color: var(--color-ink);
}

.contact-record .detail-row-meta {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.contact-record .detail-empty {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.contact-record .sales-loading {
  gap: 0.5rem;
}
</style>
