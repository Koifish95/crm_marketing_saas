<script setup lang="ts">
import { localServicesFeatures, localServicesSteps } from '~~/shared/site'

usePageMeta(
  'Nuxxion · Website + Sales for local service businesses',
  'A website with a quote form, plus a Sales CRM that screens out spam, emails you each real lead, keeps your follow-up list, and sends quotes and proposals. For local service businesses in Utah.',
)

useHead({
  script: [{
    type: 'application/ld+json',
    innerHTML: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      'name': 'Nuxxion Website + Sales',
      'applicationCategory': 'BusinessApplication',
      'operatingSystem': 'Web',
      'description': 'A website with a quote form and a Sales CRM for local service businesses: spam screening, lead email alerts, follow-up, quotes and proposals.',
    }),
  }],
})
</script>

<template>
  <div>
    <section class="border-b border-line">
      <SiteContainer class="grid items-center gap-12 py-16 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
        <div class="reveal">
          <p class="text-sm font-semibold uppercase tracking-[0.14em] text-brand-700">
            Website + Sales for local service businesses
          </p>
          <h1 class="mt-4 font-display text-4xl font-semibold tracking-tight text-navy-900 sm:text-5xl">
            Every quote request in front of you. The spam kept out.
          </h1>
          <p class="mt-5 max-w-xl text-lg leading-8 text-muted">
            For cleaning, landscaping, plumbing, roofing, hauling and other local trades in Utah. You get a website with a quote form, and a Sales CRM that sorts out the spam, emails you each real lead, and keeps the follow-up in one place.
          </p>
          <div class="mt-8 flex flex-col gap-3 sm:flex-row">
            <PrimaryButton to="#book-call">
              Book a 15-minute call
            </PrimaryButton>
            <SecondaryButton to="#how-it-works">
              See how it works
            </SecondaryButton>
          </div>
        </div>
        <div class="reveal">
          <ul
            class="grid gap-3 rounded-md border border-line bg-canvas p-6"
            aria-label="What a new request goes through"
          >
            <li
              v-for="step in localServicesSteps"
              :key="step.title"
              class="rounded-md border border-line bg-paper p-4"
            >
              <p class="font-display text-lg font-semibold text-navy-900">
                {{ step.title }}
              </p>
              <p class="mt-1 text-sm leading-6 text-muted">
                {{ step.text }}
              </p>
            </li>
          </ul>
        </div>
      </SiteContainer>
    </section>

    <section class="bg-canvas">
      <SiteContainer class="py-16 lg:py-24">
        <SectionHeader
          eyebrow="The problem"
          title="A missed request is a job someone else gets."
          text="Quote requests arrive mixed in with spam and sales pitches. The real ones sit in an inbox until someone notices, and the callbacks live in someone's head. Nuxxion puts each request in front of you and keeps track of who still needs a call."
        />
      </SiteContainer>
    </section>

    <section
      id="how-it-works"
      class="scroll-mt-16"
    >
      <SiteContainer class="py-16 lg:py-24">
        <SectionHeader
          eyebrow="What you get"
          title="One website. One place for every lead."
          text="Nuxxion builds and runs your website and your Sales CRM together, so the quote form feeds straight into your lead list."
        />
        <div class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="feature in localServicesFeatures"
            :key="feature.title"
            class="rounded-md border border-line bg-paper p-6"
          >
            <h3 class="font-display text-xl font-semibold text-navy-900">
              {{ feature.title }}
            </h3>
            <p class="mt-3 text-base leading-7 text-muted">
              {{ feature.text }}
            </p>
          </article>
        </div>
      </SiteContainer>
    </section>

    <section class="bg-navy-900 text-white">
      <SiteContainer class="grid gap-8 py-16 md:grid-cols-3 lg:py-20">
        <div>
          <h2 class="font-display text-xl font-semibold">
            Your own environment
          </h2>
          <p class="mt-3 text-sm leading-6 text-brand-100">
            Each business runs in its own environment, with its own database and files.
          </p>
        </div>
        <div>
          <h2 class="font-display text-xl font-semibold">
            Your leads stay yours
          </h2>
          <p class="mt-3 text-sm leading-6 text-brand-100">
            One business cannot see another business's leads, quotes, or customers.
          </p>
        </div>
        <div>
          <h2 class="font-display text-xl font-semibold">
            Operated for you
          </h2>
          <p class="mt-3 text-sm leading-6 text-brand-100">
            We set it up, keep backups, and apply updates. You work your leads.
          </p>
        </div>
      </SiteContainer>
    </section>

    <section
      id="book-call"
      class="scroll-mt-16 border-b border-line"
    >
      <SiteContainer class="grid gap-12 py-16 lg:grid-cols-[0.8fr_1fr] lg:py-24">
        <div>
          <SectionHeader
            eyebrow="Book a call"
            title="Book a 15-minute call."
            text="Tell us about your business. We'll contact you to set a time, walk through how your quote requests would flow, and answer your questions. This form does not create an account."
          />
        </div>
        <CallRequestForm />
      </SiteContainer>
    </section>

    <section class="bg-canvas">
      <SiteContainer class="flex flex-col items-start gap-4 py-12 lg:py-16">
        <h2 class="font-display text-2xl font-semibold tracking-tight text-navy-900">
          Run a martial arts academy?
        </h2>
        <p class="max-w-xl text-base leading-7 text-muted">
          Nuxxion Martial Arts is the acquisition CRM for trials, follow-up, and conversion.
        </p>
        <SecondaryButton to="/martial-arts">
          See Nuxxion Martial Arts
        </SecondaryButton>
      </SiteContainer>
    </section>
  </div>
</template>
