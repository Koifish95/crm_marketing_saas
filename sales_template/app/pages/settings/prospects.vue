<script setup lang="ts">
import type { PublicProspectDeskConfig, SendingHold } from '#shared/utils/prospect-desk'
import { PROSPECT_CATEGORIES } from '#shared/utils/prospect-categories'
import {
  apiErrorMessage,
  hasUnsavedChanges,
  prospectConsequences,
  prospectSettingsErrors,
  prospectSettingsPayload,
  savedAtLabel,
  settingsSnapshot,
  statesToText,
  type FieldErrors,
  type ProspectDraft,
  nextSubmitStep,
} from '~/utils/sales-settings'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Prospect desk',
})

const { data: config, error, pending, refresh } = await useFetch<PublicProspectDeskConfig>('/api/settings/prospects')
const { data: hold, refresh: refreshHold } = await useFetch<SendingHold>('/api/prospects/sending')

function toDraft(value: PublicProspectDeskConfig): ProspectDraft {
  return {
    // Practice states as typed: two-letter codes separated by commas or spaces.
    statesText: statesToText(value.practiceStates),
    form: {
      ...value,
      practiceStates: [...value.practiceStates],
      targetCategories: [...value.targetCategories],
      templates: value.templates.map(template => ({ ...template })) as PublicProspectDeskConfig['templates'],
    },
  }
}

const draft = ref<ProspectDraft | null>(null)
const saved = computed(() => config.value ? toDraft(config.value) : null)
// The saved password never comes back from the server. Blank keeps it.
const password = ref('')
const saving = ref(false)
const notice = ref('')
const formError = ref('')
const savedLabel = ref('')
const errors = ref<FieldErrors>({})
const confirming = ref(false)

watch(config, (value) => {
  if (value) {
    draft.value = toDraft(value)
  }
}, { immediate: true })

const dirty = computed(() => Boolean(password.value || (draft.value && saved.value && hasUnsavedChanges(draft.value, saved.value))))
const consequences = computed(() => draft.value && config.value ? prospectConsequences(config.value, draft.value, password.value) : [])

watch(() => settingsSnapshot([draft.value, password.value]), () => {
  confirming.value = false
  if (dirty.value) {
    notice.value = ''
  }
  if (Object.keys(errors.value).length && draft.value) {
    errors.value = prospectSettingsErrors(draft.value)
  }
})

useUnsavedSettingsGuard(dirty)

async function submit() {
  if (!draft.value) {
    return
  }
  formError.value = ''
  errors.value = prospectSettingsErrors(draft.value)
  const step = nextSubmitStep({ errors: errors.value, consequences: consequences.value, confirming: confirming.value })
  if (step === 'fix') {
    formError.value = 'Fix the highlighted fields, then save again.'
    await nextTick()
    document.querySelector<HTMLElement>('#prospect-settings [aria-invalid="true"]')?.focus()
    return
  }
  if (step === 'confirm') {
    confirming.value = true
    return
  }
  await save()
}

async function save() {
  if (!draft.value) {
    return
  }
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch('/api/settings/prospects', {
      method: 'PATCH',
      body: prospectSettingsPayload(draft.value, password.value),
    })
    password.value = ''
    await Promise.all([refresh(), refreshHold()])
    confirming.value = false
    savedLabel.value = savedAtLabel(new Date())
    notice.value = 'Prospect desk saved.'
    if (hold.value?.held) {
      // The save bar is at the bottom; bring the separate Start sending step into view.
      await nextTick()
      document.querySelector<HTMLElement>('[data-testid="prospect-start-sending"]')?.focus()
    }
  } catch (caught: unknown) {
    formError.value = apiErrorMessage(caught, 'Could not save the prospect desk.')
  } finally {
    saving.value = false
  }
}

async function sendingStarted() {
  notice.value = 'Sending started. Approved businesses are emailed inside the send window, up to the daily cap.'
  await refreshHold()
}

function invalid(key: string) {
  return errors.value[key] ? 'true' : undefined
}

function errorClass(key: string) {
  return { 'control-error': Boolean(errors.value[key]) }
}
</script>

<template>
  <section class="space-y-6">
    <AppPageHeader
      eyebrow="Settings · Find and contact businesses"
      title="Prospect desk"
      description="Who to look for, one mailbox, three messages, and a hard daily cap. Nothing is sent to a business until you approve it."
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
    <ProspectStartSending
      v-if="hold?.held"
      :hold="hold"
      @started="sendingStarted"
    />
    <SalesLoading
      v-if="pending && !config"
      label="Loading prospect settings"
      :rows="5"
    />
    <div
      v-else-if="error && !config"
      class="space-y-3"
    >
      <AppAlert>Could not load prospect settings.</AppAlert>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
    </div>
    <form
      v-else-if="draft"
      id="prospect-settings"
      class="space-y-6"
      novalidate
      @submit.prevent="submit"
    >
      <AppPanel
        title="Turn the desk on or off"
        description="When off, the Prospects page and its menu item are hidden."
      >
        <label class="touch-row">
          <input
            v-model="draft.form.enabled"
            type="checkbox"
          >
          <span class="font-medium text-ink">Prospects is on for this app</span>
        </label>
        <p
          v-if="draft.form.senderPaused"
          class="mt-2 text-sm text-warning-800 [overflow-wrap:anywhere]"
        >
          Sending is paused{{ draft.form.senderPausedReason ? `: ${draft.form.senderPausedReason}` : '' }}. Resume it on the Prospects page.
        </p>
      </AppPanel>

      <AppPanel
        title="Emails to you"
        description="Sent to the account admin, never to a business."
      >
        <label class="touch-row">
          <input
            v-model="draft.form.ownerAlerts"
            type="checkbox"
            data-testid="prospect-owner-alerts"
          >
          <span class="font-medium text-ink">Email me when the desk needs me</span>
        </label>
        <p class="mt-2 text-sm text-muted">
          One email each weekday at 8:00 AM Denver time if businesses are awaiting your OK, and one right away when a business replies or sending pauses.
        </p>
        <p
          v-if="draft.form.ownerAlerts && config?.ownerAlertsNeedAddress"
          class="mt-2 text-sm text-warning-800"
          data-testid="prospect-owner-alerts-held"
        >
          These emails are on hold: this app’s web address is not set, so they could not link back here. Set NUXT_PUBLIC_ORIGIN on the server to a full address such as https://crm.example.com, then restart the app.
        </p>
      </AppPanel>

      <AppPanel
        title="Who to look for"
        description="Used by Find businesses (OpenStreetMap). Businesses you import or add yourself can be any type."
      >
        <div class="space-y-4">
          <fieldset>
            <legend class="text-sm font-medium text-navy-800">
              Business types to look for
            </legend>
            <div class="mt-2 grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
              <label
                v-for="category in PROSPECT_CATEGORIES"
                :key="category.id"
                class="touch-row"
              >
                <input
                  v-model="draft.form.targetCategories"
                  type="checkbox"
                  :value="category.id"
                  :aria-invalid="invalid('targetCategories')"
                >
                {{ category.label }}
              </label>
            </div>
            <p
              v-if="errors.targetCategories"
              class="mt-1 text-xs text-danger-700"
            >
              {{ errors.targetCategories }}
            </p>
          </fieldset>
          <div class="sales-form">
            <AppField
              label="States to search"
              hint="Two-letter codes separated by commas, or All."
              :error="errors.practiceStates"
            >
              <input
                v-model="draft.statesText"
                class="control"
                :class="errorClass('practiceStates')"
                :aria-invalid="invalid('practiceStates')"
                placeholder="UT, ID or All"
              >
            </AppField>
            <AppField label="What you are selling (names promoted opportunities)">
              <input
                v-model="draft.form.opportunityLabel"
                class="control"
                placeholder="Website + Sales CRM"
                maxlength="120"
              >
            </AppField>
          </div>
        </div>
      </AppPanel>

      <AppPanel
        title="Mailbox"
        description="One mailbox sends outreach and reads replies and bounces."
      >
        <div class="sales-form">
          <AppField
            label="SMTP host"
            :error="errors.smtpHost"
          >
            <input
              v-model="draft.form.smtpHost"
              class="control"
              autocomplete="off"
            >
          </AppField>
          <AppField
            label="SMTP port"
            :error="errors.smtpPort"
          >
            <input
              v-model.number="draft.form.smtpPort"
              class="control"
              :class="errorClass('smtpPort')"
              :aria-invalid="invalid('smtpPort')"
              type="number"
              min="1"
              max="65535"
            >
          </AppField>
          <label class="touch-row sales-form-wide">
            <input
              v-model="draft.form.smtpSecure"
              type="checkbox"
            >
            SMTP uses implicit TLS
          </label>
          <AppField label="IMAP host">
            <input
              v-model="draft.form.imapHost"
              class="control"
              autocomplete="off"
            >
          </AppField>
          <AppField
            label="IMAP port"
            :error="errors.imapPort"
          >
            <input
              v-model.number="draft.form.imapPort"
              class="control"
              :class="errorClass('imapPort')"
              :aria-invalid="invalid('imapPort')"
              type="number"
              min="1"
              max="65535"
            >
          </AppField>
          <AppField label="Mailbox username">
            <input
              v-model="draft.form.mailboxUsername"
              class="control"
              autocomplete="off"
            >
          </AppField>
          <AppField
            :label="draft.form.passwordSet ? 'New mailbox password' : 'Mailbox password'"
            :hint="draft.form.passwordSet ? 'A password is saved. Leave this blank to keep it.' : 'No password is saved yet.'"
          >
            <input
              v-model="password"
              class="control"
              type="password"
              autocomplete="new-password"
              data-testid="prospect-mailbox-password"
            >
          </AppField>
        </div>
      </AppPanel>

      <AppPanel
        title="Messages"
        description="Three touches per approved business. An open never sends the next touch."
      >
        <div class="space-y-6">
          <div class="sales-form">
            <AppField label="From name">
              <input
                v-model="draft.form.fromName"
                class="control"
                maxlength="120"
              >
            </AppField>
            <AppField
              label="Public base URL for open tracking"
              :error="errors.publicBaseUrl"
            >
              <input
                v-model="draft.form.publicBaseUrl"
                class="control"
                :class="errorClass('publicBaseUrl')"
                :aria-invalid="invalid('publicBaseUrl')"
                placeholder="Leave empty on this laptop"
                inputmode="url"
              >
            </AppField>
            <AppField label="Postal address">
              <textarea
                v-model="draft.form.postalAddress"
                class="control"
                rows="2"
              />
            </AppField>
            <AppField label="Unsubscribe line">
              <textarea
                v-model="draft.form.unsubscribeLine"
                class="control"
                rows="2"
              />
            </AppField>
          </div>
          <p class="text-sm text-muted">
            Placeholders: &#123;&#123;business&#125;&#125;, &#123;&#123;city&#125;&#125;, &#123;&#123;address&#125;&#125;, &#123;&#123;unsubscribe&#125;&#125;. An open never sends the next touch.
          </p>
          <fieldset
            v-for="(template, index) in draft.form.templates"
            :key="index"
            class="prospect-touch"
          >
            <legend class="sales-heading text-sm">
              Touch {{ index + 1 }}
            </legend>
            <div class="grid gap-3">
              <AppField
                :label="`Touch ${index + 1} subject`"
                :error="errors[`template${index}`]"
              >
                <input
                  v-model="template.subject"
                  class="control"
                  :class="errorClass(`template${index}`)"
                  :aria-invalid="invalid(`template${index}`)"
                >
              </AppField>
              <AppField :label="`Touch ${index + 1} body`">
                <textarea
                  v-model="template.body"
                  class="control"
                  :class="errorClass(`template${index}`)"
                  rows="6"
                />
              </AppField>
            </div>
          </fieldset>
        </div>
      </AppPanel>

      <AppPanel
        title="Pace and limits"
        description="Sending happens only inside the window, never above the daily cap."
      >
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <AppField
            label="Daily cap"
            hint="1 to 50 emails a day."
            :error="errors.dailyCap"
          >
            <input
              v-model.number="draft.form.dailyCap"
              class="control"
              :class="errorClass('dailyCap')"
              :aria-invalid="invalid('dailyCap')"
              type="number"
              min="1"
              max="50"
            >
          </AppField>
          <AppField
            label="Window starts (Denver hour)"
            :error="errors.sendStartHour"
          >
            <input
              v-model.number="draft.form.sendStartHour"
              class="control"
              :class="errorClass('sendStartHour')"
              :aria-invalid="invalid('sendStartHour')"
              type="number"
              min="0"
              max="23"
            >
          </AppField>
          <AppField
            label="Window ends"
            :error="errors.sendEndHour"
          >
            <input
              v-model.number="draft.form.sendEndHour"
              class="control"
              :class="errorClass('sendEndHour')"
              :aria-invalid="invalid('sendEndHour')"
              type="number"
              min="1"
              max="24"
            >
          </AppField>
          <AppField
            label="Minutes between sends"
            :error="errors.minutesBetweenSends"
          >
            <input
              v-model.number="draft.form.minutesBetweenSends"
              class="control"
              :class="errorClass('minutesBetweenSends')"
              :aria-invalid="invalid('minutesBetweenSends')"
              type="number"
              min="1"
              max="240"
            >
          </AppField>
          <AppField
            label="Second touch after days"
            :error="errors.secondTouchDays"
          >
            <input
              v-model.number="draft.form.secondTouchDays"
              class="control"
              :class="errorClass('secondTouchDays')"
              :aria-invalid="invalid('secondTouchDays')"
              type="number"
              min="1"
              max="30"
            >
          </AppField>
          <AppField
            label="Last touch after days"
            :error="errors.thirdTouchDays"
          >
            <input
              v-model.number="draft.form.thirdTouchDays"
              class="control"
              :class="errorClass('thirdTouchDays')"
              :aria-invalid="invalid('thirdTouchDays')"
              type="number"
              min="2"
              max="60"
            >
          </AppField>
          <AppField
            label="Pause after this many bounces today"
            :error="errors.bouncePauseLine"
          >
            <input
              v-model.number="draft.form.bouncePauseLine"
              class="control"
              :class="errorClass('bouncePauseLine')"
              :aria-invalid="invalid('bouncePauseLine')"
              type="number"
              min="1"
              max="20"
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
        submit-label="Save prospect desk"
        @confirm="save"
        @cancel="confirming = false"
      />
    </form>
  </section>
</template>

<style scoped>
.prospect-touch {
  min-width: 0;
  border-top: 1px solid var(--color-line);
  padding-top: 1rem;
}

.prospect-touch > legend {
  padding-right: 0.5rem;
}
</style>
