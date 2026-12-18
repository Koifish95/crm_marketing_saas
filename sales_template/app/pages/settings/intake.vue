<script setup lang="ts">
import {
  LOCKED_INTAKE_FIELDS,
  apiErrorMessage,
  hasUnsavedChanges,
  intakeConsequences,
  intakeErrors,
  savedAtLabel,
  settingsSnapshot,
  sortedIntakeFields,
  type FieldErrors,
  type IntakeDraft,
  nextSubmitStep,
} from '~/utils/sales-settings'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Public intake',
})

type Config = IntakeDraft

const { data: config, error, pending, refresh } = await useFetch<Config>('/api/settings/intake')

function toDraft(value: Config): IntakeDraft {
  return {
    enabled: value.enabled,
    introText: value.introText,
    helpText: value.helpText,
    submitLabel: value.submitLabel,
    thankYouText: value.thankYouText,
    unavailableText: value.unavailableText,
    fields: sortedIntakeFields(value.fields.map(field => ({ ...field, helpText: field.helpText ?? '' }))),
  }
}

const draft = ref<IntakeDraft | null>(null)
const saved = computed(() => config.value ? toDraft(config.value) : null)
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

const dirty = computed(() => Boolean(draft.value && saved.value && hasUnsavedChanges(draft.value, saved.value)))
const consequences = computed(() => draft.value && saved.value ? intakeConsequences(saved.value.enabled, draft.value) : [])

watch(() => settingsSnapshot(draft.value), () => {
  confirming.value = false
  if (dirty.value) {
    notice.value = ''
  }
  if (Object.keys(errors.value).length && draft.value) {
    errors.value = intakeErrors(draft.value)
  }
})

useUnsavedSettingsGuard(dirty)

async function submit() {
  if (!draft.value) {
    return
  }
  formError.value = ''
  errors.value = intakeErrors(draft.value)
  const step = nextSubmitStep({ errors: errors.value, consequences: consequences.value, confirming: confirming.value })
  if (step === 'fix') {
    formError.value = 'Fix the highlighted fields, then save again.'
    await nextTick()
    document.querySelector<HTMLElement>('#intake-settings [aria-invalid="true"]')?.focus()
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
    await $fetch('/api/settings/intake', {
      method: 'PATCH',
      body: { ...draft.value },
    })
    await refresh()
    confirming.value = false
    savedLabel.value = savedAtLabel(new Date())
    notice.value = 'Saved. First name, last name, and email stay required.'
  } catch (caught: unknown) {
    formError.value = apiErrorMessage(caught, 'Could not save intake settings.')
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
      title="Public intake"
      description="Configuration-driven inquiry form. Closed field catalog. Not a customer-facing form builder."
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
      v-if="pending && !config"
      label="Loading intake settings"
      :rows="4"
    />
    <div
      v-else-if="error && !config"
      class="space-y-3"
    >
      <AppAlert>Could not load intake settings.</AppAlert>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
    </div>
    <form
      v-else-if="draft"
      id="intake-settings"
      class="space-y-6"
      novalidate
      @submit.prevent="submit"
    >
      <AppPanel
        title="Accept inquiries"
        description="Decide whether anyone can send you a lead from the public page."
      >
        <label class="touch-row">
          <input
            v-model="draft.enabled"
            type="checkbox"
          >
          <span>
            <span class="font-medium text-ink">Accept public submissions on the /inquire page</span>
            <span class="mt-1 block text-muted">
              This switch controls only the public /inquire page. Your own website's lead form uses its own secret key and keeps working when this is off.
            </span>
          </span>
        </label>
      </AppPanel>

      <AppPanel
        title="What people read"
        description="Words around the form, the button, and the messages after sending or when intake is off."
      >
        <div class="sales-form">
          <AppField
            class="sales-form-wide"
            label="Intro text"
            :error="errors.introText"
          >
            <textarea
              v-model="draft.introText"
              class="control"
              :class="{ 'control-error': errors.introText }"
              :aria-invalid="invalid('introText')"
              rows="2"
            />
          </AppField>
          <AppField
            class="sales-form-wide"
            label="Help text"
            :error="errors.helpText"
          >
            <textarea
              v-model="draft.helpText"
              class="control"
              :class="{ 'control-error': errors.helpText }"
              :aria-invalid="invalid('helpText')"
              rows="2"
            />
          </AppField>
          <AppField
            label="Submit button"
            required
            :error="errors.submitLabel"
          >
            <input
              v-model="draft.submitLabel"
              class="control"
              :class="{ 'control-error': errors.submitLabel }"
              :aria-invalid="invalid('submitLabel')"
              maxlength="80"
            >
          </AppField>
          <div class="hidden sm:block" />
          <AppField
            label="Thank-you copy"
            :error="errors.thankYouText"
          >
            <textarea
              v-model="draft.thankYouText"
              class="control"
              :class="{ 'control-error': errors.thankYouText }"
              :aria-invalid="invalid('thankYouText')"
              rows="3"
            />
          </AppField>
          <AppField
            label="Unavailable copy"
            hint="Shown when public submissions are off."
            :error="errors.unavailableText"
          >
            <textarea
              v-model="draft.unavailableText"
              class="control"
              :class="{ 'control-error': errors.unavailableText }"
              :aria-invalid="invalid('unavailableText')"
              rows="3"
            />
          </AppField>
        </div>
      </AppPanel>

      <AppPanel
        title="Form fields"
        description="Rename, reorder, hide, or require fields from the closed catalog. Lower order numbers come first."
        :padded="false"
      >
        <ul class="divide-y divide-line">
          <li
            v-for="field in draft.fields"
            :key="field.id"
            class="intake-field"
          >
            <div class="intake-field-head">
              <p class="font-medium text-ink [overflow-wrap:anywhere]">
                {{ field.label || field.id }}
              </p>
              <code class="text-xs text-muted">{{ field.id }}</code>
              <AppBadge
                v-if="LOCKED_INTAKE_FIELDS.includes(field.id)"
                tone="neutral"
              >
                Always required
              </AppBadge>
            </div>
            <div class="intake-field-grid">
              <AppField
                label="Label"
                :error="errors[`field.${field.id}.label`]"
              >
                <input
                  v-model="field.label"
                  class="control"
                  :class="{ 'control-error': errors[`field.${field.id}.label`] }"
                  :aria-invalid="invalid(`field.${field.id}.label`)"
                  maxlength="120"
                >
              </AppField>
              <AppField
                label="Help"
                :error="errors[`field.${field.id}.helpText`]"
              >
                <input
                  v-model="field.helpText"
                  class="control"
                  :class="{ 'control-error': errors[`field.${field.id}.helpText`] }"
                  :aria-invalid="invalid(`field.${field.id}.helpText`)"
                >
              </AppField>
              <AppField
                label="Order"
                :error="errors[`field.${field.id}.order`]"
              >
                <input
                  v-model.number="field.order"
                  class="control"
                  :class="{ 'control-error': errors[`field.${field.id}.order`] }"
                  :aria-invalid="invalid(`field.${field.id}.order`)"
                  type="number"
                  step="1"
                >
              </AppField>
            </div>
            <div class="flex flex-wrap gap-x-6">
              <label class="touch-row">
                <input
                  v-model="field.visible"
                  type="checkbox"
                >
                Visible
              </label>
              <label class="touch-row">
                <input
                  v-model="field.required"
                  type="checkbox"
                  :disabled="LOCKED_INTAKE_FIELDS.includes(field.id)"
                >
                Required
              </label>
            </div>
          </li>
        </ul>
      </AppPanel>

      <SettingsSaveBar
        :dirty="dirty"
        :saving="saving"
        :saved-label="savedLabel"
        :consequences="consequences"
        :confirming="confirming"
        submit-label="Save configuration"
        @confirm="save"
        @cancel="confirming = false"
      />
    </form>
  </section>
</template>

<style scoped>
.intake-field {
  display: grid;
  gap: 0.75rem;
  padding: 1rem;
}

.intake-field-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.intake-field-grid {
  display: grid;
  gap: 0.75rem;
}

@media (min-width: 640px) {
  .intake-field {
    padding: 1rem 1.5rem;
  }

  .intake-field-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 7rem;
  }
}
</style>
