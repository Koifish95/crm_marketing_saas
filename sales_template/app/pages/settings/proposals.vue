<script setup lang="ts">
import {
  LOGO_TYPES,
  apiErrorMessage,
  draftAfterReload,
  hasUnsavedChanges,
  letterheadErrors,
  logoFileError,
  savedAtLabel,
  settingsSnapshot,
  type FieldErrors,
  type LetterheadDraft,
  focusIfLost,
} from '~/utils/sales-settings'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'admin'],
})

useHead({
  title: 'Proposal letterhead',
})

type Letterhead = LetterheadDraft & {
  logoFilename: string | null
}

const { data: letterhead, error, pending, refresh } = await useFetch<Letterhead>('/api/settings/proposals')

function toDraft(value: Letterhead): LetterheadDraft {
  return {
    businessName: value.businessName,
    address: value.address,
    phone: value.phone,
    email: value.email,
    website: value.website,
    footer: value.footer,
  }
}

const draft = ref<LetterheadDraft | null>(null)
const saved = computed(() => letterhead.value ? toDraft(letterhead.value) : null)
const saving = ref(false)
const uploading = ref(false)
const confirmingRemove = ref(false)
const notice = ref('')
const formError = ref('')
const logoError = ref('')
const savedLabel = ref('')
const errors = ref<FieldErrors>({})
const logoInput = ref<HTMLInputElement | null>(null)
const logoActions = ref<HTMLElement | null>(null)
const removeQuestion = ref<HTMLElement | null>(null)

// Each step of Remove logo replaces the focused button, so hand focus on: to the question
// when it opens, back to Remove logo on Keep logo, and to the upload field once removed.
watch(confirmingRemove, async (value) => {
  await nextTick()
  if (value) {
    removeQuestion.value?.focus()
    return
  }
  focusIfLost(logoActions.value?.querySelector<HTMLElement>('button') ?? logoInput.value, document)
})
// Bumped after each logo change so the preview does not show a cached image.
const logoVersion = ref(0)
const letterheadLogoUrl = computed(() => `/api/settings/proposals/logo${logoVersion.value ? `?v=${logoVersion.value}` : ''}`)

// A logo upload or removal reloads the letterhead; keep any unsaved field edits.
watch(letterhead, (value, previous) => {
  if (value) {
    draft.value = draftAfterReload(draft.value, previous ? toDraft(previous) : null, toDraft(value))
  }
}, { immediate: true })

const dirty = computed(() => Boolean(draft.value && saved.value && hasUnsavedChanges(draft.value, saved.value)))

watch(() => settingsSnapshot(draft.value), () => {
  if (dirty.value) {
    notice.value = ''
  }
  if (Object.keys(errors.value).length && draft.value) {
    errors.value = letterheadErrors(draft.value)
  }
})

useUnsavedSettingsGuard(dirty)

async function submit() {
  if (!draft.value) {
    return
  }
  formError.value = ''
  errors.value = letterheadErrors(draft.value)
  if (Object.keys(errors.value).length) {
    formError.value = 'Fix the highlighted fields, then save again.'
    await nextTick()
    document.querySelector<HTMLElement>('#letterhead-settings [aria-invalid="true"]')?.focus()
    return
  }
  formError.value = ''
  notice.value = ''
  saving.value = true
  try {
    await $fetch('/api/settings/proposals', {
      method: 'PATCH',
      body: { ...draft.value },
    })
    await refresh()
    if (letterhead.value) {
      draft.value = toDraft(letterhead.value)
    }
    savedLabel.value = savedAtLabel(new Date())
    notice.value = 'Saved. These seller details now print on Proposals from this app.'
  } catch (caught: unknown) {
    formError.value = apiErrorMessage(caught, 'Could not save letterhead.')
  } finally {
    saving.value = false
  }
}

async function uploadLogo(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) {
    return
  }
  logoError.value = logoFileError(file)
  if (logoError.value) {
    input.value = ''
    return
  }
  uploading.value = true
  try {
    const body = new FormData()
    body.append('file', file)
    await $fetch('/api/settings/proposals/logo', { method: 'POST', body })
    await refresh()
    logoVersion.value += 1
    notice.value = 'Logo saved. Leave it empty for a text-only Proposal.'
  } catch (caught: unknown) {
    logoError.value = apiErrorMessage(caught, 'Could not upload logo.')
  } finally {
    uploading.value = false
    input.value = ''
  }
}

async function removeLogo() {
  uploading.value = true
  logoError.value = ''
  try {
    await $fetch('/api/settings/proposals/logo', { method: 'DELETE' })
    await refresh()
    confirmingRemove.value = false
    notice.value = 'Logo removed. Text-only letterhead remains valid.'
  } catch (caught: unknown) {
    logoError.value = apiErrorMessage(caught, 'Could not remove logo.')
  } finally {
    uploading.value = false
  }
}

function invalid(key: string) {
  return errors.value[key] ? 'true' : undefined
}
</script>

<template>
  <section class="space-y-6">
    <AppPageHeader
      eyebrow="Settings · Send proposals"
      title="Proposal letterhead"
      description="The seller details this app prints on Sales Proposals. Use your own business, not a customer."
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
      v-if="pending && !letterhead"
      label="Loading letterhead"
      :rows="4"
    />
    <div
      v-else-if="error && !letterhead"
      class="space-y-3"
    >
      <AppAlert>Could not load letterhead.</AppAlert>
      <AppButton
        variant="secondary"
        @click="refresh()"
      >
        Try again
      </AppButton>
    </div>
    <template v-else-if="draft">
      <AppPanel
        title="Logo"
        description="Optional. Saved as soon as you pick a file."
      >
        <div class="space-y-3">
          <!-- Only a real logo gets the light preview surface; the empty box follows the theme. -->
          <div
            class="letterhead-logo"
            :class="{ 'sales-light-surface': letterhead?.logoFilename }"
          >
            <img
              v-if="letterhead?.logoFilename"
              :src="letterheadLogoUrl"
              alt="Letterhead logo"
              class="h-12 w-auto max-w-full"
            >
            <p
              v-else
              class="text-sm text-muted"
            >
              No logo. Text-only Proposals are valid.
            </p>
          </div>
          <AppField
            :label="letterhead?.logoFilename ? 'Replace logo (PNG or JPEG)' : 'Upload logo (PNG or JPEG)'"
            :error="logoError"
          >
            <input
              ref="logoInput"
              class="letterhead-file"
              type="file"
              :accept="LOGO_TYPES.join(',')"
              :disabled="uploading"
              @change="uploadLogo"
            >
          </AppField>
          <div
            v-if="letterhead?.logoFilename"
            ref="logoActions"
            class="flex flex-wrap items-center gap-2"
          >
            <AppButton
              v-if="!confirmingRemove"
              variant="subtle"
              :disabled="uploading"
              @click="confirmingRemove = true"
            >
              Remove logo
            </AppButton>
            <template v-else>
              <p
                ref="removeQuestion"
                tabindex="-1"
                class="letterhead-remove-question text-sm text-ink"
              >
                Remove the logo from new Proposals?
              </p>
              <AppButton
                variant="danger"
                :loading="uploading"
                data-testid="letterhead-remove-confirm"
                @click="removeLogo"
              >
                Yes, remove logo
              </AppButton>
              <AppButton
                variant="secondary"
                :disabled="uploading"
                @click="confirmingRemove = false"
              >
                Keep logo
              </AppButton>
            </template>
          </div>
        </div>
      </AppPanel>

      <form
        id="letterhead-settings"
        class="space-y-6"
        novalidate
        @submit.prevent="submit"
      >
        <AppPanel
          title="Who you are"
          description="Printed at the top of every Proposal."
        >
          <div class="sales-form">
            <AppField
              class="sales-form-wide"
              label="Business / legal name"
              required
              :error="errors.businessName"
            >
              <input
                v-model="draft.businessName"
                class="control"
                :class="{ 'control-error': errors.businessName }"
                :aria-invalid="invalid('businessName')"
                required
                maxlength="200"
              >
            </AppField>
            <AppField
              label="Phone"
              :error="errors.phone"
            >
              <input
                v-model="draft.phone"
                class="control"
                :class="{ 'control-error': errors.phone }"
                :aria-invalid="invalid('phone')"
                type="tel"
                autocomplete="tel"
              >
            </AppField>
            <AppField
              label="Email"
              :error="errors.email"
            >
              <input
                v-model="draft.email"
                class="control"
                :class="{ 'control-error': errors.email }"
                :aria-invalid="invalid('email')"
                type="email"
                autocomplete="email"
              >
            </AppField>
            <AppField
              label="Website"
              :error="errors.website"
            >
              <input
                v-model="draft.website"
                class="control"
                :class="{ 'control-error': errors.website }"
                :aria-invalid="invalid('website')"
              >
            </AppField>
            <AppField
              label="Address"
              :error="errors.address"
            >
              <textarea
                v-model="draft.address"
                class="control"
                :class="{ 'control-error': errors.address }"
                :aria-invalid="invalid('address')"
                rows="3"
              />
            </AppField>
          </div>
        </AppPanel>

        <AppPanel
          title="Terms on new drafts"
          description="Copied onto new Drafts. Staff may override per Proposal."
        >
          <AppField
            label="Default terms / legal footer"
            :error="errors.footer"
          >
            <textarea
              v-model="draft.footer"
              class="control"
              :class="{ 'control-error': errors.footer }"
              :aria-invalid="invalid('footer')"
              rows="6"
            />
          </AppField>
        </AppPanel>

        <SettingsSaveBar
          :dirty="dirty"
          :saving="saving"
          :saved-label="savedLabel"
          submit-label="Save letterhead"
        />
      </form>
    </template>
  </section>
</template>

<style scoped>
.letterhead-remove-question:focus-visible {
  outline: 2px solid var(--sales-accent);
  outline-offset: 2px;
}

.letterhead-logo {
  display: flex;
  min-height: 4.5rem;
  align-items: center;
  border-radius: 0.375rem;
  background: var(--color-paper);
  padding: 0.75rem 1rem;
  box-shadow: inset 0 0 0 1px var(--color-line);
}

.letterhead-file {
  display: block;
  width: 100%;
  max-width: 100%;
  font-size: 0.875rem;
  color: var(--color-ink);
}

.letterhead-file::file-selector-button {
  margin-right: 0.75rem;
  min-height: 2.75rem;
  border: 1px solid var(--color-line);
  border-radius: 0.375rem;
  background: var(--color-paper);
  padding: 0 1rem;
  color: var(--color-ink);
  cursor: pointer;
}
</style>
