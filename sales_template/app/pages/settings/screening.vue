<script setup lang="ts">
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

const { data: settings, error, refresh } = await useFetch<ScreeningSettings>('/api/settings/lead-screening')
const zipPrefixes = ref('')
const states = ref('')
const digestHour = ref(7)
const digestTimeZone = ref('America/Denver')
const recipients = ref<string[]>([])
const newRecipient = ref('')
const testing = ref(false)
const testNotice = ref('')
const saving = ref(false)
const notice = ref('')
const formError = ref('')

watch(settings, (value) => {
  if (!value) {
    return
  }
  zipPrefixes.value = value.serviceAreaZipPrefixes.join(', ')
  states.value = value.serviceAreaStates.join(', ')
  digestHour.value = value.digestHour
  digestTimeZone.value = value.digestTimeZone
  recipients.value = [...value.alertRecipients]
}, { immediate: true })

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

function addRecipient() {
  const address = newRecipient.value.trim().toLowerCase()
  formError.value = ''
  if (!EMAIL.test(address)) {
    formError.value = 'Enter a valid email address.'
    return
  }
  if (!recipients.value.includes(address)) {
    recipients.value.push(address)
  }
  newRecipient.value = ''
}

function removeRecipient(address: string) {
  recipients.value = recipients.value.filter(item => item !== address)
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
const unsaved = computed(() => recipients.value.join('|') !== (settings.value?.alertRecipients ?? []).join('|'))

async function sendTest(to?: string[]) {
  testNotice.value = ''
  formError.value = ''
  testing.value = true
  try {
    const result = await $fetch<{ results: Array<{ to: string, sent: boolean, reason?: string }>, reason?: string }>(
      '/api/settings/lead-screening/test-email',
      { method: 'POST', body: to ? { to } : {} },
    )
    if (result.reason === 'not_configured') {
      formError.value = 'No test sent: there is no recipient, or email sending is not set up here.'
      return
    }
    const ok = result.results.filter(row => row.sent).map(row => row.to)
    const failed = result.results.filter(row => !row.sent).map(row => `${row.to} (${row.reason ?? 'error'})`)
    if (ok.length) {
      testNotice.value = `Test email accepted for ${ok.join(', ')}. Check each inbox and spam folder.`
    }
    if (failed.length) {
      formError.value = `Not sent: ${failed.join(', ')}.`
    }
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not send the test email.'
  } finally {
    testing.value = false
  }
}

function list(value: string) {
  return value.split(/[,\s]+/).map(item => item.trim()).filter(Boolean)
}

async function save() {
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch('/api/settings/lead-screening', {
      method: 'PATCH',
      body: {
        serviceAreaZipPrefixes: list(zipPrefixes.value),
        serviceAreaStates: list(states.value),
        digestHour: Number(digestHour.value),
        digestTimeZone: digestTimeZone.value,
        alertRecipients: recipients.value,
      },
    })
    await refresh()
    notice.value = 'Lead screening saved.'
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Could not save lead screening.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="space-y-6">
    <AppPageHeader
      title="Lead screening"
      description="Website leads are screened into Real (emailed right away), Suspicious (one email a day), and Spam (kept, hidden, never emailed). Nothing is dropped."
    />
    <AppAlert v-if="error || formError">
      {{ formError || 'Could not load lead screening.' }}
    </AppAlert>
    <AppAlert
      v-if="notice || testNotice"
      tone="success"
    >
      {{ notice || testNotice }}
    </AppAlert>
    <form
      class="form-measure space-y-4"
      @submit.prevent="save"
    >
      <AppPanel title="Who gets lead emails">
        <div class="space-y-4">
          <p class="text-sm text-muted">
            These addresses get each Real lead right away and the daily Suspicious digest. Spam is never emailed.
          </p>
          <ul
            v-if="recipients.length"
            class="space-y-2"
          >
            <li
              v-for="address in recipients"
              :key="address"
              class="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2 text-sm"
            >
              <span>{{ address }}</span>
              <AppButton
                type="button"
                variant="ghost"
                @click="removeRecipient(address)"
              >
                Remove
              </AppButton>
            </li>
          </ul>
          <div class="flex flex-wrap items-end gap-2">
            <AppField label="Add an email address">
              <input
                v-model="newRecipient"
                class="control"
                type="email"
                @keydown.enter.prevent="addRecipient"
              >
            </AppField>
            <AppButton
              type="button"
              variant="secondary"
              :disabled="recipients.length >= 10"
              @click="addRecipient"
            >
              Add
            </AppButton>
          </div>
          <p class="text-sm">
            {{ deliveryNote }}
          </p>
          <div
            v-if="savedRecipients.length"
            class="space-y-2"
          >
            <p class="text-sm font-medium">
              Test delivery
            </p>
            <p
              v-if="unsaved"
              class="text-xs text-muted"
            >
              You have unsaved changes. Tests go to the saved addresses below.
            </p>
            <ul class="space-y-2">
              <li
                v-for="address in savedRecipients"
                :key="address"
                class="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <label class="touch-row">
                  <input
                    v-model="selected"
                    type="checkbox"
                    :value="address"
                  >
                  {{ address }}
                </label>
                <AppButton
                  type="button"
                  variant="ghost"
                  :disabled="testing"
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
        </div>
      </AppPanel>
      <AppPanel title="Service area">
        <div class="space-y-4">
          <AppField
            label="ZIP prefixes"
            hint="Comma-separated, for example 84 for Utah. A lead with a ZIP outside these is Suspicious."
          >
            <input
              v-model="zipPrefixes"
              class="control"
            >
          </AppField>
          <AppField
            label="States"
            hint="Two-letter codes, for example UT. Used when an address has a state but no ZIP. Leave both empty to skip the area check."
          >
            <input
              v-model="states"
              class="control"
            >
          </AppField>
        </div>
      </AppPanel>
      <AppPanel title="Daily Suspicious digest">
        <p class="mb-4 text-sm text-muted">
          Leads that might be real but have warning signs (for example an address outside the service area, scam-like wording, or a link) are not emailed one by one. Instead, once a day at the time below, one email lists every new Suspicious lead with the reason it was flagged, so you can review them in one place. No email is sent on days without Suspicious leads. Anything that turns out to be real can be moved to Real on the lead's page.
        </p>
        <div class="grid gap-4 sm:grid-cols-2">
          <AppField label="Hour (0–23)">
            <input
              v-model.number="digestHour"
              class="control"
              type="number"
              min="0"
              max="23"
            >
          </AppField>
          <AppField label="Time zone">
            <input
              v-model="digestTimeZone"
              class="control"
            >
          </AppField>
        </div>
      </AppPanel>
      <div class="form-actions">
        <AppButton
          type="submit"
          :loading="saving"
        >
          Save
        </AppButton>
      </div>
    </form>
  </section>
</template>
