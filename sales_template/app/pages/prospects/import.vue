<script setup lang="ts">
import { PROSPECT_CATEGORIES } from '#shared/utils/prospect-categories'
import { parseProspectImport } from '#shared/utils/prospect-import'
import {
  PROSPECT_IMPORT_FILE_TOO_LARGE,
  prospectImportFileIsTooLarge,
  prospectImportListDisabled,
} from '~/utils/prospects-review'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales', 'prospect-desk'],
})

useHead({
  title: 'Add or import businesses',
})

type Run = {
  id: number
  stateCode: string
  status: string
  storedCount: number
  rejectedCount: number
  detail: string | null
  error: string | null
}

type ImportResult = {
  run: Run
  rows: number
  warnings: string[]
}

const defaultState = ref('UT')
const one = reactive({
  name: '',
  website: '',
  email: '',
  phone: '',
  city: '',
  state: '',
  category: '',
  notes: '',
})
const pasted = ref('')
const fileNote = ref('')
const fileTooLarge = ref(false)
const parsePreview = computed(() => pasted.value.trim() ? parseProspectImport(pasted.value) : null)
const importDisabled = computed(() => prospectImportListDisabled(pasted.value))
// New text in the box replaces the too-large message.
watch(pasted, (value) => {
  if (value.trim() && fileTooLarge.value) {
    fileTooLarge.value = false
    fileNote.value = ''
  }
})

// A .csv or .txt file fills the box, so the list can be checked before it is imported.
async function loadFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  fileNote.value = ''
  fileTooLarge.value = false
  if (!file) {
    return
  }
  if (prospectImportFileIsTooLarge(file.size)) {
    // Drop the list loaded earlier, so Import list cannot run on it while this message shows.
    pasted.value = ''
    fileTooLarge.value = true
    fileNote.value = PROSPECT_IMPORT_FILE_TOO_LARGE
    input.value = ''
    return
  }
  pasted.value = (await file.text()).replace(/^\uFEFF/, '')
  const lines = pasted.value.split(/\r?\n/).filter(line => line.trim()).length
  fileNote.value = `${file.name}: ${Math.max(0, lines - 1)} ${lines === 2 ? 'row' : 'rows'} loaded below. Check them, then Import list.`
  input.value = ''
}
const sending = ref<'one' | 'list' | null>(null)
const formError = ref('')
const warnings = ref<string[]>([])
const run = ref<Run | null>(null)
let pollTimer: ReturnType<typeof setInterval> | undefined

const SAMPLE = 'name,website,email,phone,city,state,category,notes\nGreen Acres Lawn Care,greenacres.example,,801-555-0100,Lehi,UT,landscaping,Saw their truck'

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = undefined
  }
}

async function pollRun(id: number) {
  const current = await $fetch<Run>(`/api/prospects/runs/${id}`)
  run.value = current
  if (current.status !== 'running') {
    stopPolling()
  }
}

async function send(kind: 'one' | 'list') {
  if (kind === 'list' && importDisabled.value) {
    return
  }
  formError.value = ''
  warnings.value = []
  sending.value = kind
  try {
    const body = kind === 'one'
      ? { rows: [Object.fromEntries(Object.entries(one).filter(([, value]) => value.trim()))], defaultState: defaultState.value }
      : { text: pasted.value, defaultState: defaultState.value }
    const result = await $fetch<ImportResult>('/api/prospects/import', { method: 'POST', body })
    warnings.value = result.warnings
    run.value = result.run
    if (kind === 'one') {
      Object.assign(one, { name: '', website: '', email: '', phone: '', city: '', state: '', category: '', notes: '' })
    } else {
      pasted.value = ''
    }
    stopPolling()
    pollTimer = setInterval(() => {
      void pollRun(result.run.id)
    }, 2000)
    await pollRun(result.run.id)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    formError.value = err.data?.message || 'Nothing was imported.'
  } finally {
    sending.value = null
  }
}

onBeforeUnmount(stopPolling)
</script>

<template>
  <section class="min-w-0 space-y-6">
    <AppPageHeader
      title="Add or import businesses"
      description="Import is discovery, not outreach. Businesses you add land in Awaiting your OK, or in All prospects with the reason they cannot be emailed yet. Nothing is sent until you approve it."
    >
      <template #actions>
        <NuxtLink
          class="btn btn-secondary"
          to="/prospects"
        >
          Prospect desk
        </NuxtLink>
        <NuxtLink
          class="btn btn-secondary"
          to="/prospects?view=awaiting_approval"
        >
          Awaiting your OK
        </NuxtLink>
      </template>
    </AppPageHeader>
    <AppAlert v-if="formError">
      {{ formError }}
    </AppAlert>
    <AppAlert
      v-for="warning in warnings"
      :key="warning"
      tone="warning"
    >
      {{ warning }}
    </AppAlert>
    <AppAlert
      v-if="run"
      :tone="run.status === 'failed' ? 'warning' : (run.status === 'done' ? 'success' : 'info')"
    >
      <template v-if="run.status === 'running'">
        <span
          class="mr-2 inline-block size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent align-[-2px]"
          aria-hidden="true"
        />
        Importing… {{ run.detail || 'looking up email addresses on websites can take a minute.' }}
      </template>
      <template v-else-if="run.status === 'done'">
        Done: {{ run.storedCount }} waiting for your OK, {{ run.rejectedCount }} kept without an email they can be sent to.
        <span v-if="run.detail">({{ run.detail }})</span>
        <NuxtLink
          class="ml-2 font-medium underline"
          to="/prospects?view=awaiting_approval"
        >
          Review waiting businesses
        </NuxtLink>
      </template>
      <template v-else>
        The import stopped. {{ run.error }}
      </template>
    </AppAlert>
    <AppPanel title="Default state">
      <div class="grid gap-3 sm:grid-cols-2">
        <AppField label="Used when a row has no state">
          <input
            v-model="defaultState"
            class="control"
            maxlength="2"
          >
        </AppField>
      </div>
    </AppPanel>
    <AppPanel title="Add one business">
      <form
        class="grid gap-3 sm:grid-cols-2"
        @submit.prevent="send('one')"
      >
        <AppField
          label="Business name"
          required
        >
          <input
            v-model="one.name"
            class="control"
            required
          >
        </AppField>
        <AppField label="Type">
          <select
            v-model="one.category"
            class="control"
          >
            <option value="">
              —
            </option>
            <option
              v-for="category in PROSPECT_CATEGORIES"
              :key="category.id"
              :value="category.id"
            >
              {{ category.label }}
            </option>
          </select>
        </AppField>
        <AppField label="Email">
          <input
            v-model="one.email"
            class="control"
            type="email"
          >
        </AppField>
        <AppField label="Website">
          <input
            v-model="one.website"
            class="control"
            placeholder="If there is no email, its homepage is checked for one"
          >
        </AppField>
        <AppField label="Phone">
          <input
            v-model="one.phone"
            class="control"
          >
        </AppField>
        <AppField
          label="City"
          required
        >
          <input
            v-model="one.city"
            class="control"
            required
          >
        </AppField>
        <AppField label="State">
          <input
            v-model="one.state"
            class="control"
            :placeholder="defaultState"
            maxlength="2"
          >
        </AppField>
        <AppField label="Notes">
          <input
            v-model="one.notes"
            class="control"
          >
        </AppField>
        <div class="sm:col-span-2 form-actions">
          <AppButton
            type="submit"
            :loading="sending === 'one'"
          >
            Add business
          </AppButton>
        </div>
      </form>
    </AppPanel>
    <AppPanel title="Paste a list">
      <form
        class="grid gap-3"
        @submit.prevent="send('list')"
      >
        <p class="text-sm text-muted">
          Copy rows from a spreadsheet (Google Sheets, Excel) or paste CSV. The first row names the columns:
          name, website, email, phone, city, state, category, notes. Only name is required, but a business needs
          a city, a state and an email (yours, or one found on its website) before it can be emailed. Up to 500 rows at a time.
        </p>
        <AppField label="Or choose a file (.csv or .txt)">
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            class="control"
            @change="loadFile"
          >
        </AppField>
        <p
          v-if="fileNote && !fileTooLarge"
          class="text-sm text-muted [overflow-wrap:anywhere]"
          role="status"
        >
          {{ fileNote }}
        </p>
        <AppAlert
          v-if="fileTooLarge"
          class="mt-0"
        >
          {{ fileNote }}
        </AppAlert>
        <AppField label="Businesses">
          <textarea
            v-model="pasted"
            class="control min-h-40 font-mono text-sm"
            rows="10"
            :placeholder="SAMPLE"
            required
          />
        </AppField>
        <div
          v-if="parsePreview"
          class="space-y-2"
        >
          <p
            v-if="parsePreview.rows.length"
            class="text-sm text-muted"
          >
            {{ parsePreview.rows.length }} {{ parsePreview.rows.length === 1 ? 'business' : 'businesses' }} ready to import. Check the names, then Import list.
          </p>
          <AppEmpty
            v-else
            title="Nothing to import yet"
            description="Paste a header row with a name column, then at least one business."
          />
          <AppAlert
            v-for="warning in parsePreview.errors"
            :key="warning"
            tone="warning"
          >
            {{ warning }}
          </AppAlert>
        </div>
        <div class="form-actions">
          <AppButton
            type="submit"
            :loading="sending === 'list'"
            :disabled="importDisabled"
          >
            Import list
          </AppButton>
        </div>
      </form>
    </AppPanel>
  </section>
</template>
