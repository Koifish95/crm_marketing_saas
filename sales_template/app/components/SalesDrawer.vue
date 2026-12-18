<script setup lang="ts">
/**
 * Sales side drawer on a native modal <dialog>: the browser traps focus and
 * Escape closes it. Focus returns to whatever opened it. A route change
 * closes it. Use v-model:open.
 */
const props = withDefaults(defineProps<{
  title: string
  description?: string
  side?: 'right' | 'left'
}>(), {
  side: 'right',
})

const open = defineModel<boolean>('open', { default: false })
const dialogEl = ref<HTMLDialogElement | null>(null)
const route = useRoute()
let opener: HTMLElement | null = null
const titleId = useId()

function sync(isOpen: boolean) {
  const el = dialogEl.value
  if (!el) {
    return
  }
  if (isOpen && !el.open) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    el.showModal()
  } else if (!isOpen && el.open) {
    el.close()
  }
}

function onClose() {
  open.value = false
  const target = opener
  opener = null
  if (target && target.isConnected) {
    target.focus()
  }
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogEl.value) {
    open.value = false
  }
}

watch(open, value => sync(value), { flush: 'post' })
onMounted(() => sync(open.value))

watch(() => route.fullPath, () => {
  open.value = false
})
</script>

<template>
  <dialog
    ref="dialogEl"
    class="sales-drawer"
    :class="props.side === 'left' ? 'sales-drawer-left' : ''"
    :aria-labelledby="titleId"
    @close="onClose"
    @click="onBackdropClick"
  >
    <div class="sales-drawer-panel">
      <header class="sales-drawer-head">
        <div class="min-w-0">
          <h2
            :id="titleId"
            class="sales-heading text-lg"
          >
            {{ title }}
          </h2>
          <p
            v-if="description"
            class="mt-0.5 text-sm text-muted"
          >
            {{ description }}
          </p>
        </div>
        <button
          type="button"
          class="sales-icon-btn"
          aria-label="Close"
          @click="open = false"
        >
          <SalesIcon
            name="close"
            class="size-5"
          />
        </button>
      </header>
      <div class="sales-drawer-body">
        <slot />
      </div>
      <footer
        v-if="$slots.footer"
        class="sales-drawer-foot"
      >
        <slot name="footer" />
      </footer>
    </div>
  </dialog>
</template>
