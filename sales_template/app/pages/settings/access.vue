<script setup lang="ts">
import { SEEDED_USER_ROLES, SEEDED_USER_ROLE_RIGHTS, salesAccessRightList } from '#shared/utils/access-rights'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Access',
})

// Read Sales' own list, not the Core registry: in the server render the page can get a
// separate, empty copy of that registry, which caused a hydration mismatch.
const rights = salesAccessRightList()
const roles = SEEDED_USER_ROLES.map(role => ({
  ...role,
  rights: (SEEDED_USER_ROLE_RIGHTS[role.code] ?? []).map(code => rights.find(right => right.code === code)?.label ?? code),
}))
</script>

<template>
  <section class="space-y-8">
    <AppPageHeader
      eyebrow="Settings"
      title="Access"
      description="Sales-owned Access Rights registered on the Core catalog. Read only here. A person's role on Users decides which rights they get."
    >
      <template #actions>
        <NuxtLink
          to="/settings"
          class="btn btn-secondary"
        >
          All settings
        </NuxtLink>
        <NuxtLink
          to="/users"
          class="btn btn-secondary"
        >
          Users
        </NuxtLink>
      </template>
    </AppPageHeader>

    <SalesRowGroup
      title="What each right allows"
      description="Pages hide what a person cannot use, and the server checks the same right again on every request."
      :count="rights.length"
      as="ul"
    >
      <li
        v-if="!rights.length"
        class="sales-row"
      >
        <p class="sales-row-meta">
          No Access Rights are registered.
        </p>
      </li>
      <li
        v-for="right in rights"
        :key="right.code"
        class="sales-row"
      >
        <div>
          <p class="sales-row-title">
            {{ right.label }}
          </p>
          <p
            v-if="right.description"
            class="sales-row-meta"
          >
            {{ right.description }}
          </p>
        </div>
        <code class="access-code">{{ right.code }}</code>
      </li>
    </SalesRowGroup>

    <SalesRowGroup
      title="Starting roles"
      description="Roles this app starts with and the rights each one grants. Administrators can open every Sales page."
      as="ul"
    >
      <li
        v-for="role in roles"
        :key="role.code"
        class="sales-row"
      >
        <div>
          <p class="sales-row-title">
            {{ role.name }}
          </p>
          <p class="sales-row-meta">
            {{ role.description }}
          </p>
        </div>
        <p class="access-role-rights">
          {{ role.rights.join(' · ') || 'No rights' }}
        </p>
      </li>
    </SalesRowGroup>
  </section>
</template>

<style scoped>
.access-code {
  max-width: 45%;
  overflow-wrap: anywhere;
  border-radius: 0.25rem;
  background: var(--color-canvas);
  padding: 0.125rem 0.375rem;
  font-size: 0.75rem;
  color: var(--color-muted);
}

.access-role-rights {
  max-width: 45%;
  text-align: right;
  font-size: 0.875rem;
  color: var(--color-ink);
}
</style>
