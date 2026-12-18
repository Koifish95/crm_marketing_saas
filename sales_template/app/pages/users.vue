<script setup lang="ts">
import { SALES_ROLES, formatAccountWhen, salesRoleLabel, salesRoleTone, summarizePeople } from '~/utils/sales-account'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Users',
})

type ManagedUser = {
  id: number
  displayName: string
  email: string
  username: string
  role: 'ADMIN' | 'STAFF' | 'VIEWER'
  active: boolean
  mustChangePassword: boolean
  lastLoginAt: string | null
}

const ROLES = SALES_ROLES

const search = ref('')
const roleFilter = ref('')
const statusFilter = ref('')
const query = computed(() => ({
  search: search.value.trim() || undefined,
  role: roleFilter.value || undefined,
  active: statusFilter.value || undefined,
}))

const { data: users, error, pending, refresh } = await useFetch<ManagedUser[]>('/api/admin/users', { query })
const { data: me } = await useFetch<{ user?: { id: number } }>('/api/auth/me')

const createOpen = ref(false)
const personOpen = ref(false)
const createDialog = ref<HTMLDialogElement | null>(null)
const personDialog = ref<HTMLDialogElement | null>(null)
const selected = ref<ManagedUser | null>(null)
const draftRole = ref<ManagedUser['role']>('STAFF')
const displayName = ref('')
const email = ref('')
const role = ref<ManagedUser['role']>('STAFF')
const newPassword = ref('')
const resetPassword = ref('')
const errorMessage = ref('')
const notice = ref('')
const saving = ref(false)
const busy = ref('')
const confirmingLock = ref(false)

const actorId = computed(() => me.value?.user?.id ?? null)
const people = computed(() => users.value ?? [])
const countLabel = computed(() => {
  const count = people.value.length
  return count === 1 ? '1 person' : `${count} people`
})
const managingSelf = computed(() => selected.value != null && selected.value.id === actorId.value)
const summary = computed(() => summarizePeople(people.value))
const roleChanged = computed(() => selected.value != null && draftRole.value !== selected.value.role)

function roleLabel(value: string) {
  return salesRoleLabel(value)
}

function lastLoginLabel(value: string | null) {
  return formatAccountWhen(value)
}

function messageOf(caught: unknown, fallback: string) {
  const err = caught as { data?: { message?: string }, statusMessage?: string }
  return err.data?.message || err.statusMessage || fallback
}

watch(createOpen, (open) => {
  const el = createDialog.value
  if (!el) {
    return
  }
  if (open && !el.open) {
    el.showModal()
  } else if (!open && el.open) {
    el.close()
  }
})

watch(personOpen, (open) => {
  const el = personDialog.value
  if (!el) {
    return
  }
  if (open && !el.open) {
    el.showModal()
  } else if (!open && el.open) {
    el.close()
  }
})

function closeCreate() {
  createOpen.value = false
  displayName.value = ''
  email.value = ''
  role.value = 'STAFF'
  newPassword.value = ''
  errorMessage.value = ''
}

function openPerson(person: ManagedUser) {
  selected.value = person
  draftRole.value = person.role
  resetPassword.value = ''
  notice.value = ''
  errorMessage.value = ''
  confirmingLock.value = false
  personOpen.value = true
}

function closePerson() {
  personOpen.value = false
  selected.value = null
  confirmingLock.value = false
  resetPassword.value = ''
  notice.value = ''
  errorMessage.value = ''
}

async function focusById(id: string) {
  await nextTick()
  document.getElementById(id)?.focus()
}

function startLock() {
  confirmingLock.value = true
  void focusById('users-lock-confirm')
}

function cancelLock() {
  confirmingLock.value = false
  void focusById('users-lock-start')
}

function remember(updated: ManagedUser) {
  if (selected.value?.id === updated.id) {
    selected.value = updated
    draftRole.value = updated.role
  }
}

async function createUser() {
  errorMessage.value = ''
  saving.value = true
  busy.value = 'create'
  try {
    await $fetch('/api/admin/users', {
      method: 'POST',
      body: {
        displayName: displayName.value,
        email: email.value,
        role: role.value,
        ...(newPassword.value ? { password: newPassword.value } : {}),
      },
    })
    newPassword.value = ''
    closeCreate()
    await refresh()
  } catch (caught: unknown) {
    errorMessage.value = messageOf(caught, 'Could not create that user.')
  } finally {
    saving.value = false
    busy.value = ''
  }
}

async function saveRole() {
  if (!selected.value) {
    return
  }
  errorMessage.value = ''
  notice.value = ''
  saving.value = true
  busy.value = 'role'
  try {
    const updated = await $fetch<ManagedUser>(`/api/admin/users/${selected.value.id}/role`, {
      method: 'POST',
      body: { role: draftRole.value },
    })
    remember(updated)
    notice.value = 'Role saved.'
    await refresh()
  } catch (caught: unknown) {
    errorMessage.value = messageOf(caught, 'Could not change that role.')
  } finally {
    saving.value = false
    busy.value = ''
  }
}

async function setActive(active: boolean) {
  if (!selected.value) {
    return
  }
  errorMessage.value = ''
  notice.value = ''
  saving.value = true
  busy.value = 'active'
  try {
    const action = active ? 'activate' : 'deactivate'
    const updated = await $fetch<ManagedUser>(`/api/admin/users/${selected.value.id}/${action}`, { method: 'POST' })
    remember(updated)
    confirmingLock.value = false
    notice.value = active ? 'Account unlocked.' : 'Account locked.'
    await refresh()
  } catch (caught: unknown) {
    errorMessage.value = messageOf(caught, 'Could not change that account.')
  } finally {
    saving.value = false
    busy.value = ''
  }
}

async function savePassword() {
  if (!selected.value) {
    return
  }
  errorMessage.value = ''
  notice.value = ''
  saving.value = true
  busy.value = 'password'
  try {
    const updated = await $fetch<ManagedUser>(`/api/admin/users/${selected.value.id}/password-reset`, {
      method: 'POST',
      body: { password: resetPassword.value },
    })
    resetPassword.value = ''
    remember(updated)
    notice.value = 'Password saved.'
    await refresh()
  } catch (caught: unknown) {
    errorMessage.value = messageOf(caught, 'Could not save that password.')
  } finally {
    saving.value = false
    busy.value = ''
  }
}

async function requireChange() {
  if (!selected.value) {
    return
  }
  errorMessage.value = ''
  notice.value = ''
  saving.value = true
  busy.value = 'require'
  try {
    const updated = await $fetch<ManagedUser>(`/api/admin/users/${selected.value.id}/require-password-change`, { method: 'POST' })
    remember(updated)
    notice.value = 'They must change their password before the next login.'
    await refresh()
  } catch (caught: unknown) {
    errorMessage.value = messageOf(caught, 'Could not require a password change.')
  } finally {
    saving.value = false
    busy.value = ''
  }
}
</script>

<template>
  <section class="directory">
    <header class="directory-mast">
      <div>
        <h1 class="directory-title">
          Users
        </h1>
        <p
          class="directory-count"
          aria-live="polite"
        >
          {{ pending && !users ? 'Loading…' : countLabel }}
        </p>
        <ul
          v-if="users && people.length > 0"
          class="users-summary"
          aria-label="Role summary"
        >
          <li
            v-for="item in ROLES"
            :key="item.value"
          >
            <AppBadge :tone="salesRoleTone(item.value)">
              {{ item.label }}
            </AppBadge>
            {{ summary.roles[item.value] }}
          </li>
          <li v-if="summary.locked > 0">
            <AppBadge tone="warning">
              Locked
            </AppBadge>
            {{ summary.locked }}
          </li>
          <li v-if="summary.mustChange > 0">
            <AppBadge tone="muted">
              Password change due
            </AppBadge>
            {{ summary.mustChange }}
          </li>
        </ul>
      </div>
      <AppButton
        type="button"
        @click="createOpen = true"
      >
        Create user
      </AppButton>
    </header>

    <AppAlert v-if="error">
      Could not load users.
    </AppAlert>

    <div class="directory-toolbar">
      <input
        v-model="search"
        class="control directory-search"
        type="search"
        placeholder="Search name or email"
        aria-label="Search name or email"
      >
      <select
        v-model="roleFilter"
        class="control directory-filter"
        aria-label="Role"
      >
        <option value="">
          All roles
        </option>
        <option
          v-for="item in ROLES"
          :key="item.value"
          :value="item.value"
        >
          {{ item.label }}
        </option>
      </select>
      <select
        v-model="statusFilter"
        class="control directory-filter"
        aria-label="Status"
      >
        <option value="">
          All statuses
        </option>
        <option value="true">
          Active
        </option>
        <option value="false">
          Locked
        </option>
      </select>
    </div>

    <div class="table-wrap">
      <table class="data-table users-table">
        <thead>
          <tr>
            <th scope="col">
              Name
            </th>
            <th scope="col">
              Email
            </th>
            <th scope="col">
              Role
            </th>
            <th scope="col">
              Status
            </th>
            <th scope="col">
              Last login
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="pending && !users">
            <td colspan="5">
              <SalesLoading
                label="Loading users"
                :rows="3"
              />
            </td>
          </tr>
          <tr v-else-if="people.length === 0">
            <td
              colspan="5"
              class="directory-empty"
            >
              No people match.
            </td>
          </tr>
          <tr
            v-for="person in people"
            :key="person.id"
            class="directory-row"
            @click="openPerson(person)"
          >
            <td data-label="Name">
              <div class="users-cell">
                <button
                  type="button"
                  class="users-open"
                  :aria-label="`Manage ${person.displayName}`"
                  @click.stop="openPerson(person)"
                >
                  {{ person.displayName }}
                </button>
                <span
                  v-if="person.id === actorId"
                  class="users-you"
                >You</span>
              </div>
            </td>
            <td data-label="Email">
              {{ person.email }}
            </td>
            <td data-label="Role">
              <div class="users-cell">
                <AppBadge
                  class="users-badge"
                  :tone="salesRoleTone(person.role)"
                >
                  {{ roleLabel(person.role) }}
                </AppBadge>
              </div>
            </td>
            <td data-label="Status">
              <div class="users-cell">
                <AppBadge
                  class="users-badge"
                  :tone="person.active ? 'success' : 'warning'"
                >
                  {{ person.active ? 'Active' : 'Locked' }}
                </AppBadge>
                <span
                  v-if="person.mustChangePassword"
                  class="users-flag"
                >Password change due</span>
              </div>
            </td>
            <td data-label="Last login">
              {{ lastLoginLabel(person.lastLoginAt) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <dialog
      ref="createDialog"
      class="directory-dialog"
      aria-labelledby="create-user-title"
      @click.self="closeCreate"
      @close="createOpen = false"
    >
      <form
        class="directory-dialog-body"
        @submit.prevent="createUser"
      >
        <div class="directory-dialog-head">
          <h2 id="create-user-title">
            Create user
          </h2>
          <button
            type="button"
            class="btn btn-ghost"
            @click="closeCreate"
          >
            Close
          </button>
        </div>
        <AppAlert v-if="errorMessage">
          {{ errorMessage }}
        </AppAlert>
        <AppField
          label="Name"
          required
        >
          <input
            v-model="displayName"
            class="control"
            required
          >
        </AppField>
        <AppField
          label="Email"
          required
        >
          <input
            v-model="email"
            class="control"
            type="email"
            required
          >
        </AppField>
        <AppField label="Role">
          <select
            v-model="role"
            class="control"
          >
            <option
              v-for="item in ROLES"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </option>
          </select>
        </AppField>
        <AppField label="Password">
          <input
            v-model="newPassword"
            class="control"
            type="password"
            autocomplete="new-password"
          >
        </AppField>
        <p class="directory-note">
          Leave the password blank to issue a temporary one. A blank or weak password must be changed before login. A password with at least 8 characters, one uppercase letter, and one symbol is ready to use. It is not shown again.
        </p>
        <div class="directory-actions">
          <AppButton
            type="submit"
            :loading="busy === 'create'"
          >
            Create user
          </AppButton>
          <AppButton
            type="button"
            variant="secondary"
            @click="closeCreate"
          >
            Cancel
          </AppButton>
        </div>
      </form>
    </dialog>

    <dialog
      ref="personDialog"
      class="directory-drawer"
      aria-labelledby="person-title"
      @click.self="closePerson"
      @close="personOpen = false"
    >
      <div
        v-if="selected"
        class="directory-dialog-body"
      >
        <div class="directory-dialog-head">
          <div>
            <h2 id="person-title">
              {{ selected.displayName }}
            </h2>
            <p class="directory-note">
              {{ selected.email }}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost"
            @click="closePerson"
          >
            Close
          </button>
        </div>
        <dl class="directory-facts">
          <div>
            <dt>Role</dt>
            <dd>{{ roleLabel(selected.role) }}</dd>
          </div>
          <div>
            <dt>Last login</dt>
            <dd>{{ lastLoginLabel(selected.lastLoginAt) }}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{{ selected.active ? 'Active' : 'Locked' }}</dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>{{ selected.mustChangePassword ? 'Change required before login' : 'Current' }}</dd>
          </div>
        </dl>
        <AppAlert v-if="errorMessage">
          {{ errorMessage }}
        </AppAlert>
        <p
          v-else-if="notice"
          class="directory-note"
        >
          {{ notice }}
        </p>
        <p
          v-if="managingSelf"
          class="directory-note"
        >
          This is your account. You cannot lock it or change its password from here.
        </p>
        <AppField label="Role">
          <select
            v-model="draftRole"
            class="control"
            :disabled="managingSelf"
          >
            <option
              v-for="item in ROLES"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </option>
          </select>
        </AppField>
        <div class="directory-actions">
          <AppButton
            type="button"
            variant="secondary"
            :disabled="managingSelf || !roleChanged || saving"
            :loading="busy === 'role'"
            @click="saveRole"
          >
            Save role
          </AppButton>
          <AppButton
            v-if="selected.active && !confirmingLock"
            id="users-lock-start"
            type="button"
            variant="secondary"
            :disabled="managingSelf || saving"
            @click="startLock"
          >
            Lock
          </AppButton>
          <AppButton
            v-else-if="!selected.active"
            type="button"
            variant="secondary"
            :disabled="saving"
            :loading="busy === 'active'"
            @click="setActive(true)"
          >
            Unlock
          </AppButton>
        </div>
        <p
          v-if="roleChanged && !managingSelf"
          class="directory-note"
        >
          {{ roleLabel(selected.role) }} → {{ roleLabel(draftRole) }}. Save role to apply.
        </p>
        <div
          v-if="selected.active && confirmingLock"
          class="users-confirm"
          role="group"
          aria-labelledby="lock-confirm-text"
        >
          <p id="lock-confirm-text">
            Lock {{ selected.displayName }}? They cannot sign in until an admin unlocks the account.
          </p>
          <div class="directory-actions">
            <AppButton
              id="users-lock-confirm"
              type="button"
              variant="danger"
              :disabled="saving"
              :loading="busy === 'active'"
              @click="setActive(false)"
            >
              Confirm lock
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              :disabled="saving"
              @click="cancelLock"
            >
              Keep active
            </AppButton>
          </div>
        </div>
        <AppField label="New password">
          <input
            v-model="resetPassword"
            class="control"
            type="password"
            autocomplete="new-password"
            :disabled="managingSelf"
          >
        </AppField>
        <p class="directory-note">
          Saving a password does not require them to change it. The password is not shown again.
        </p>
        <div class="directory-actions">
          <AppButton
            type="button"
            variant="secondary"
            :disabled="managingSelf || resetPassword.length === 0 || saving"
            :loading="busy === 'password'"
            @click="savePassword"
          >
            Save password
          </AppButton>
          <AppButton
            type="button"
            variant="secondary"
            :disabled="managingSelf || saving"
            :loading="busy === 'require'"
            @click="requireChange"
          >
            Require password change
          </AppButton>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.users-summary {
  margin-top: 0.5rem;
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem 1rem;
  font-size: 0.8125rem;
  color: var(--color-ink);
}

.users-summary li {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-variant-numeric: tabular-nums;
}

.users-open {
  min-height: 2.75rem;
  padding: 0;
  text-align: left;
  max-width: 100%;
  font-weight: 600;
  color: var(--color-ink);
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
}

.users-open:hover,
.users-open:focus-visible {
  text-decoration-color: currentcolor;
}

.users-you,
.users-flag {
  display: block;
  margin-top: 0.125rem;
  font-size: 0.75rem;
  color: var(--color-muted);
}

.users-table td {
  vertical-align: middle;
}

.users-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
}

.users-badge {
  white-space: nowrap;
  overflow-wrap: normal;
}

.users-confirm {
  display: grid;
  gap: 0.75rem;
  border: 1px solid var(--color-line);
  border-left: 3px solid var(--color-danger-700);
  border-radius: var(--radius-md);
  background: var(--color-danger-50);
  color: var(--color-ink);
  padding: 0.75rem;
  font-size: 0.875rem;
}

.directory-facts dd,
.directory-dialog-head h2,
.directory-dialog-head .directory-note {
  overflow-wrap: anywhere;
}

.directory-dialog-head > div {
  min-width: 0;
}

/* Narrow screens: each person is a labelled card, no sideways scroll. */
@media (max-width: 639px) {
  .users-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }

  .users-table,
  .users-table tbody,
  .users-table tr,
  .users-table td {
    display: block;
    width: 100%;
    min-width: 0;
  }

  .users-table tr {
    padding: 0.5rem 0.875rem;
  }

  .users-table td {
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr);
    align-items: center;
    gap: 0.5rem;
    padding: 0.15rem 0;
  }

  .users-table td[colspan] {
    display: block;
  }

  .users-table td:not([colspan])::before {
    content: attr(data-label);
    color: var(--color-muted);
    font-size: 0.8125rem;
  }
}
</style>
