<script setup lang="ts">
import { formatUsdFromCents } from '#shared/utils/money'
import {
  formatValidThrough,
  printProposalDocument,
  proposalStatusText,
  proposalStatusTone,
  revisionDownloads,
  revisionReviewState,
  revisionsNewestFirst,
  revisionTimeline,
  type ProposalRevisionSummary,
} from '~/utils/proposal-desk'

definePageMeta({
  layout: 'internal',
  middleware: ['auth', 'sales'],
})

const route = useRoute()
const proposalId = computed(() => Number(route.params.id))
const revisionId = computed(() => Number(route.params.revisionId))

type Document = {
  opportunityId: number
  proposalNumber: string
  revision: number
  status: string
  title: string
  intro: string | null
  terms: string | null
  notes: string | null
  validThrough: string | null
  issuedAtLabel: string | null
  companyName: string | null
  recipientName: string | null
  recipientTitle: string | null
  recipientEmail: string | null
  recipientPhone: string | null
  letterheadName: string | null
  letterheadAddress: string | null
  letterheadPhone: string | null
  letterheadEmail: string | null
  letterheadWebsite: string | null
  letterheadFooter: string | null
  hasLogo?: boolean
  lines: Array<{
    description: string
    quantity: number
    pricingType: string
    unitPriceCents: number
    offerName: string | null
    oneTimeCents: number
    mrrCents: number
  }>
  amountCents: number
  mrrCents: number
  priceWording: string
  pastValidThrough: boolean
}

type Bundle = {
  current: { id: number }
  revisions: Array<ProposalRevisionSummary & { sentAt?: string | null }>
}

const [
  { data: document, error, pending, refresh },
  { data: bundle, error: bundleError },
] = await Promise.all([
  useFetch<Document>(() => `/api/proposals/${proposalId.value}/revisions/${revisionId.value}/preview`),
  useFetch<Bundle>(() => `/api/proposals/${proposalId.value}`),
])

useHead({
  title: computed(() => document.value ? `${document.value.proposalNumber} r${document.value.revision}` : 'Proposal preview'),
})

const logoUrl = computed(() => {
  if (!document.value?.hasLogo) {
    return null
  }
  return `/api/proposals/${proposalId.value}/revisions/${revisionId.value}/logo`
})

const notFound = computed(() => error.value?.statusCode === 404)
const revision = computed(() => bundle.value?.revisions.find(row => row.id === revisionId.value) ?? null)
const isCurrent = computed(() => !bundle.value || bundle.value.current.id === revisionId.value)
const status = computed(() => revision.value?.status ?? document.value?.status ?? 'draft')
const review = computed(() => revisionReviewState(status.value, isCurrent.value))
const downloads = computed(() => revisionDownloads(proposalId.value, {
  id: revisionId.value,
  status: status.value,
  signedPdfPath: revision.value?.signedPdfPath ?? null,
}))
const timeline = computed(() => revision.value ? revisionTimeline(revision.value) : [])
const otherRevisions = computed(() => revisionsNewestFirst(bundle.value?.revisions ?? []))
const opportunityPath = computed(() => document.value ? `/opportunities/${document.value.opportunityId}` : '/proposals')

function printDocument() {
  printProposalDocument()
}
</script>

<template>
  <section class="proposal-review">
    <nav
      class="proposal-review-crumbs proposal-review-chrome"
      aria-label="Breadcrumb"
    >
      <NuxtLink to="/proposals">
        Proposals
      </NuxtLink>
      <span aria-hidden="true">/</span>
      <NuxtLink :to="opportunityPath">
        Back to Opportunity
      </NuxtLink>
    </nav>

    <AppAlert v-if="error">
      {{ notFound ? 'This Proposal revision was not found.' : 'Could not load this Proposal preview.' }}
      <button
        v-if="!notFound"
        type="button"
        class="underline"
        @click="refresh()"
      >
        Retry
      </button>
    </AppAlert>
    <SalesLoading
      v-else-if="pending && !document"
      label="Loading preview"
      :rows="4"
    />
    <template v-else-if="document">
      <header class="proposal-review-head proposal-review-chrome">
        <div class="min-w-0">
          <p class="proposal-review-eyebrow">
            {{ document.companyName || 'Proposal' }}
          </p>
          <h1 class="proposal-review-title">
            {{ document.proposalNumber }}
            <span class="proposal-review-rev">Revision {{ document.revision }}</span>
          </h1>
          <p class="proposal-review-subtitle">
            {{ document.title }}
          </p>
        </div>
        <div
          class="proposal-review-actions"
          role="group"
          aria-label="Document actions"
        >
          <AppButton
            type="button"
            variant="secondary"
            @click="printDocument"
          >
            Print
          </AppButton>
          <a
            v-for="link in downloads"
            :key="link.key"
            class="btn btn-secondary"
            :href="link.href"
            :target="link.newTab ? '_blank' : undefined"
            :rel="link.newTab ? 'noopener' : undefined"
          >
            {{ link.label }}
          </a>
          <NuxtLink
            :to="opportunityPath"
            class="btn btn-primary"
          >
            {{ review.locked ? 'Open Opportunity' : 'Edit in Opportunity' }}
          </NuxtLink>
        </div>
      </header>

      <div
        class="proposal-review-state proposal-review-chrome"
        :class="review.locked ? 'is-locked' : 'is-draft'"
        role="note"
        :aria-label="review.heading"
      >
        <svg
          class="proposal-review-state-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <template v-if="review.locked">
            <rect
              x="5"
              y="11"
              width="14"
              height="10"
              rx="1.5"
            />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </template>
          <template v-else>
            <path d="M4 20h4l11-11l-4-4L4 16z" />
            <path d="M13.5 6.5l4 4" />
          </template>
        </svg>
        <div class="min-w-0">
          <p class="proposal-review-state-heading">
            {{ review.heading }}
          </p>
          <p class="proposal-review-state-detail">
            {{ review.detail }}
          </p>
        </div>
        <AppBadge
          class="ml-auto shrink-0"
          :tone="proposalStatusTone(status)"
        >
          {{ proposalStatusText(status, revision?.sentAt) }}
        </AppBadge>
      </div>

      <div class="proposal-review-grid">
        <div
          class="proposal-review-desk"
          :class="{ 'is-draft': !review.locked }"
        >
          <p
            class="proposal-review-desk-label proposal-review-chrome"
            aria-hidden="true"
          >
            {{ review.locked ? 'Issued document' : 'Draft preview' }}
          </p>
          <div class="proposal-review-paper">
            <ProposalDocumentView :document="{ ...document, logoUrl }" />
          </div>
        </div>

        <aside
          class="proposal-review-side proposal-review-chrome"
          aria-label="Revision details"
        >
          <section class="proposal-review-card">
            <h2 class="proposal-review-card-title">
              Snapshot
            </h2>
            <dl class="proposal-review-facts">
              <div>
                <dt>One-time</dt>
                <dd>{{ formatUsdFromCents(document.amountCents) }}</dd>
              </div>
              <div>
                <dt>Monthly</dt>
                <dd>{{ formatUsdFromCents(document.mrrCents) }}</dd>
              </div>
              <div v-if="document.validThrough">
                <dt>Valid through</dt>
                <dd :class="{ 'is-overdue': document.pastValidThrough }">
                  {{ formatValidThrough(document.validThrough) }}<span v-if="document.pastValidThrough"> (past)</span>
                </dd>
              </div>
              <div
                v-for="date in timeline"
                :key="date.key"
              >
                <dt>{{ date.label }}</dt>
                <dd>{{ date.value }}</dd>
              </div>
            </dl>
            <p
              v-if="revision?.signedPdfPath"
              class="proposal-review-note"
            >
              Signed PDF on file{{ revision.signedPdfOriginalName ? `: ${revision.signedPdfOriginalName}` : '.' }}
            </p>
            <p
              v-if="!review.locked"
              class="proposal-review-note"
            >
              PDF download is available after the draft is issued.
            </p>
          </section>

          <section
            v-if="otherRevisions.length"
            class="proposal-review-card"
          >
            <h2 class="proposal-review-card-title">
              Revisions
            </h2>
            <ol class="proposal-review-revisions">
              <li
                v-for="row in otherRevisions"
                :key="row.id"
              >
                <NuxtLink
                  :to="`/proposals/${proposalId}/r/${row.id}`"
                  :aria-current="row.id === revisionId ? 'page' : undefined"
                  class="proposal-review-revision"
                >
                  <span class="font-medium">Revision {{ row.revision }}</span>
                  <span class="proposal-review-revision-meta">
                    {{ proposalStatusText(row.status, row.sentAt) }}<template v-if="bundle && row.id === bundle.current.id"> · current</template>
                  </span>
                </NuxtLink>
              </li>
            </ol>
          </section>
          <p
            v-else-if="bundleError"
            class="proposal-review-note"
          >
            Could not load the revision list. The document above is unaffected.
          </p>
        </aside>
      </div>
    </template>
  </section>
</template>

<style>
.proposal-review {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1rem;
  overflow-wrap: anywhere;
}

.proposal-review-crumbs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.proposal-review-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
}

.proposal-review-eyebrow {
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--color-muted);
}

.proposal-review-title {
  font-family: var(--font-display);
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.2;
  color: var(--color-ink);
}

.proposal-review-rev {
  margin-left: 0.25rem;
  font-family: var(--font-sans);
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-muted);
  white-space: nowrap;
}

.proposal-review-subtitle {
  margin-top: 0.125rem;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.proposal-review-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.proposal-review-state {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.75rem;
  border: 1px solid var(--color-line);
  border-left-width: 4px;
  border-radius: 0.5rem;
  background: var(--color-paper);
  padding: 0.75rem 1rem;
}

.proposal-review-state.is-locked {
  border-left-color: var(--color-brand-500);
}

.proposal-review-state.is-draft {
  border-left-color: var(--color-warning-800);
  background: var(--color-warning-50);
}

.proposal-review-state-icon {
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  margin-top: 0.125rem;
  color: var(--color-ink);
}

.proposal-review-state > .min-w-0 {
  flex: 1 1 14rem;
}

.proposal-review-state-heading {
  font-weight: 600;
  color: var(--color-ink);
}

.proposal-review-state-detail {
  margin-top: 0.125rem;
  font-size: 0.875rem;
  color: var(--color-muted);
}

.proposal-review-grid {
  display: grid;
  gap: 1.25rem;
  align-items: start;
  min-width: 0;
}

.proposal-review-desk {
  min-width: 0;
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  background: var(--color-canvas);
  padding: 0.75rem;
}

.proposal-review-desk.is-draft {
  border-style: dashed;
  border-color: var(--color-warning-800);
}

.proposal-review-desk-label {
  margin-bottom: 0.5rem;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-muted);
}

.proposal-review-paper {
  min-width: 0;
  overflow-x: auto;
  border-radius: 0.25rem;
  box-shadow: var(--sales-shadow);
}

.proposal-review-side {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1rem;
}

.proposal-review-card {
  border: 1px solid var(--color-line);
  border-radius: 0.5rem;
  background: var(--color-paper);
  padding: 1rem;
}

.proposal-review-card-title {
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-ink);
}

.proposal-review-facts {
  margin-top: 0.75rem;
  display: grid;
  gap: 0.5rem;
  font-size: 0.875rem;
}

.proposal-review-facts > div {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
}

.proposal-review-facts dt {
  color: var(--color-muted);
}

.proposal-review-facts dd {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink);
}

.proposal-review-facts dd.is-overdue {
  color: var(--color-danger-700);
  font-weight: 600;
}

.proposal-review-note {
  margin-top: 0.75rem;
  font-size: 0.8125rem;
  color: var(--color-muted);
}

.proposal-review-revisions {
  margin-top: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.proposal-review-revision {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 0.75rem;
  border-radius: 0.375rem;
  padding: 0.5rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-ink);
  text-decoration: none;
}

.proposal-review-revision:hover {
  background: var(--color-canvas);
}

.proposal-review-revision[aria-current="page"] {
  background: var(--color-brand-50);
  box-shadow: inset 3px 0 0 var(--color-brand-500);
}

.proposal-review-revision-meta {
  color: var(--color-muted);
}

@media (min-width: 640px) {
  .proposal-review-desk {
    padding: 1.25rem;
  }
}

/* Give the document room beside the rail on wide screens. */
@media (min-width: 1280px) {
  main.page-width:has(> .proposal-review) {
    max-width: 82rem;
  }

  .proposal-review-grid {
    grid-template-columns: minmax(0, 1fr) 18rem;
  }

  .proposal-review-side {
    position: sticky;
    top: 1.5rem;
  }
}

/* Print only the document: no shell, controls, or desk surface. */
@media print {
  body:has(.proposal-review) .sales-rail,
  body:has(.proposal-review) .sales-rail-backdrop,
  body:has(.proposal-review) .sales-mobile-header,
  body:has(.proposal-review) .sales-skip-link,
  body:has(.proposal-review) .app-env-banner,
  .proposal-review-chrome {
    display: none !important;
  }

  body:has(.proposal-review) main.page-width {
    max-width: none;
    padding: 0;
  }

  /* The theme boot script sets color-scheme inline on <html>; !important wins
     over it so Charcoal never prints a dark page. */
  html:has(.proposal-review),
  body:has(.proposal-review) {
    background: #fff !important;
    color-scheme: light !important;
  }

  body:has(.proposal-review) .sales-shell,
  body:has(.proposal-review) .sales-shell-body,
  body:has(.proposal-review) .sales-main-column,
  body:has(.proposal-review) main.page-width {
    background: none !important;
    color-scheme: light;
  }

  .proposal-review-grid {
    display: block;
  }

  .proposal-review-desk,
  .proposal-review-paper {
    border: 0;
    padding: 0;
    background: none;
    box-shadow: none;
    overflow: visible;
  }
}
</style>
