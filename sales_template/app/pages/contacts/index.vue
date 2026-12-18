<script setup lang="ts">
definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

useHead({
  title: 'Contacts',
})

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

const route = useRoute()
const search = ref('')
const creating = ref(false)
const accountId = ref(typeof route.query.accountId === 'string' ? route.query.accountId : '')
const createAccountId = ref(accountId.value)

function toggleCreate() {
  if (!creating.value && accountId.value) {
    createAccountId.value = accountId.value
  }
  creating.value = !creating.value
}
const firstName = ref('')
const lastName = ref('')
const email = ref('')
const phone = ref('')
const title = ref('')
const errorMessage = ref('')
const saving = ref(false)

const { data: companies, error: companiesError, refresh: refreshCompanies } = await useFetch<Company[]>('/api/companies')
const query = computed(() => ({
  search: search.value || undefined,
  accountId: accountId.value || undefined,
}))
const { data: contacts, error, pending, refresh } = await useFetch<Contact[]>('/api/contacts', { query })

function companyName(id: number) {
  return companies.value?.find(row => row.id === id)?.name || `Company #${id}`
}

async function create() {
  errorMessage.value = ''
  saving.value = true
  try {
    const created = await $fetch<Contact>('/api/contacts', {
      method: 'POST',
      body: {
        accountId: Number(createAccountId.value),
        firstName: firstName.value,
        lastName: lastName.value,
        email: email.value || undefined,
        phone: phone.value || undefined,
        title: title.value || undefined,
      },
    })
    firstName.value = ''
    lastName.value = ''
    email.value = ''
    phone.value = ''
    title.value = ''
    await refresh()
    await navigateTo(`/contacts/${created.id}`)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    errorMessage.value = err.data?.message || 'Could not create that contact.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="directory [overflow-wrap:anywhere]">
    <AppPageHeader
      title="Contacts"
      description="The people behind your relationships. Find someone and pick up the conversation."
    >
      <template #actions>
        <NuxtLink
          to="/companies"
          class="btn btn-subtle"
        >Companies</NuxtLink>
        <AppButton
          type="button"
          :aria-expanded="creating"
          aria-controls="contact-create"
          @click="toggleCreate"
        >
          {{ creating ? 'Hide form' : 'New contact' }}
        </AppButton>
      </template>
    </AppPageHeader>
    <AppAlert v-if="error || errorMessage">
      {{ errorMessage || 'Could not load contacts.' }}
      <button
        v-if="error"
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
    </AppAlert>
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
    <AppPanel
      v-if="creating"
      id="contact-create"
      title="New contact"
    >
      <form
        class="grid gap-4 sm:grid-cols-2"
        @submit.prevent="create"
      >
        <AppField
          label="Company"
          required
        >
          <select
            v-model="createAccountId"
            class="control"
            :disabled="!!companiesError"
            required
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
        <div class="sm:col-span-2 form-actions">
          <AppButton
            type="submit"
            :loading="saving"
          >
            Create contact
          </AppButton>
        </div>
      </form>
    </AppPanel>
    <div class="grid gap-3 sm:grid-cols-2">
      <AppField label="Company filter">
        <select
          v-model="accountId"
          class="control"
        >
          <option value="">
            All companies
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
      <AppField label="Search">
        <input
          v-model="search"
          type="search"
          maxlength="200"
          placeholder="Search people"
          class="control"
        >
      </AppField>
    </div>
    <SalesLoading
      v-if="pending"
      label="Loading contacts"
    />
    <AppEmpty
      v-else-if="!error && !contacts?.length"
      :title="search || accountId ? 'No matching contacts' : 'No contacts yet'"
      description="Try another search or add a contact to a company."
    />
    <ul
      v-else-if="!error"
      class="record-list"
    >
      <li
        v-for="contact in contacts"
        :key="contact.id"
        class="record-item"
      >
        <NuxtLink
          :to="`/contacts/${contact.id}`"
          class="record-item-title"
        >
          {{ contact.firstName }} {{ contact.lastName }}
        </NuxtLink>
        <p class="record-item-meta">
          <NuxtLink :to="`/companies/${contact.accountId}`">{{ companyName(contact.accountId) }}</NuxtLink>
          <span> | {{ contact.title || 'No title added' }}</span>
        </p>
        <p class="record-item-meta">
          {{ contact.email || 'No email added' }} | {{ contact.phone || 'No phone added' }}
        </p>
      </li>
    </ul>
  </section>
</template>
