<script setup lang="ts">
/**
 * Collapsible stage group on the Opportunities desk. The heading is a button
 * with aria-expanded; the count is part of its accessible name.
 */
const props = defineProps<{
  stage: string
  label: string
  count: number
}>()

const collapsed = defineModel<boolean>('collapsed', { default: false })
const bodyId = computed(() => `opp-group-${props.stage}`)
</script>

<template>
  <section
    class="opp-group"
    :data-stage="stage"
  >
    <h2 class="opp-group-head">
      <button
        type="button"
        class="opp-group-toggle"
        :aria-expanded="!collapsed"
        :aria-controls="bodyId"
        @click="collapsed = !collapsed"
      >
        <svg
          viewBox="0 0 24 24"
          class="opp-group-chevron"
          :class="{ 'is-collapsed': collapsed }"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9l6 6l6-6" />
        </svg>
        <span class="font-display text-base font-semibold text-ink">{{ label }}</span>
        <span class="opp-group-count tabular-nums">
          <span class="sr-only">, </span>{{ count }}<span class="sr-only"> {{ count === 1 ? 'opportunity' : 'opportunities' }}</span>
        </span>
      </button>
    </h2>
    <div
      v-show="!collapsed"
      :id="bodyId"
    >
      <ul
        v-if="count"
        class="sales-rows"
      >
        <slot />
      </ul>
      <p
        v-else
        class="opp-group-empty"
      >
        Nothing in {{ label }}.
      </p>
    </div>
  </section>
</template>
