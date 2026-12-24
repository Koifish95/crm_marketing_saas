<script setup lang="ts">
import { businessTypes, callRequestSchema } from '~~/shared/call-request'

const route = useRoute()
const submitted = ref(false)
const pending = ref(false)
const formError = ref('')
const fieldErrors = ref<Record<string, string>>({})
let requestId: string | undefined

const form = reactive({
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  businessName: '',
  businessType: '',
  message: '',
})

// A changed request is a new request: it gets a new idempotency key, so a retry after an
// ambiguous failure never collides with a different payload already saved under the old key.
watch(form, () => {
  requestId = undefined
}, { deep: true })

const inputClass = 'mt-1 min-h-11 w-full rounded-md border border-navy-600 bg-paper px-3 text-base text-ink'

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
  return fieldErrors.value[key] ? `call-${key}-error` : undefined
}

async function onSubmit() {
  formError.value = ''
  fieldErrors.value = {}
  requestId ||= newRequestId()
  const parsed = callRequestSchema.safeParse({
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
    await $fetch('/api/call-request', {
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
      class="rounded-md border border-line bg-paper p-6"
      role="status"
    >
      <h3 class="font-display text-2xl font-semibold text-navy-900">
        Request received.
      </h3>
      <p class="mt-3 text-base leading-7 text-muted">
        We'll review your information and contact you to set up the call.
      </p>
    </div>
    <form
      v-else
      class="grid gap-4 sm:grid-cols-2"
      novalidate
      aria-label="Book a 15-minute call"
      @submit.prevent="onSubmit"
    >
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-firstName"
        >First name</label>
        <input
          id="call-firstName"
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
          id="call-firstName-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.firstName }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-lastName"
        >Last name</label>
        <input
          id="call-lastName"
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
          id="call-lastName-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.lastName }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-email"
        >Email</label>
        <input
          id="call-email"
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
          id="call-email-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.email }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-phone"
        >Phone <span class="font-normal text-muted">(optional)</span></label>
        <input
          id="call-phone"
          v-model="form.phone"
          name="phone"
          type="tel"
          autocomplete="tel"
          :aria-invalid="Boolean(fieldErrors.phone)"
          :aria-describedby="describedBy('phone')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.phone"
          id="call-phone-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.phone }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-businessName"
        >Business name</label>
        <input
          id="call-businessName"
          v-model="form.businessName"
          name="businessName"
          autocomplete="organization"
          required
          :aria-invalid="Boolean(fieldErrors.businessName)"
          :aria-describedby="describedBy('businessName')"
          :class="inputClass"
        >
        <p
          v-if="fieldErrors.businessName"
          id="call-businessName-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.businessName }}
        </p>
      </div>
      <div>
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-businessType"
        >Type of business</label>
        <select
          id="call-businessType"
          v-model="form.businessType"
          name="businessType"
          required
          :aria-invalid="Boolean(fieldErrors.businessType)"
          :aria-describedby="describedBy('businessType')"
          :class="inputClass"
        >
          <option
            value=""
            disabled
          >
            Choose one
          </option>
          <option
            v-for="type in businessTypes"
            :key="type"
            :value="type"
          >
            {{ type }}
          </option>
        </select>
        <p
          v-if="fieldErrors.businessType"
          id="call-businessType-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.businessType }}
        </p>
      </div>
      <div class="sm:col-span-2">
        <label
          class="block text-sm font-semibold text-navy-900"
          for="call-message"
        >What would you like to talk about? <span class="font-normal text-muted">(optional)</span></label>
        <textarea
          id="call-message"
          v-model="form.message"
          name="message"
          rows="4"
          :aria-invalid="Boolean(fieldErrors.message)"
          :aria-describedby="describedBy('message')"
          class="mt-1 w-full rounded-md border border-navy-600 bg-paper px-3 py-2 text-base text-ink"
        />
        <p
          v-if="fieldErrors.message"
          id="call-message-error"
          class="mt-1 text-sm text-brand-700"
        >
          {{ fieldErrors.message }}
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
          {{ pending ? 'Sending…' : 'Book a 15-minute call' }}
        </PrimaryButton>
      </div>
    </form>
  </div>
</template>
