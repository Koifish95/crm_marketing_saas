<script setup lang="ts">
import { listSettingsSections } from '@crm/core/shared/utils/settings-registry'
import { groupSettingsByTask } from '~/utils/sales-settings'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Settings',
})

const groups = groupSettingsByTask(listSettingsSections())
</script>

<template>
  <section class="space-y-8">
    <AppPageHeader
      eyebrow="Administration"
      title="Settings"
      description="Choose what you want to set up. Each page has its own save button."
    />
    <AppEmpty
      v-if="!groups.length"
      title="No settings sections"
      description="There is nothing to set up here yet."
    />
    <div
      v-else
      class="settings-task-grid"
    >
      <SalesRowGroup
        v-for="group in groups"
        :key="group.key"
        :title="group.title"
        :description="group.description"
        as="ul"
      >
        <li
          v-for="section in group.sections"
          :key="section.id"
        >
          <NuxtLink
            :to="section.to"
            class="sales-row"
          >
            <div>
              <p class="sales-row-title">
                {{ section.title }}
              </p>
              <p
                v-if="section.description"
                class="sales-row-meta"
              >
                {{ section.description }}
              </p>
            </div>
            <span
              class="text-muted"
              aria-hidden="true"
            >›</span>
          </NuxtLink>
        </li>
      </SalesRowGroup>
    </div>
  </section>
</template>

<style scoped>
.settings-task-grid {
  display: grid;
  gap: 2rem 1.5rem;
}

@media (min-width: 1024px) {
  .settings-task-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
