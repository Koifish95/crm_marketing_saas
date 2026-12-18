<script setup lang="ts">
import { salesThemeBootScript } from '~/utils/sales-theme'

const config = useRuntimeConfig()
const appEnv = computed(() => String(config.public.appEnv || 'dev'))

useHead({
  htmlAttrs: {
    'data-app-env': appEnv,
  },
  script: [
    {
      // Sets data-sales-theme before first paint so a stored Charcoal
      // choice does not flash Pine. Pine needs no attribute (CSS default).
      key: 'sales-theme-boot',
      innerHTML: salesThemeBootScript,
      tagPosition: 'head',
      tagPriority: 'critical',
    },
  ],
})
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
