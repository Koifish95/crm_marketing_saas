<script setup lang="ts">
import { SALES_ROLES, salesRoleLabel } from '~/utils/sales-account'

definePageMeta({
  layout: 'internal',
  middleware: 'auth',
})

useHead({
  title: 'Account',
})

const { user } = useUserSession()
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const roleSummary = computed(() => SALES_ROLES.find(item => item.value === user.value?.role)?.summary ?? '')
</script>

<template>
  <section class="account-page">
    <AppPageHeader
      title="Account"
      description="Your sign-in details on this Sales console."
    />

    <AppEmpty
      v-if="!user"
      title="Not signed in"
      description="Sign in again to see your account."
    >
      <NuxtLink
        to="/login"
        class="btn btn-primary"
      >
        Sign in
      </NuxtLink>
    </AppEmpty>

    <template v-else>
      <div class="account-card panel">
        <dl class="account-facts">
          <div>
            <dt>Name</dt>
            <dd>{{ user.displayName }}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>{{ user.email }}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>
              {{ salesRoleLabel(user.role) }}
              <span
                v-if="roleSummary"
                class="account-hint"
              >{{ roleSummary }}</span>
            </dd>
          </div>
        </dl>
        <p class="account-note">
          Only an admin can change your name, email or role.
        </p>
      </div>

      <div class="account-card panel">
        <h2 class="account-heading">
          Password
        </h2>
        <p class="account-note">
          Change the password you use to sign in. You stay signed in on this browser.
        </p>
        <NuxtLink
          to="/account/password"
          class="btn btn-primary account-action"
        >
          Change password
        </NuxtLink>
      </div>

      <nav
        v-if="isAdmin"
        class="account-card panel"
        aria-labelledby="account-admin-title"
      >
        <h2
          id="account-admin-title"
          class="account-heading"
        >
          Administration
        </h2>
        <ul class="account-links">
          <li>
            <NuxtLink to="/users">
              Users and roles
            </NuxtLink>
          </li>
          <li>
            <NuxtLink to="/security">
              Security activity
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </template>
  </section>
</template>

<style scoped>
.account-page {
  display: grid;
  gap: 1.25rem;
  max-width: 40rem;
}

.account-card {
  padding: 1rem 1.25rem;
  display: grid;
  gap: 0.75rem;
  justify-items: start;
}

.account-facts {
  display: grid;
  gap: 0.75rem;
  width: 100%;
  margin: 0;
}

.account-facts > div {
  display: grid;
  gap: 0.125rem;
}

@media (min-width: 640px) {
  .account-facts > div {
    grid-template-columns: 7rem minmax(0, 1fr);
    gap: 1rem;
  }
}

.account-facts dt {
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.account-facts dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--color-ink);
  font-weight: 500;
}

.account-hint {
  display: block;
  font-weight: 400;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.account-heading {
  font-family: var(--font-display);
  font-size: 1.125rem;
  font-weight: 600;
  color: var(--color-ink);
}

.account-note {
  font-size: 0.875rem;
  color: var(--color-muted);
}

.account-links {
  display: grid;
  gap: 0.25rem;
}

.account-links a {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  color: var(--color-ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
