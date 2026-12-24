<script setup lang="ts">
import type { FleetEnvironment } from '~~/shared/utils/fleet'
import { INITIAL_ACCESS_USERNAME } from '~~/shared/utils/provision'

const props = defineProps<{
  env: FleetEnvironment
  /** Names the environment when several are on one page. */
  label?: string
}>()
const emit = defineEmits<{ done: [] }>()

const password = ref('')
const busy = ref(false)
const notice = ref('')
const errorMessage = ref('')
const heading = computed(() => props.label ? `First sign-in · ${props.label}` : 'First sign-in')
const generated = computed(() => props.env.firstSignIn === 'generated')
const handedOver = computed(() => Boolean(props.env.firstSignInHandedOverAt))

async function togglePassword() {
  notice.value = ''
  errorMessage.value = ''
  if (password.value) {
    password.value = ''
    return
  }
  busy.value = true
  try {
    const result = await $fetch<{ password: string }>(`/api/environments/${props.env.id}/first-sign-in/show`, { method: 'POST' })
    password.value = result.password
  } catch (error) {
    errorMessage.value = fetchMessage(error, 'Could not read the first password.')
  } finally {
    busy.value = false
  }
}

async function copy(name: string, value: string) {
  notice.value = ''
  errorMessage.value = ''
  try {
    await navigator.clipboard.writeText(value)
    notice.value = `${name} copied.`
  } catch {
    errorMessage.value = `Could not copy. Select the ${name.toLowerCase()} and copy it by hand.`
  }
}

async function close() {
  password.value = ''
  if (handedOver.value) {
    emit('done')
    return
  }
  busy.value = true
  errorMessage.value = ''
  try {
    await $fetch(`/api/environments/${props.env.id}/first-sign-in/handed-over`, { method: 'POST' })
    emit('done')
  } catch (error) {
    errorMessage.value = fetchMessage(error, 'Could not mark this as handed over.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section
    class="card first-sign-in"
    :aria-label="heading"
  >
    <h2>{{ heading }}</h2>
    <template v-if="generated">
      <dl class="dl">
        <dt>Address</dt>
        <dd class="row">
          <AppAccessLink :href="env.accessUrl" />
          <button
            type="button"
            class="secondary"
            aria-label="Copy address"
            @click="copy('Address', env.accessUrl)"
          >
            Copy
          </button>
        </dd>
        <dt>User name</dt>
        <dd class="row">
          <code>{{ INITIAL_ACCESS_USERNAME }}</code>
          <button
            type="button"
            class="secondary"
            aria-label="Copy user name"
            @click="copy('User name', INITIAL_ACCESS_USERNAME)"
          >
            Copy
          </button>
        </dd>
        <dt>Password</dt>
        <dd class="row">
          <code data-testid="first-password">{{ password || '••••••••••••' }}</code>
          <button
            type="button"
            class="secondary"
            :aria-label="password ? 'Hide password' : 'Show password'"
            :disabled="busy"
            @click="togglePassword"
          >
            {{ password ? 'Hide' : 'Show' }}
          </button>
          <button
            type="button"
            class="secondary"
            aria-label="Copy password"
            :disabled="!password"
            @click="copy('Password', password)"
          >
            Copy
          </button>
        </dd>
      </dl>
      <p class="muted">
        This password works only until someone signs in and changes it. The Control Plane does not know the new one.
      </p>
    </template>
    <p v-else>
      This environment started with the earlier shared first sign-in. Confirm with the customer that the password was changed.
    </p>
    <button
      type="button"
      :disabled="busy"
      @click="close"
    >
      {{ handedOver ? 'Close' : 'Mark as handed over' }}
    </button>
    <p
      v-if="errorMessage"
      class="action-error"
      role="status"
    >
      {{ errorMessage }}
    </p>
    <p
      v-else-if="notice"
      class="action-status"
      role="status"
    >
      {{ notice }}
    </p>
  </section>
</template>
