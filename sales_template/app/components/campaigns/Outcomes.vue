<script setup lang="ts">
import { formatUsdGrouped } from '#shared/utils/money'
import {
  campaignBudgetLabel,
  campaignClickToLeadLabel,
  type CampaignPerformance,
} from '~/utils/campaign-desk'

defineProps<{
  /** Null when outcomes failed to load: figures show placeholders, never zeros. */
  performance: CampaignPerformance | null
  /** Planning budget comes from the campaign itself, so it shows even when outcomes fail. */
  budgetCents?: number | null
  pending?: boolean
  error?: boolean
}>()
</script>

<template>
  <dl class="campaign-outcomes">
    <div>
      <dt>Clicks</dt>
      <dd>{{ pending ? '…' : (performance?.clicks ?? '—') }}</dd>
    </div>
    <div>
      <dt>Leads</dt>
      <dd>{{ pending ? '…' : (performance?.leads ?? '—') }}</dd>
    </div>
    <div>
      <dt>Click to lead</dt>
      <dd>{{ pending ? '…' : campaignClickToLeadLabel(performance?.clickToLead) }}</dd>
    </div>
    <div>
      <dt>Opportunities</dt>
      <dd>{{ pending ? '…' : (performance?.opportunities ?? '—') }}</dd>
    </div>
    <div>
      <dt>Won</dt>
      <dd>{{ pending ? '…' : (performance?.wonCount ?? '—') }}</dd>
    </div>
    <div>
      <dt>Won one-time</dt>
      <dd>{{ pending ? '…' : formatUsdGrouped(performance?.wonOneTimeCents) }}</dd>
    </div>
    <div>
      <dt>Won MRR</dt>
      <dd>{{ pending ? '…' : formatUsdGrouped(performance?.wonMrrCents) }}</dd>
    </div>
    <div>
      <dt>Planning budget</dt>
      <dd>{{ campaignBudgetLabel(budgetCents === undefined ? performance?.budgetCents : budgetCents) }}</dd>
    </div>
    <p
      v-if="error"
      class="campaign-outcomes-note"
    >
      Outcome figures could not be loaded. Campaign controls still work.
    </p>
    <p
      v-else
      class="campaign-outcomes-note"
    >
      Won counts follow this year’s reporting range. Budget is a planning number, not ROI.
    </p>
  </dl>
</template>

<style scoped>
.campaign-outcomes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem 1rem;
  min-width: 0;
}

.campaign-outcomes > div {
  min-width: 0;
}

.campaign-outcomes dt {
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-muted);
}

.campaign-outcomes dd {
  margin: 0.15rem 0 0;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--color-ink);
  overflow-wrap: anywhere;
}

.campaign-outcomes-note {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-muted);
}

@media (min-width: 640px) {
  .campaign-outcomes {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
