<script setup lang="ts">
import { formatUsdGrouped } from '#shared/utils/money'
import { proposalStatusDisplay } from '#shared/utils/proposals'
import { denverYmd, utcNowMs } from '#shared/utils/time'
import {
  formAfterSave,
  formDiffers,
  proposalCanIssueNow,
  proposalDraftRevision,
  proposalStateTone,
  proposalWorkspaceView,
  shouldSyncForm,
} from '~/utils/opportunity-workspace'

/**
 * Proposal section of the opportunity record. Same endpoints and confirm step
 * as before the redesign; the draft form keeps unsaved text when lines change
 * and the bundle refreshes.
 */
type Contact = { id: number, firstName: string, lastName: string }
type ProposalRevision = {
  id: number
  revision: number
  status: string
  title: string
  intro: string | null
  terms: string | null
  notes: string | null
  validThrough: string | null
  sentAt: string | Date | null
  recipientContactId: number | null
  signedPdfPath: string | null
  signedPdfOriginalName: string | null
  amountCents: number
  mrrCents: number
}
type ProposalBundle = {
  proposal: { id: number, proposalNumber: string }
  current: ProposalRevision
  revisions: ProposalRevision[]
  pastValidThrough: boolean
  label: string
}

const props = defineProps<{
  opportunityId: number
  bundle: ProposalBundle | null | undefined
  contacts: Contact[] | null | undefined
  refresh: () => Promise<unknown>
  /** The proposal GET failed: never show that as "No proposal yet". */
  error?: boolean
  /** First load still running. */
  pending?: boolean
}>()

const emit = defineEmits<{
  notice: [message: string]
  error: [message: string]
}>()

const saving = ref(false)
const confirmIssue = ref(false)
const confirmEl = ref<HTMLElement | null>(null)
const signedFileInput = ref<HTMLInputElement | null>(null)
const selectedRevisionId = ref<number | null>(null)
const proposalTitle = ref('')
const proposalIntro = ref('')
const proposalTerms = ref('')
const proposalNotes = ref('')
const proposalValidThrough = ref('')
const proposalRecipientId = ref('')
const syncedRevisionId = ref<number | null>(null)
let forceSync = false
// What the running Save Draft sent. Text typed after it was sent is kept.
let sentDraft: ReturnType<typeof currentForm> | null = null

function callApi(url: string, opts: { method?: string, body?: unknown } = {}) {
  return ($fetch as (input: string, init?: { method?: string, body?: unknown }) => Promise<unknown>)(url, opts)
}

function formFrom(revision: ProposalRevision) {
  return {
    title: revision.title,
    intro: revision.intro || '',
    terms: revision.terms || '',
    notes: revision.notes || '',
    validThrough: revision.validThrough || '',
    recipient: revision.recipientContactId ? String(revision.recipientContactId) : '',
  }
}

function currentForm() {
  return {
    title: proposalTitle.value,
    intro: proposalIntro.value,
    terms: proposalTerms.value,
    notes: proposalNotes.value,
    validThrough: proposalValidThrough.value,
    recipient: proposalRecipientId.value,
  }
}

function applyRevisionToForm(revision: ProposalRevision, form = formFrom(revision)) {
  proposalTitle.value = form.title
  proposalIntro.value = form.intro
  proposalTerms.value = form.terms
  proposalNotes.value = form.notes
  proposalValidThrough.value = form.validThrough
  proposalRecipientId.value = form.recipient
  syncedRevisionId.value = revision.id
}

const view = computed(() => proposalWorkspaceView(props.bundle, selectedRevisionId.value, denverYmd(utcNowMs())))
const selected = computed(() => view.value.revision)

/** Draft fields differ from the saved draft they were loaded from. */
const draftDirty = computed(() => {
  const bundle = props.bundle
  if (!bundle || syncedRevisionId.value == null) {
    return false
  }
  const saved = bundle.revisions.find(row => row.id === syncedRevisionId.value)
  return Boolean(saved && saved.status === 'draft' && formDiffers(formFrom(saved), currentForm()))
})

/**
 * Switching revisions only changes what is shown. The draft form belongs to the
 * chain's Draft revision, so viewing an issued revision (or re-clicking the
 * current one) never discards unsaved draft text.
 */
function selectProposalRevision(revisionId: number) {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  const next = bundle.revisions.find(row => row.id === revisionId) ?? bundle.current
  if (next.id === selectedRevisionId.value) {
    return
  }
  selectedRevisionId.value = next.id
  confirmIssue.value = false
  if (next.status === 'draft' && syncedRevisionId.value !== next.id) {
    applyRevisionToForm(next)
  }
}

watch(() => props.bundle, (value, previous) => {
  if (!value) {
    if (value === null) {
      selectedRevisionId.value = null
      syncedRevisionId.value = null
    }
    return
  }
  const next = value.revisions.find(row => row.id === selectedRevisionId.value) ?? value.current
  selectedRevisionId.value = next.id
  const draft = proposalDraftRevision(value)
  if (!draft) {
    syncedRevisionId.value = null
    forceSync = false
    return
  }
  const previousSaved = previous?.revisions.find(row => row.id === syncedRevisionId.value)
  const dirty = Boolean(previousSaved && previousSaved.status === 'draft' && formDiffers(formFrom(previousSaved), currentForm()))
  if (shouldSyncForm({ previousId: syncedRevisionId.value, nextId: draft.id, dirty, force: forceSync })) {
    const keepTyped = forceSync && sentDraft && syncedRevisionId.value === draft.id
    applyRevisionToForm(draft, keepTyped ? formAfterSave({ sent: sentDraft, current: currentForm(), saved: formFrom(draft) }) : formFrom(draft))
  }
  forceSync = false
}, { immediate: true })

const canIssueNow = computed(() => proposalCanIssueNow({ canIssue: view.value.canIssue, draftDirty: draftDirty.value, saving: saving.value }))

// Typing after the confirm step opened closes it: only a saved draft may be issued.
watch(draftDirty, (dirty) => {
  if (dirty) {
    confirmIssue.value = false
  }
})

/**
 * Runs a proposal action and refreshes the bundle. Only actions that write the
 * draft's own fields (`syncDraft`) may overwrite the draft form; every other
 * action (send, accept, decline, signed upload to any revision) keeps unsaved
 * draft text.
 */
async function runProposal(action: () => Promise<unknown>, success: string, options: { selectCurrent?: boolean, syncDraft?: boolean, sent?: ReturnType<typeof currentForm> } = {}) {
  const { selectCurrent = false, syncDraft = false } = options
  saving.value = true
  sentDraft = options.sent ?? null
  try {
    await action()
    forceSync = syncDraft
    await props.refresh()
    if (selectCurrent && props.bundle) {
      selectedRevisionId.value = props.bundle.current.id
      if (props.bundle.current.status === 'draft') {
        applyRevisionToForm(props.bundle.current)
      }
    }
    emit('notice', success)
  } catch (caught: unknown) {
    const err = caught as { data?: { message?: string } }
    emit('error', err.data?.message || 'Proposal action failed.')
  } finally {
    forceSync = false
    sentDraft = null
    saving.value = false
  }
}

async function createDraftProposal() {
  await runProposal(
    () => callApi(`/api/opportunities/${props.opportunityId}/proposal`, { method: 'POST' }),
    'Draft Proposal created.',
    { selectCurrent: true, syncDraft: true },
  )
}

async function saveDraftProposal() {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}`, {
      method: 'PATCH',
      body: {
        title: proposalTitle.value,
        intro: proposalIntro.value || null,
        terms: proposalTerms.value || null,
        notes: proposalNotes.value || null,
        validThrough: proposalValidThrough.value || null,
        recipientContactId: proposalRecipientId.value ? Number(proposalRecipientId.value) : null,
      },
    }),
    'Draft saved.',
    { syncDraft: true, sent: currentForm() },
  )
}

async function openIssueConfirm() {
  if (!canIssueNow.value) {
    return
  }
  confirmIssue.value = true
  await nextTick()
  confirmEl.value?.focus()
}

async function issueCurrentProposal() {
  confirmIssue.value = false
  const bundle = props.bundle
  if (!bundle || !canIssueNow.value) {
    if (draftDirty.value) {
      emit('error', 'Save the draft before issuing it.')
    }
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/issue`, { method: 'POST' }),
    'Proposal issued. Its prices and text are now locked.',
    { selectCurrent: true, syncDraft: true },
  )
}

async function reviseProposal() {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/revise`, { method: 'POST' }),
    'New draft created. The earlier revision stays in use until you issue this one.',
    { selectCurrent: true, syncDraft: true },
  )
}

async function markProposalSent() {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/mark-sent`, { method: 'POST' }),
    'Marked Sent. No email went out, so send the PDF to the customer yourself.',
  )
}

async function acceptCurrentProposal() {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/accept`, { method: 'POST' }),
    'Proposal accepted. The opportunity stays in its current stage.',
  )
}

async function declineCurrentProposal() {
  const bundle = props.bundle
  if (!bundle) {
    return
  }
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/decline`, { method: 'POST' }),
    'Proposal declined.',
  )
}

async function uploadSignedPdf(event: Event) {
  const bundle = props.bundle
  const revision = selected.value
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!bundle || !revision || !file) {
    return
  }
  const body = new FormData()
  body.append('file', file)
  await runProposal(
    () => callApi(`/api/proposals/${bundle.proposal.id}/revisions/${revision.id}/signed`, {
      method: 'POST',
      body,
    }),
    'Signed PDF saved.',
  )
  input.value = ''
}

function pickSignedPdf() {
  signedFileInput.value?.click()
}

defineExpose({ draftDirty })
</script>

<template>
  <AppPanel
    title="Proposal"
    :description="bundle || error || pending ? undefined : 'Create a draft, check it, then issue it. Issuing makes the PDF and locks the prices and text.'"
  >
    <template
      v-if="bundle && selected"
      #actions
    >
      <AppBadge :tone="proposalStateTone(view.state)">
        {{ view.status }}
      </AppBadge>
    </template>
    <AppAlert
      v-if="error"
      tone="warning"
    >
      Could not load the proposal.
      <button
        type="button"
        class="ml-1 font-medium underline"
        @click="refresh()"
      >
        Try again
      </button>
    </AppAlert>
    <SalesLoading
      v-else-if="pending"
      label="Loading proposal"
      :rows="2"
    />
    <div
      v-else-if="!bundle"
      class="space-y-3"
    >
      <p class="text-sm text-muted">
        No proposal yet.
      </p>
      <AppButton
        :loading="saving"
        @click="createDraftProposal"
      >
        Create Draft Proposal
      </AppButton>
    </div>
    <div
      v-else-if="selected"
      class="opp-proposal"
    >
      <nav
        class="opp-proposal-revisions"
        aria-label="Proposal revisions"
      >
        <ul class="space-y-1">
          <li
            v-for="revision in bundle.revisions"
            :key="revision.id"
          >
            <button
              type="button"
              class="opp-proposal-rev"
              :class="{ 'is-selected': selected.id === revision.id }"
              :aria-current="selected.id === revision.id ? 'true' : undefined"
              @click="selectProposalRevision(revision.id)"
            >
              <span class="font-medium">r{{ revision.revision }}</span>
              <span class="text-muted">
                · {{ proposalStatusDisplay(revision.status, revision.sentAt) }}<span v-if="revision.id === bundle.current.id"> · Current</span>
              </span>
            </button>
          </li>
        </ul>
      </nav>
      <div class="min-w-0 space-y-4">
        <p class="text-sm">
          <span class="font-semibold text-ink">{{ view.label }}</span>
          · {{ view.status }}
          <span
            v-if="view.pastValidThrough"
            class="font-medium text-danger-700"
          >· Past valid-through</span>
        </p>
        <form
          v-if="view.editable"
          class="space-y-3"
          @submit.prevent="saveDraftProposal"
        >
          <AppField
            label="Title"
            required
          >
            <input
              v-model="proposalTitle"
              class="control"
              required
            >
          </AppField>
          <AppField label="Recipient">
            <select
              v-model="proposalRecipientId"
              class="control"
            >
              <option value="">
                None
              </option>
              <option
                v-for="contact in contacts"
                :key="contact.id"
                :value="String(contact.id)"
              >
                {{ contact.firstName }} {{ contact.lastName }}
              </option>
            </select>
          </AppField>
          <AppField label="Intro / scope">
            <textarea
              v-model="proposalIntro"
              class="control"
              rows="3"
            />
          </AppField>
          <AppField label="Terms / legal (override default)">
            <textarea
              v-model="proposalTerms"
              class="control"
              rows="4"
            />
          </AppField>
          <AppField label="Notes">
            <textarea
              v-model="proposalNotes"
              class="control"
              rows="2"
            />
          </AppField>
          <AppField
            label="Valid through"
            hint="Optional. After this date the proposal is marked as past, but its status stays the same."
          >
            <input
              v-model="proposalValidThrough"
              class="control"
              type="date"
            >
          </AppField>
          <div class="flex flex-wrap items-center gap-2">
            <AppButton
              type="submit"
              :loading="saving"
            >
              Save Draft
            </AppButton>
            <span
              v-if="draftDirty"
              class="text-sm text-muted"
            >Unsaved changes</span>
          </div>
        </form>
        <div
          v-else
          class="opp-proposal-snapshot"
        >
          <p class="text-sm text-muted">
            An issued proposal cannot be changed. Create a new revision to make changes.
          </p>
          <dl class="opp-money mt-3">
            <div>
              <dt>Snapshot one-time</dt>
              <dd>{{ formatUsdGrouped(selected.amountCents) }}</dd>
            </div>
            <div>
              <dt>Snapshot per month</dt>
              <dd>{{ formatUsdGrouped(selected.mrrCents) }}/mo</dd>
            </div>
          </dl>
        </div>
        <div class="flex flex-wrap gap-2">
          <NuxtLink
            class="btn btn-secondary"
            :to="`/proposals/${bundle.proposal.id}/r/${selected.id}`"
          >
            Preview
          </NuxtLink>
          <a
            v-if="view.pdfHref"
            class="btn btn-secondary"
            :href="`/api/proposals/${bundle.proposal.id}/revisions/${selected.id}/pdf`"
          >
            Download PDF
          </a>
          <AppButton
            v-if="view.canIssue"
            :loading="saving"
            :disabled="!canIssueNow"
            @click="openIssueConfirm"
          >
            Issue
          </AppButton>
          <AppButton
            v-if="view.canRecordIssued"
            variant="secondary"
            :loading="saving"
            @click="markProposalSent"
          >
            Mark Sent
          </AppButton>
          <AppButton
            v-if="view.canRecordIssued"
            variant="secondary"
            :loading="saving"
            @click="acceptCurrentProposal"
          >
            Record Accepted
          </AppButton>
          <AppButton
            v-if="view.canRecordIssued"
            variant="subtle"
            :loading="saving"
            @click="declineCurrentProposal"
          >
            Record Declined
          </AppButton>
          <AppButton
            v-if="view.canRevise"
            variant="secondary"
            :loading="saving"
            @click="reviseProposal"
          >
            New revision
          </AppButton>
        </div>
        <p
          v-if="view.canIssue && draftDirty"
          class="text-sm text-muted"
        >
          Save the draft before issuing it.
        </p>
        <div
          v-if="confirmIssue && view.canIssue && !draftDirty"
          ref="confirmEl"
          class="opp-confirm"
          role="group"
          aria-label="Confirm issue"
          tabindex="-1"
        >
          <p class="text-sm">
            Issue this proposal? You cannot change it afterwards. To change it later, create a new revision.
          </p>
          <div class="flex flex-wrap gap-2">
            <AppButton
              :loading="saving"
              :disabled="!canIssueNow"
              @click="issueCurrentProposal"
            >
              Confirm Issue
            </AppButton>
            <AppButton
              type="button"
              variant="secondary"
              @click="confirmIssue = false"
            >
              Back
            </AppButton>
          </div>
        </div>
        <div
          v-if="view.canUploadSigned"
          class="space-y-2 border-t border-line pt-4"
        >
          <h3 class="opp-label">
            Signed document
          </h3>
          <input
            ref="signedFileInput"
            class="sr-only"
            type="file"
            accept="application/pdf"
            tabindex="-1"
            aria-hidden="true"
            @change="uploadSignedPdf"
          >
          <p
            v-if="view.hasSigned"
            class="text-sm [overflow-wrap:anywhere]"
          >
            Signed PDF on file{{ view.signedName ? `: ${view.signedName}` : '.' }}
          </p>
          <p
            v-else
            class="text-sm text-muted"
          >
            No signed PDF on file for this revision.
          </p>
          <div class="flex flex-wrap gap-2">
            <AppButton
              variant="secondary"
              :loading="saving"
              @click="pickSignedPdf"
            >
              Upload Signed PDF
            </AppButton>
            <a
              v-if="view.hasSigned"
              class="btn btn-secondary"
              :href="`/api/proposals/${bundle.proposal.id}/revisions/${selected.id}/signed?view=1`"
              target="_blank"
              rel="noopener"
            >
              View Signed PDF
            </a>
            <a
              v-if="view.hasSigned"
              class="btn btn-secondary"
              :href="`/api/proposals/${bundle.proposal.id}/revisions/${selected.id}/signed`"
            >
              Download Signed PDF
            </a>
          </div>
        </div>
      </div>
    </div>
  </AppPanel>
</template>
