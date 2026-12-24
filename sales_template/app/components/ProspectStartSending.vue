<script setup lang="ts">
import { SENDING_HELD_REASON, sendingReadyMessage, type SendingHold } from '#shared/utils/prospect-desk'

/** Shown while everything is set up but the owner has not yet started sending. */
defineProps<{ hold: SendingHold }>()
const emit = defineEmits<{ started: [] }>()

const starting = ref(false)
const failed = ref('')

async function start() {
  failed.value = ''
  starting.value = true
  try {
    await $fetch('/api/prospects/start', { method: 'POST' })
    emit('started')
  } catch (caught: unknown) {
    failed.value = (caught as { data?: { message?: string } }).data?.message || 'Sending did not start.'
  } finally {
    starting.value = false
  }
}
</script>

<template>
  <div
    class="scroll-mt-24 rounded-md border border-l-[3px] border-amber-200 bg-warning-50 px-3 py-3 text-sm text-warning-800 [overflow-wrap:anywhere]"
    role="status"
    tabindex="-1"
    data-testid="prospect-start-sending"
  >
    <p class="font-medium">
      {{ sendingReadyMessage(hold) }}
    </p>
    <p class="mt-1">
      {{ SENDING_HELD_REASON }}
    </p>
    <AppButton
      class="mt-3"
      type="button"
      :loading="starting"
      @click="start"
    >
      Start sending
    </AppButton>
    <p
      v-if="failed"
      class="mt-2 text-danger-700"
      role="alert"
    >
      {{ failed }}
    </p>
  </div>
</template>
