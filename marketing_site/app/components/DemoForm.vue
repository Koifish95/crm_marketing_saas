<script setup lang="ts">
import { demoRequestSchema } from '~~/shared/demo-request'

const route = useRoute()
const submitted = ref(false)
const pending = ref(false)
const formError = ref('')
const fieldErrors = ref<Record<string, string>>({})
let requestId: string | undefined

const form = reactive({
  firstName: '',
  lastName: '',
  academy: '',
  email: '',
  phone: '',
})

// A changed request is a new request: it gets a new idempotency key, so a retry after an
// ambiguous failure never collides with a different payload already saved under the old key.
watch(form, () => {
  requestId = undefined
}, { deep: true })

const inputClass = 'mt-1 min-h-11 w-full rounded-md border border-line bg-paper px-3 text-base'

function attribution() {
  const query = route.query
  const pick = (key: string) => {
    const value = query[key]
    return typeof value === 'string' ? value.slice(0, 200) : undefined
  }
  return {
    utm_source: pick('utm_source'),
    utm_medium: pick('utm_medium'),
    utm_campaign: pick('utm_campaign'),
    utm_content: pick('utm_content'),
    utm_term: pick('utm_term'),
    referrer: import.meta.client ? document.referrer.slice(0, 500) || undefined : undefined,
    landing_page: (import.meta.client ? window.location.pathname + window.location.search : route.fullPath).slice(0, 500),
  }
}

function newRequestId() {
  if (import.meta.client && typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function describedBy(key: string) {
  return fieldErrors.value[key] ? `demo-${key}-error` : undefined
}

async function onSubmit() {
  formError.value = ''
  fieldErrors.value = {}
  requestId ||= newRequestId()
  const parsed = demoRequestSchema.safeParse({
    ...form,
    requestId,
    attribution: attribution(),
  })
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] || 'form')
      if (!fieldErrors.value[key]) fieldErrors.value[key] = issue.message
    }
    return
  }
  pending.value = true
  try {
    await $fetch('/api/demo-request', {
      method: 'POST',
      body: parsed.data,
    })
    submitted.value = true
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode
    formError.value = status === 429
      ? 'Too many requests were sent from here. Nothing you typed was lost. Please try again in a few minutes.'
      : 'Your request was not sent. Nothing you typed was lost. Please try again in a moment.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div>
    <div
      v-if="submitted"
      class="border border-line bg-paper p-6"
      role="status"
    >
      <h2 class="font-display text-2xl font-semibold text-navy-900">
        Request received.
      </h2>
      <p class="mt-3 text-base leading-7 text-muted">
        We'll review your information and contact you to arrange a walkthrough.
      </p>
    </div>
    <form
      v-else
      class="grid gap-4 sm:grid-cols-2"
      novalidate
      aria-label="Request a demo"
      @submit.prevent="onSubmit"
    >
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="demo-firstName"
        >First name</label>
        <input
          id="demo-firstName"
          v-model="form.firstName"
          name="firstName"
          autocomplete="given-name"
          required
          :aria-invalid="Boolean(fieldErrors.firstName)"
          :aria-describedby="describedBy('firstName')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.firstName"
          id="demo-firstName-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.firstName }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="demo-lastName"
        >Last name</label>
        <input
          id="demo-lastName"
          v-model="form.lastName"
          name="lastName"
          autocomplete="family-name"
          required
          :aria-invalid="Boolean(fieldErrors.lastName)"
          :aria-describedby="describedBy('lastName')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.lastName"
          id="demo-lastName-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.lastName }}
        </p>
      </div>
      <div class="sm:col-span-2">
        <label
          class="block text-sm font-semibold text-navy-900"
          for="demo-academy"
        >Academy</label>
        <input
          id="demo-academy"
          v-model="form.academy"
          name="academy"
          autocomplete="organization"
          required
          :aria-invalid="Boolean(fieldErrors.academy)"
          :aria-describedby="describedBy('academy')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.academy"
          id="demo-academy-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.academy }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="demo-email"
        >Email</label>
        <input
          id="demo-email"
          v-model="form.email"
          name="email"
          type="email"
          autocomplete="email"
          required
          :aria-invalid="Boolean(fieldErrors.email)"
          :aria-describedby="describedBy('email')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.email"
          id="demo-email-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.email }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="demo-phone"
        >Phone</label>
        <input
          id="demo-phone"
          v-model="form.phone"
          name="phone"
          type="tel"
          autocomplete="tel"
          required
          :aria-invalid="Boolean(fieldErrors.phone)"
          :aria-describedby="describedBy('phone')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.phone"
          id="demo-phone-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.phone }}
        </p>
      </div>
      <p
        v-if="formError"
        class="rounded-md border border-brand-700 bg-brand-50 p-3 text-sm font-semibold text-brand-700 sm:col-span-2"
        role="alert"
      >
        {{ formError }}
      </p>
      <div class="sm:col-span-2">
        <PrimaryButton
          type="submit"
          :disabled="pending"
        >
          {{ pending ? 'Sending…' : 'Request a Demo' }}
        </PrimaryButton>
      </div>
    </form>
  </div>
</template>
