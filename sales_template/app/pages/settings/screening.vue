<script setup lang="ts">
import {
  addRecipient as addRecipientTo,
  apiErrorMessage,
  hasUnsavedChanges,
  savedAtLabel,
  screeningConsequences,
  screeningErrors,
  screeningPayload,
  settingsSnapshot,
  type FieldErrors,
  type ScreeningDraft,
  nextSubmitStep,
} from '~/utils/sales-settings'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Lead screening',
})

type ScreeningSettings = {
  serviceAreaZipPrefixes: string[]
  serviceAreaStates: string[]
  digestHour: number
  digestTimeZone: string
  alertRecipients: string[]
  delivery: {
    to: string[]
    source: 'settings' | 'env' | 'admin' | 'none'
    emailConfigured: boolean
  }
}

const { data: settings, error, pending, refresh } = await useFetch<ScreeningSettings>('/api/settings/lead-screening')

function toDraft(value: ScreeningSettings): ScreeningDraft {
  return {
    zipPrefixes: value.serviceAreaZipPrefixes.join(', '),
    states: value.serviceAreaStates.join(', '),
    digestHour: value.digestHour,
    digestTimeZone: value.digestTimeZone,
    recipients: [...value.alertRecipients],
  }
}

const draft = ref<ScreeningDraft>({ zipPrefixes: '', states: '', digestHour: 7, digestTimeZone: 'America/Denver', recipients: [] })
const saved = computed(() => settings.value ? toDraft(settings.value) : null)
const newRecipient = ref('')
const recipientError = ref('')
const testing = ref(false)
const testNotice = ref('')
const testError = ref('')
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const savedLabel = ref('')
const errors = ref<FieldErrors>({})
const confirming = ref(false)

watch(settings, (value) => {
  if (value) {
    draft.value = toDraft(value)
  }
}, { immediate: true })

const dirty = computed(() => Boolean(saved.value && hasUnsavedChanges(draft.value, saved.value)))
const consequences = computed(() => saved.value ? screeningConsequences(saved.value.recipients, draft.value) : [])

watch(() => settingsSnapshot(draft.value), () => {
  confirming.value = false
  if (dirty.value) {
    notice.value = ''
  }
  if (Object.keys(errors.value).length) {
    errors.value = screeningErrors(draft.value)
  }
})

useUnsavedSettingsGuard(dirty)

function addRecipient() {
  const result = addRecipientTo(draft.value.recipients, newRecipient.value)
  recipientError.value = result.error
  if (!result.error) {
    draft.value.recipients = result.recipients
    newRecipient.value = ''
  }
}

function removeRecipient(address: string) {
  draft.value.recipients = draft.value.recipients.filter(item => item !== address)
}

const deliveryNote = computed(() => {
  const delivery = settings.value?.delivery
  if (!delivery) {
    return ''
  }
  if (!delivery.emailConfigured) {
    return 'Email sending is not set up for this environment, so no lead emails go out.'
  }
  if (delivery.source === 'none') {
    return 'No lead emails go out from this environment until an address is added here.'
  }
  const who = delivery.to.join(', ')
  return delivery.source === 'settings'
    ? `Lead emails go to: ${who}.`
    : `The list is empty, so lead emails go to the account's default address: ${who}.`
})

// Saved addresses only: the server refuses to test anything that is not on the saved list.
const savedRecipients = computed(() => settings.value?.delivery.to ?? [])
const selected = ref<string[]>([])

async function sendTest(to?: string[]) {
  testNotice.value = ''
  testError.value = ''
  testing.value = true
  try {
    const result = await $fetch<{ results: Array<{ to: string, sent: boolean, reason?: string }>, reason?: string }>(
      '/api/settings/lead-screening/test-email',
      { method: 'POST', body: to ? { to } : {} },
    )
    if (result.reason === 'not_configured') {
      testError.value = 'No test sent: there is no recipient, or email sending is not set up here.'
      return
    }
    const ok = result.results.filter(row => row.sent).map(row => row.to)
    const failed = result.results.filter(row => !row.sent).map(row => `${row.to} (${row.reason ?? 'error'})`)
    if (ok.length) {
      testNotice.value = `Test email accepted for ${ok.join(', ')}. Check each inbox and spam folder.`
    }
    if (failed.length) {
      testError.value = `Not sent: ${failed.join(', ')}.`
    }
  } catch (caught: unknown) {
    testError.value = apiErrorMessage(caught, 'Could not send the test email.')
  } finally {
    testing.value = false
  }
}

async function submit() {
  formError.value = ''
  errors.value = screeningErrors(draft.value)
  const step = nextSubmitStep({ errors: errors.value, consequences: consequences.value, confirming: confirming.value })
  if (step === 'fix') {
    formError.value = 'Fix the highlighted fields, then save again.'
    await nextTick()
    document.querySelector<HTMLElement>('#screening-settings [aria-invalid="true"]')?.focus()
    return
  }
  if (step === 'confirm') {
    confirming.value = true
    return
  }
  await save()
}

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch('/api/settings/lead-screening', {
      method: 'PATCH',
      body: screeningPayload(draft.value),
    })
    await refresh()
    confirming.value = false
    selected.value = selected.value.filter(address => savedRecipients.value.includes(address))
    savedLabel.value = savedAtLabel(new Date())
    notice.value = 'Lead screening saved.'
  } catch (caught: unknown) {
    formError.value = apiErrorMessage(caught, 'Could not save lead screening.')
  } finally {
    saving.value = false
  }
}

function invalid(key: string) {
  return errors.value[key] ? 'true' : undefined
}
</script>

<template>
  <section class="space-y-6">
    <AppPageHeader
      eyebrow="Settings · Take in leads"
      title="Lead screening"
      description="Website leads are screened into Real (emailed right away), Suspicious (one email a day), and Spam (kept, hidden, never emailed). Nothing is dropped."
    >
      <template #actions>
        <NuxtLink
          to="/settings"
          class="btn btn-secondary"
        >
          All settings
        </NuxtLink>
      </template>
    </AppPageHeader>
    <AppAlert v-if="formError">
      {{ formError }}
    </AppAlert>
    <AppAlert
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <SalesLoading
      v-if="pending && !settings"
      label="Loading lead screening"
      :rows="4"
    />
    <div
      v-else-if="error && !settings"
      class="space-y-3"
    >
      <AppAlert>Could not load lead screening.</AppAlert>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
    </div>
    <form
      v-else
      id="screening-settings"
      class="space-y-6"
      novalidate
      @submit.prevent="submit"
    >
      <AppPanel
        title="Who gets lead emails"
        description="These addresses get each Real lead right away and the daily Suspicious digest. Spam is never emailed."
      >
        <div class="space-y-4">
          <ul
            v-if="draft.recipients.length"
            class="screening-recipients"
            aria-label="Lead email addresses"
          >
            <li
              v-for="address in draft.recipients"
              :key="address"
              class="screening-recipient"
            >
              <span class="min-w-0 [overflow-wrap:anywhere]">{{ address }}</span>
              <span class="flex shrink-0 items-center gap-2">
                <AppBadge
                  v-if="!saved?.recipients.includes(address)"
                  tone="warning"
                >
                  Not saved
                </AppBadge>
                <AppButton
                  type="button"
                  variant="ghost"
                  :aria-label="`Remove ${address}`"
                  @click="removeRecipient(address)"
                >
                  Remove
                </AppButton>
              </span>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
          >
            No addresses on the list.
          </p>
          <div class="flex flex-wrap items-start gap-2">
            <AppField
              class="min-w-0 flex-1 basis-64"
              label="Add an email address"
              :hint="draft.recipients.length >= 10 ? 'The list is full (10 addresses).' : ''"
              :error="recipientError || errors.recipients"
            >
              <input
                v-model="newRecipient"
                class="control"
                :class="{ 'control-error': recipientError }"
                :aria-invalid="recipientError ? 'true' : invalid('recipients')"
                type="email"
                autocomplete="off"
                @keydown.enter.prevent="addRecipient"
              >
            </AppField>
            <AppButton
              type="button"
              variant="secondary"
              class="sm:mt-7"
              :disabled="draft.recipients.length >= 10"
              @click="addRecipient"
            >
              Add
            </AppButton>
          </div>
          <p class="text-sm text-ink [overflow-wrap:anywhere]">
            {{ deliveryNote }}
          </p>
        </div>
      </AppPanel>

      <AppPanel
        v-if="savedRecipients.length"
        title="Test delivery"
        description="Sends one test email to each chosen saved address."
      >
        <div class="space-y-3">
          <AppAlert
            v-if="testError"
          >
            {{ testError }}
          </AppAlert>
          <AppAlert
            v-if="testNotice"
            tone="success"
          >
            {{ testNotice }}
          </AppAlert>
          <p
            v-if="dirty"
            class="text-xs text-muted"
          >
            You have unsaved changes. Tests go to the saved addresses below.
          </p>
          <ul class="divide-y divide-line">
            <li
              v-for="address in savedRecipients"
              :key="address"
              class="flex flex-wrap items-center justify-between gap-2 text-sm"
            >
              <label class="touch-row min-w-0 flex-1 items-center">
                <input
                  v-model="selected"
                  type="checkbox"
                  :value="address"
                >
                <span class="min-w-0 [overflow-wrap:anywhere]">{{ address }}</span>
              </label>
              <AppButton
                type="button"
                variant="ghost"
                :disabled="testing"
                :aria-label="`Send a test to ${address}`"
                @click="sendTest([address])"
              >
                Test
              </AppButton>
            </li>
          </ul>
          <div class="flex flex-wrap gap-2">
            <AppButton
              type="button"
              variant="secondary"
              :disabled="testing || !selected.length"
              @click="sendTest(selected.filter(address => savedRecipients.includes(address)))"
            >
              Test selected ({{ selected.length }})
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              :loading="testing"
              @click="sendTest()"
            >
              Test all
            </AppButton>
          </div>
        </div>
      </AppPanel>

      <AppPanel
        title="Service area"
        description="A lead from outside these areas is marked Suspicious."
      >
        <div class="sales-form">
          <AppField
            label="ZIP prefixes"
            hint="Comma-separated, for example 84 for Utah. A lead with a ZIP outside these is Suspicious."
            :error="errors.zipPrefixes"
          >
            <input
              v-model="draft.zipPrefixes"
              class="control"
              :class="{ 'control-error': errors.zipPrefixes }"
              :aria-invalid="invalid('zipPrefixes')"
              inputmode="numeric"
            >
          </AppField>
          <AppField
            label="States"
            hint="Two-letter codes, for example UT. Used when an address has a state but no ZIP. Leave both empty to skip the area check."
            :error="errors.states"
          >
            <input
              v-model="draft.states"
              class="control"
              :class="{ 'control-error': errors.states }"
              :aria-invalid="invalid('states')"
            >
          </AppField>
        </div>
      </AppPanel>

      <AppPanel
        title="Daily Suspicious digest"
        description="One email a day listing every new Suspicious lead and why it was flagged."
      >
        <p class="mb-4 text-sm text-muted">
          Leads that might be real but have warning signs (for example an address outside the service area, scam-like wording, or a link) are not emailed one by one. Instead, once a day at the time below, one email lists every new Suspicious lead with the reason it was flagged, so you can review them in one place. No email is sent on days without Suspicious leads. Anything that turns out to be real can be moved to Real on the lead's page.
        </p>
        <div class="sales-form">
          <AppField
            label="Hour (0–23)"
            :error="errors.digestHour"
          >
            <input
              v-model.number="draft.digestHour"
              class="control"
              :class="{ 'control-error': errors.digestHour }"
              :aria-invalid="invalid('digestHour')"
              type="number"
              min="0"
              max="23"
            >
          </AppField>
          <AppField
            label="Time zone"
            :error="errors.digestTimeZone"
          >
            <input
              v-model="draft.digestTimeZone"
              class="control"
              :class="{ 'control-error': errors.digestTimeZone }"
              :aria-invalid="invalid('digestTimeZone')"
            >
          </AppField>
        </div>
      </AppPanel>

      <SettingsSaveBar
        :dirty="dirty"
        :saving="saving"
        :saved-label="savedLabel"
        :consequences="consequences"
        :confirming="confirming"
        submit-label="Save"
        @confirm="save"
        @cancel="confirming = false"
      />
    </form>
  </section>
</template>

<style scoped>
.screening-recipients {
  border-top: 1px solid var(--color-line);
  border-bottom: 1px solid var(--color-line);
}

.screening-recipient {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0;
  font-size: 0.875rem;
}

.screening-recipient + .screening-recipient {
  border-top: 1px solid var(--color-line);
}
</style>
