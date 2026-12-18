<script setup lang="ts">
/**
 * Grouped rows with thin rules. Put `.sales-row` elements (li, a, or div) in
 * the default slot. Pass `as="ul"` for a plain list.
 */
withDefaults(defineProps<{
  title?: string
  description?: string
  count?: number | string
  as?: 'div' | 'ul' | 'ol'
}>(), {
  as: 'div',
})
</script>

<template>
  <section class="sales-row-group">
    <header
      v-if="title || $slots.actions"
      class="sales-row-group-head"
    >
      <div class="min-w-0">
        <h2
          v-if="title"
          class="sales-row-group-title"
        >
          {{ title }}
          <span
            v-if="count !== undefined"
            class="ml-1 font-sans text-xs font-normal text-muted tabular-nums"
          >{{ count }}</span>
        </h2>
        <p
          v-if="description"
          class="mt-0.5 text-sm text-muted"
        >
          {{ description }}
        </p>
      </div>
      <div
        v-if="$slots.actions"
        class="flex flex-wrap items-center gap-2"
      >
        <slot name="actions" />
      </div>
    </header>
    <component
      :is="as"
      class="sales-rows"
    >
      <slot />
    </component>
  </section>
</template>
