<script setup lang="ts">
import { focusIfLost } from '~/utils/sales-settings'

/**
 * Save row for the Sales settings pages (issue #12). Shows whether the page has unsaved
 * edits, the last save, and, before a consequential save, what will change with a second
 * confirm click. Must sit inside the page's <form>: the main button submits it.
 */
const props = withDefaults(defineProps<{
  dirty: boolean
  saving: boolean
  savedLabel?: string
  submitLabel?: string
  consequences?: string[]
  confirming?: boolean
}>(), {
  savedLabel: '',
  submitLabel: 'Save changes',
  consequences: () => [],
  confirming: false,
})

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

const heading = ref<HTMLElement | null>(null)
const bar = ref<HTMLElement | null>(null)

// Opening the confirm list moves focus to it. Closing it (Keep editing, a finished save, or
// an edit) removes the focused button, so focus returns to the main Save button.
watch(() => props.confirming, async (value) => {
  await nextTick()
  if (value) {
    heading.value?.focus()
    return
  }
  focusIfLost(bar.value?.querySelector<HTMLElement>('.settings-save-row button[type="submit"]'), document)
})

const status = computed(() => {
  if (props.saving) {
    return 'Saving…'
  }
  if (props.dirty) {
    return 'Unsaved changes'
  }
  return props.savedLabel || 'No unsaved changes'
})
</script>

<template>
  <div
    ref="bar"
    class="settings-save-bar"
  >
    <div
      v-if="confirming && consequences.length"
      class="settings-confirm"
      data-testid="settings-confirm"
    >
      <h2
        ref="heading"
        tabindex="-1"
        class="text-sm font-semibold text-ink"
      >
        Check before saving
      </h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">
        <li
          v-for="item in consequences"
          :key="item"
          class="[overflow-wrap:anywhere]"
        >
          {{ item }}
        </li>
      </ul>
      <div class="mt-3 flex flex-wrap gap-2">
        <AppButton
          :loading="saving"
          data-testid="settings-confirm-save"
          @click="emit('confirm')"
        >
          Yes, save these changes
        </AppButton>
        <AppButton
          variant="secondary"
          :disabled="saving"
          @click="emit('cancel')"
        >
          Keep editing
        </AppButton>
      </div>
    </div>
    <div class="settings-save-row">
      <p
        class="text-sm"
        :class="dirty ? 'font-medium text-warning-800' : 'text-muted'"
        role="status"
        aria-live="polite"
        data-testid="settings-save-status"
      >
        <span
          class="settings-save-dot"
          :class="dirty ? 'is-dirty' : ''"
          aria-hidden="true"
        />
        {{ status }}
      </p>
      <AppButton
        type="submit"
        :loading="saving && !confirming"
        :disabled="confirming"
      >
        {{ submitLabel }}
      </AppButton>
    </div>
  </div>
</template>

<style scoped>
.settings-save-bar {
  position: sticky;
  bottom: 0;
  z-index: 5;
  margin-top: 1.5rem;
  border-top: 1px solid var(--color-line);
  background: var(--color-canvas);
  padding: 0.75rem 0 calc(0.75rem + env(safe-area-inset-bottom, 0px));
}

.settings-save-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.settings-save-row > p {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
}

.settings-save-dot {
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  flex-shrink: 0;
  border-radius: 9999px;
  background: var(--color-line);
}

.settings-save-dot.is-dirty {
  background: currentColor;
}

.settings-confirm {
  margin-bottom: 0.75rem;
  border: 1px solid var(--color-line);
  border-left: 3px solid currentColor;
  border-radius: 0.375rem;
  background: var(--color-paper);
  padding: 0.75rem 1rem;
  color: var(--color-warning-800, inherit);
}

.settings-confirm h2:focus-visible {
  outline: 2px solid var(--sales-accent);
  outline-offset: 2px;
}
</style>
