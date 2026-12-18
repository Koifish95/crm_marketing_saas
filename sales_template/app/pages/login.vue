<script setup lang="ts">
import { signInProblem } from '~/utils/sales-account'

definePageMeta({
  layout: 'auth',
  middleware: 'guest',
})

useHead({
  title: 'Staff login',
})

const config = useRuntimeConfig()
const consoleFor = computed(() => String(config.public.appName || 'Sales CRM'))
const route = useRoute()
const { fetch: fetchSession } = useUserSession()
const identifier = ref('')
const password = ref('')
const errorMessage = ref('')
const pending = ref(false)
const identifierInput = ref<HTMLInputElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)

onMounted(() => {
  identifierInput.value?.focus()
})

async function submit() {
  if (pending.value) {
    return
  }
  errorMessage.value = signInProblem(identifier.value, password.value)
  if (errorMessage.value) {
    ;(identifier.value.trim() ? passwordInput : identifierInput).value?.focus()
    return
  }
  pending.value = true
  try {
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : undefined
    const result = await $fetch('/api/auth/login', {
      method: 'POST',
      body: {
        identifier: identifier.value,
        password: password.value,
        redirect,
      },
    })
    await fetchSession()
    await navigateTo(result.redirectTo)
  } catch {
    errorMessage.value = 'Invalid email or password.'
    password.value = ''
    passwordInput.value?.focus()
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="sign-in">
    <AppBrandMark
      inverted
      to="/login"
    />
    <h1 class="mt-6 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
      Staff sign-in
    </h1>
    <p class="sign-in-lede">
      Internal Sales console for {{ consoleFor }}.
    </p>

    <form
      class="sign-in-card"
      novalidate
      aria-labelledby="sign-in-title"
      @submit.prevent="submit"
    >
      <h2
        id="sign-in-title"
        class="sr-only"
      >
        Sign in
      </h2>
      <AppAlert v-if="errorMessage">
        {{ errorMessage }}
      </AppAlert>
      <AppField label="Username or email">
        <input
          ref="identifierInput"
          v-model="identifier"
          type="text"
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          class="control"
          :aria-invalid="errorMessage ? 'true' : undefined"
        >
      </AppField>
      <AppField label="Password">
        <input
          ref="passwordInput"
          v-model="password"
          type="password"
          name="password"
          autocomplete="current-password"
          class="control"
          :aria-invalid="errorMessage ? 'true' : undefined"
        >
      </AppField>
      <AppButton
        type="submit"
        block
        :loading="pending"
      >
        {{ pending ? 'Signing in…' : 'Sign in' }}
      </AppButton>
    </form>
    <p class="sign-in-foot">
      Forgot your password? Ask an admin to set a new one.
    </p>
  </section>
</template>

<style scoped>
.sign-in {
  width: 100%;
  max-width: 24rem;
  margin-inline: auto;
}

.sign-in-lede {
  margin-top: 0.375rem;
  font-size: 0.875rem;
  color: rgb(255 255 255 / 0.78);
}

.sign-in-card {
  margin-top: 1.5rem;
  display: grid;
  gap: 1rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-lg);
  background: var(--color-paper);
  color: var(--color-ink);
  padding: 1.25rem;
  box-shadow: var(--sales-shadow);
}

.sign-in-foot {
  margin-top: 1rem;
  text-align: center;
  font-size: 0.8125rem;
  color: rgb(255 255 255 / 0.78);
}
</style>
