<script setup lang="ts">
import { SALES_THEMES, SALES_THEME_LABELS } from '~/utils/sales-theme'

withDefaults(defineProps<{
  compact?: boolean
}>(), {
  compact: false,
})

const { theme, persisted, setTheme } = useSalesTheme()
</script>

<template>
  <div class="sales-theme-switch">
    <div
      role="group"
      aria-label="Color theme"
      class="sales-segmented"
    >
      <button
        v-for="option in SALES_THEMES"
        :key="option"
        type="button"
        class="sales-segment"
        :aria-pressed="theme === option"
        :title="`${SALES_THEME_LABELS[option]} theme`"
        @click="setTheme(option)"
      >
        <SalesIcon
          :name="option === 'pine' ? 'sun' : 'moon'"
          class="size-4"
        />
        <span :class="compact ? 'sr-only' : ''">{{ SALES_THEME_LABELS[option] }}</span>
      </button>
    </div>
    <p
      v-if="!persisted && !compact"
      class="mt-1 text-xs text-muted"
      role="status"
    >
      This browser cannot save the choice. It applies until you reload.
    </p>
  </div>
</template>
