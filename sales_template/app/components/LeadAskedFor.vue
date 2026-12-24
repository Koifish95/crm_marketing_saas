<script setup lang="ts">
import { shortMessage } from '#shared/utils/lead-triage'

/** What a customer asked for: the website message and the job details, as stored on the lead. */
const props = defineProps<{
  lead: {
    websiteMessage: string | null
    jobService: string | null
    jobAddress: string | null
    jobZip: string | null
    jobTimeline: string | null
  }
}>()

const jobDetails = computed(() => [
  ['Service', props.lead.jobService],
  ['Address', props.lead.jobAddress],
  ['ZIP', props.lead.jobZip],
  ['Timeline', props.lead.jobTimeline],
].filter((row): row is [string, string] => Boolean(row[1])))

const showWholeMessage = ref(false)
const shortenedMessage = computed(() => shortMessage(props.lead.websiteMessage || ''))
</script>

<template>
  <section
    v-if="lead.websiteMessage || jobDetails.length"
    aria-labelledby="lead-asked-for"
    data-testid="lead-asked-for"
  >
    <h2
      id="lead-asked-for"
      class="sales-heading text-base"
    >
      What they asked for
    </h2>
    <p
      v-if="lead.websiteMessage"
      id="lead-message"
      class="mt-1 whitespace-pre-line text-base text-ink [overflow-wrap:anywhere]"
    >
      {{ showWholeMessage ? lead.websiteMessage : shortenedMessage || lead.websiteMessage }}
    </p>
    <AppButton
      v-if="shortenedMessage"
      variant="subtle"
      class="-ml-3.5"
      aria-controls="lead-message"
      :aria-expanded="showWholeMessage"
      @click="showWholeMessage = !showWholeMessage"
    >
      {{ showWholeMessage ? 'Show less' : 'Show all' }}
    </AppButton>
    <dl
      v-if="jobDetails.length"
      class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm"
    >
      <template
        v-for="[label, value] in jobDetails"
        :key="label"
      >
        <dt class="text-muted">
          {{ label }}
        </dt>
        <dd class="min-w-0 [overflow-wrap:anywhere]">
          {{ value }}
        </dd>
      </template>
    </dl>
  </section>
</template>
