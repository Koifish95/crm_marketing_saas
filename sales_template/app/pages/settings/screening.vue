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
}

const { data: settings, error, refresh } = await useFetch<ScreeningSettings>('/api/settings/lead-screening')
const zipPrefixes = ref('')
const states = ref('')
const digestHour = ref(7)
const digestTimeZone = ref('America/Denver')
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
}, { immediate: true })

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
      v-if="notice"
      tone="success"
    >
      {{ notice }}
    </AppAlert>
    <form
      class="form-measure space-y-4"
      @submit.prevent="save"
    >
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
