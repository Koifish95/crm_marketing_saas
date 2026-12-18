<script setup lang="ts">
withDefaults(defineProps<{
  label?: string
  rows?: number
}>(), {
  label: 'Loading',
  rows: 3,
})
</script>

<template>
  <div
    class="sales-loading"
    role="status"
    aria-live="polite"
  >
    <span class="sr-only">{{ label }}…</span>
    <div
      v-for="index in rows"
      :key="index"
      class="sales-skeleton-row"
      aria-hidden="true"
    >
      <span class="sales-skeleton w-2/5" />
      <span class="sales-skeleton w-1/4" />
    </div>
  </div>
</template>
