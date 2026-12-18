<script setup lang="ts">
import { PASSWORD_POLICY_COPY } from '@crm/core/shared/utils/password-policy'
import { passwordChangeProblem } from '~/utils/sales-account'

definePageMeta({
  layout: 'auth',
  middleware: 'auth',
})

useHead({
  title: 'Change password',
})

const { user, fetch: fetchSession, clear } = useUserSession()
const forced = computed(() => Boolean(user.value?.mustChangePassword))
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const errorMessage = ref('')
const pending = ref(false)
const currentInput = ref<HTMLInputElement | null>(null)

onMounted(() => {
  currentInput.value?.focus()
})

async function submit() {
  if (pending.value) {
    return
  }
  errorMessage.value = passwordChangeProblem({
    currentPassword: currentPassword.value,
    newPassword: newPassword.value,
    confirmPassword: confirmPassword.value,
  })
  if (errorMessage.value) {
    return
  }
  pending.value = true
  try {
    const result = await $fetch('/api/auth/password', {
      method: 'POST',
      body: {
        currentPassword: currentPassword.value,
        newPassword: newPassword.value,
      },
    })
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    await fetchSession()
    await navigateTo(result.redirectTo || '/dashboard')
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string }, message?: string }
    errorMessage.value = err.data?.message || err.message || 'Could not change that password.'
  } finally {
    pending.value = false
  }
}

async function logout() {
  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // Session is cleared locally even if the request fails.
  }
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <section class="password-page">
    <AppBrandMark
      inverted
      to="/login"
    />
    <h1 class="mt-6 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
      {{ forced ? 'Set a permanent password' : 'Change password' }}
    </h1>
    <p class="password-lede">
      {{ forced
        ? 'You must choose a new password before using the rest of the app.'
        : 'Use a password only you know. This signs you in on this browser again.' }}
    </p>

    <form
      class="password-card"
      novalidate
      @submit.prevent="submit"
    >
      <AppAlert v-if="errorMessage">
        {{ errorMessage }}
      </AppAlert>
      <AppField
        label="Current password"
        :hint="forced ? 'The temporary password you were given.' : undefined"
        required
      >
        <input
          ref="currentInput"
          v-model="currentPassword"
          type="password"
          required
          autocomplete="current-password"
          class="control"
        >
      </AppField>
      <AppField
        label="New password"
        :hint="PASSWORD_POLICY_COPY"
        required
      >
        <input
          v-model="newPassword"
          type="password"
          required
          autocomplete="new-password"
          class="control"
        >
      </AppField>
      <AppField
        label="Confirm new password"
        required
      >
        <input
          v-model="confirmPassword"
          type="password"
          required
          autocomplete="new-password"
          class="control"
        >
      </AppField>
      <AppButton
        type="submit"
        block
        :loading="pending"
      >
        Save password
      </AppButton>
    </form>
    <p class="password-foot">
      <NuxtLink
        v-if="!forced"
        to="/account"
      >
        Back to account
      </NuxtLink>
      <button
        type="button"
        @click="logout"
      >
        Sign out
      </button>
    </p>
  </section>
</template>

<style scoped>
.password-page {
  width: 100%;
  max-width: 24rem;
  margin-inline: auto;
}

.password-lede {
  margin-top: 0.375rem;
  font-size: 0.875rem;
  color: rgb(255 255 255 / 0.78);
}

.password-card {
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

.password-foot {
  margin-top: 1rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem 1.5rem;
  font-size: 0.875rem;
  color: rgb(255 255 255 / 0.85);
}

.password-foot a,
.password-foot button {
  min-height: 2.75rem;
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
