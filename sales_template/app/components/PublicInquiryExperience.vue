<script setup lang="ts">
import {
  publicInquiryAutocomplete,
  publicInquiryFieldType,
  publicInquiryLoadPath,
  publicInquiryStatusMessage,
  publicInquirySubmitBody,
  publicInquiryViewState,
  validatePublicInquiry,
  PUBLIC_INQUIRY_SUBMIT_ERROR,
  type PublicInquiryPresentation,
} from '~/utils/public-inquiry'

const props = defineProps<{
  token?: string
}>()

const runtime = useRuntimeConfig()
const brandName = computed(() => String(runtime.public.brandName || runtime.public.appName || 'Inquiry'))
const tagline = computed(() => String(runtime.public.publicTagline || ''))
const token = computed(() => String(props.token || '').trim())

const { data: untracked, error: untrackedError, pending: untrackedPending, refresh: refreshUntracked } = await useFetch<PublicInquiryPresentation>(
  '/api/public/intake',
  { immediate: !token.value },
)
const { data: tracked, error: trackedError, pending: trackedPending, refresh: refreshTracked } = await useFetch<{ token: string, intake: PublicInquiryPresentation }>(
  () => publicInquiryLoadPath(token.value),
  { immediate: Boolean(token.value) },
)

const intake = computed(() => token.value ? tracked.value?.intake : untracked.value)
const loadError = computed(() => token.value ? trackedError.value : untrackedError.value)
const pending = computed(() => token.value ? trackedPending.value : untrackedPending.value)

const values = reactive<Record<string, string>>({})
const fieldErrors = reactive<Record<string, string>>({})
const honeypot = ref('')
const submitting = ref(false)
const submitted = ref(false)
const thankYou = ref('')
const formError = ref('')
const idempotencyKey = useState(`sales-intake-key-${token.value || 'direct'}`, () => crypto.randomUUID())
const statusHeading = ref<HTMLElement | null>(null)
const formErrorEl = ref<HTMLElement | null>(null)

const view = computed(() => publicInquiryViewState({
  token: token.value,
  pending: pending.value,
  hasIntake: Boolean(intake.value),
  loadError: loadError.value,
  submitted: submitted.value,
  enabled: intake.value?.enabled,
}))

const statusMessage = computed(() => publicInquiryStatusMessage(view.value, intake.value, thankYou.value))

watch(intake, (config) => {
  if (!config) {
    return
  }
  for (const field of config.fields) {
    if (values[field.id] == null) {
      values[field.id] = ''
    }
  }
}, { immediate: true })

watch(view, async (next) => {
  if (next === 'submitted' || next === 'invalid-link' || next === 'unavailable' || next === 'load-error') {
    await nextTick()
    statusHeading.value?.focus()
  }
})

if (import.meta.server && token.value && loadError.value) {
  setResponseStatus(404)
}

useHead({
  title: computed(() => brandName.value),
})

async function retryLoad() {
  if (token.value) {
    await refreshTracked()
    return
  }
  await refreshUntracked()
}

function clearFieldError(id: string) {
  if (fieldErrors[id]) {
    fieldErrors[id] = ''
  }
}

async function submit() {
  formError.value = ''
  const config = intake.value
  if (!config) {
    return
  }
  for (const key of Object.keys(fieldErrors)) {
    fieldErrors[key] = ''
  }
  const checked = validatePublicInquiry(config.fields, values)
  if (!checked.ok) {
    Object.assign(fieldErrors, checked.errors)
    formError.value = checked.formError
    await nextTick()
    formErrorEl.value?.focus()
    return
  }
  submitting.value = true
  try {
    const result = await $fetch<{ thankYouText: string }>('/api/public/intake', {
      method: 'POST',
      body: publicInquirySubmitBody({
        token: token.value || undefined,
        idempotencyKey: idempotencyKey.value,
        honeypot: honeypot.value,
        values,
      }),
    })
    thankYou.value = result.thankYouText
    submitted.value = true
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string }, statusCode?: number }
    formError.value = err.data?.message || PUBLIC_INQUIRY_SUBMIT_ERROR
    await nextTick()
    formErrorEl.value?.focus()
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <section
    class="public-inquiry mx-auto w-full max-w-lg [overflow-wrap:anywhere]"
    :aria-busy="pending || submitting || undefined"
  >
    <header class="space-y-2">
      <p class="text-sm font-medium uppercase tracking-wide text-muted">
        {{ brandName }}
      </p>
      <h1 class="font-display text-3xl font-semibold text-navy-900">
        Inquire
      </h1>
      <p
        v-if="tagline"
        class="text-sm text-muted"
      >
        {{ tagline }}
      </p>
    </header>

    <div
      v-if="view === 'loading'"
      class="panel mt-6 p-4 sm:p-6"
    >
      <SalesLoading
        label="Loading the inquiry form"
        :rows="4"
      />
    </div>

    <div
      v-else-if="view === 'invalid-link' || view === 'load-error' || view === 'unavailable' || view === 'submitted'"
      class="panel mt-6 space-y-4 p-4 sm:p-6"
    >
      <h2
        ref="statusHeading"
        class="font-display text-xl font-semibold text-navy-900 outline-none"
        tabindex="-1"
      >
        {{ view === 'submitted' ? 'Inquiry received' : view === 'unavailable' ? 'Inquiry form unavailable' : view === 'invalid-link' ? 'Link unavailable' : 'Could not load this page' }}
      </h2>
      <AppAlert :tone="view === 'submitted' ? 'success' : view === 'unavailable' ? 'info' : 'danger'">
        {{ statusMessage }}
      </AppAlert>
      <AppButton
        v-if="view === 'load-error'"
        type="button"
        variant="secondary"
        @click="retryLoad"
      >
        Try again
      </AppButton>
    </div>

    <form
      v-else-if="view === 'form' && intake"
      class="panel mt-6 space-y-4 p-4 sm:p-6"
      novalidate
      @submit.prevent="submit"
    >
      <p
        v-if="intake.introText"
        class="text-sm text-muted"
      >
        {{ intake.introText }}
      </p>
      <p
        v-if="intake.helpText"
        class="text-sm text-muted"
      >
        {{ intake.helpText }}
      </p>
      <div
        v-if="formError"
        ref="formErrorEl"
        tabindex="-1"
        class="outline-none"
      >
        <AppAlert>
          {{ formError }}
        </AppAlert>
      </div>
      <div
        class="absolute -left-[9999px] h-0 w-0 overflow-hidden"
        aria-hidden="true"
      >
        <label>
          Website
          <input
            v-model="honeypot"
            tabindex="-1"
            autocomplete="off"
          >
        </label>
      </div>
      <AppField
        v-for="field in intake.fields"
        :key="field.id"
        :label="field.label"
        :required="field.required"
        :hint="field.helpText || undefined"
        :error="fieldErrors[field.id]"
      >
        <textarea
          v-if="field.id === 'message'"
          :id="`inquiry-${field.id}`"
          v-model="values[field.id]"
          class="control"
          :class="fieldErrors[field.id] ? 'control-error' : ''"
          rows="4"
          :required="field.required"
          :aria-invalid="fieldErrors[field.id] ? 'true' : undefined"
          autocomplete="off"
          @input="clearFieldError(field.id)"
        />
        <input
          v-else
          :id="`inquiry-${field.id}`"
          v-model="values[field.id]"
          class="control"
          :class="fieldErrors[field.id] ? 'control-error' : ''"
          :type="publicInquiryFieldType(field.id)"
          :required="field.required"
          :aria-invalid="fieldErrors[field.id] ? 'true' : undefined"
          :autocomplete="publicInquiryAutocomplete(field.id)"
          @input="clearFieldError(field.id)"
        >
      </AppField>
      <AppButton
        type="submit"
        :loading="submitting"
        block
      >
        {{ intake.submitLabel }}
      </AppButton>
    </form>
  </section>
</template>
