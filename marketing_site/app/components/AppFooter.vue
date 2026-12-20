<script setup lang="ts">
import { companyLine } from '~~/shared/site'

const route = useRoute()
// Privacy and Terms are drafts: not linked from the home page until the owner approves their text.
const showLegal = computed(() => route.path !== '/')
</script>

<template>
  <footer class="border-t border-line bg-canvas">
    <SiteContainer class="grid gap-8 py-12 md:grid-cols-[1.4fr_1fr]">
      <div>
        <SiteLogo />
        <p class="mt-4 max-w-md text-sm leading-6 text-muted">
          Nuxxion builds websites and a Sales CRM for local service businesses, and Nuxxion Martial Arts for academies.
        </p>
        <p class="mt-4 max-w-md text-sm leading-6 text-navy-800">
          {{ companyLine }}
        </p>
      </div>
      <nav
        aria-label="Footer"
        class="flex flex-col gap-2 text-sm"
      >
        <NuxtLink
          to="/"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Website + Sales</NuxtLink>
        <NuxtLink
          to="/martial-arts"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Martial Arts</NuxtLink>
        <NuxtLink
          to="/product"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Product</NuxtLink>
        <NuxtLink
          to="/how-it-works"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >How It Works</NuxtLink>
        <NuxtLink
          to="/about"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >About</NuxtLink>
        <NuxtLink
          to="/demo"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Request a Demo</NuxtLink>
        <NuxtLink
          v-if="showLegal"
          to="/privacy"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Privacy</NuxtLink>
        <NuxtLink
          v-if="showLegal"
          to="/terms"
          class="min-h-11 py-2 text-navy-800 hover:text-brand-700 md:min-h-0 md:py-0"
        >Terms</NuxtLink>
      </nav>
    </SiteContainer>
  </footer>
</template>
