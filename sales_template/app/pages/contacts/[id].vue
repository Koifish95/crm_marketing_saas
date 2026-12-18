<script setup lang="ts">
import { mailtoHref, telHref } from '#shared/utils/lead-triage'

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

const { data: companies, error: companiesError, refresh: refreshCompanies } = await useFetch<Company[]>('/api/companies')
const { data: contact, error, pending, refresh } = await useFetch<Contact>(() => `/api/contacts/${id.value}`)

const { data: opportunities, error: opportunitiesError, pending: opportunitiesPending } = await useFetch<{ id: number, name: string, primaryContactId: number | null }[]>('/api/opportunities', {
  query: computed(() => ({ accountId: contact.value?.accountId })),
})
const linkedDeals = computed(() => opportunities.value?.filter(row => row.primaryContactId === id.value) || [])
const { data: activities, error: activitiesError, pending: activitiesPending } = await useFetch<{ id: number, description: string, type: string }[]>('/api/activities', {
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
    :loading="pending && !contact"
  >
    <template #toolbar>
      <NuxtLink
        to="/contacts"
        class="btn btn-subtle"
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
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <div
      v-if="contact"
      class="grid gap-5 lg:grid-cols-2 [overflow-wrap:anywhere]"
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
        <NuxtLink
          :to="`/companies/${contact.accountId}`"
          class="record-item-title underline"
        >{{ linkedCompany?.name || `Company #${contact.accountId}` }}</NuxtLink>
        <p class="mt-3 text-sm text-muted">
          View the company's contacts, opportunities and activity history.
        </p>
      </AppPanel>
    </div>
    <div
      v-if="contact"
      class="grid gap-5 lg:grid-cols-2"
    >
      <AppPanel title="Linked opportunities">
        <AppAlert v-if="opportunitiesError">
          Could not load linked opportunities.
        </AppAlert>
        <SalesLoading
          v-else-if="opportunitiesPending"
          label="Loading linked opportunities"
        />
        <ul
          v-else-if="linkedDeals.length"
          class="space-y-3 text-sm"
        >
          <li
            v-for="deal in linkedDeals"
            :key="deal.id"
          >
            <NuxtLink
              :to="`/opportunities/${deal.id}`"
              class="underline"
            >{{ deal.name }}</NuxtLink>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          No opportunities name this person as primary contact.
        </p>
      </AppPanel>
      <AppPanel title="Open activities">
        <AppAlert v-if="activitiesError">
          Could not load contact activities.
        </AppAlert>
        <SalesLoading
          v-else-if="activitiesPending"
          label="Loading contact activities"
        />
        <ul
          v-else-if="activities?.length"
          class="space-y-3 text-sm"
        >
          <li
            v-for="activity in activities"
            :key="activity.id"
          >
            {{ activity.description }} <span class="text-muted">· {{ activity.type }}</span>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          No open activities for this contact.
        </p>
        <NuxtLink
          to="/activities"
          class="btn btn-subtle mt-3"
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
