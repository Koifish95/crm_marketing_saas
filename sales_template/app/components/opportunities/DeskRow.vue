<script setup lang="ts">
import {
  opportunityNextFlag,
  opportunityNextLabel,
  opportunityOneTimeLabel,
  opportunityRecurringLabel,
  type OpportunityDeskRow,
} from '~/utils/opportunity-desk'
import { opportunityStageLabel } from '#shared/utils/pipeline'

/**
 * One opportunity row. The main button selects it (opens the inspector); the
 * trailing link goes straight to the full record, as the old title link did.
 */
const props = defineProps<{
  opportunity: OpportunityDeskRow
  companyName: string
  selected: boolean
  inspectorId: string
  showStage?: boolean
}>()

defineEmits<{
  select: [id: number, el: HTMLElement]
}>()

const flag = computed(() => opportunityNextFlag(props.opportunity.nextActivity ?? null))
</script>

<template>
  <li
    class="opp-row"
    :class="{ 'is-selected': selected }"
    :data-opportunity-id="opportunity.id"
  >
    <button
      type="button"
      class="opp-row-main"
      :aria-current="selected ? 'true' : undefined"
      :aria-controls="selected ? inspectorId : undefined"
      :data-row-button="opportunity.id"
      @click="$emit('select', opportunity.id, $event.currentTarget as HTMLElement)"
    >
      <span class="opp-row-title">{{ opportunity.name }}</span>
      <span class="opp-row-company">{{ companyName }}</span>
      <span class="opp-row-money">
        <span :class="opportunity.amountCents == null ? 'text-muted' : 'text-ink'">{{ opportunityOneTimeLabel(opportunity.amountCents) }}</span>
        <span
          class="opp-row-sep"
          aria-hidden="true"
        >·</span>
        <span :class="opportunity.mrrCents == null ? 'text-muted' : 'text-ink'">{{ opportunityRecurringLabel(opportunity.mrrCents) }}</span>
        <template v-if="showStage">
          <span
            class="opp-row-sep"
            aria-hidden="true"
          >·</span>
          <span>{{ opportunityStageLabel(opportunity.stage) }}</span>
        </template>
      </span>
      <span class="opp-row-next">
        <span
          v-if="flag"
          class="opp-row-flag"
          :class="flag === 'Overdue' ? 'is-overdue' : 'is-today'"
        >{{ flag }}</span>
        <span class="sr-only">Next action: </span>{{ opportunityNextLabel(opportunity.nextActivity ?? null) }}
      </span>
    </button>
    <NuxtLink
      :to="`/opportunities/${opportunity.id}`"
      class="opp-row-open"
      :aria-label="`Open full record: ${opportunity.name}`"
    >
      <svg
        viewBox="0 0 24 24"
        class="size-4"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M9 6l6 6l-6 6" />
      </svg>
    </NuxtLink>
  </li>
</template>
