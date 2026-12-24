<script setup lang="ts">
import { nav } from '~~/shared/site'

const route = useRoute()
const open = ref(false)
// The local-services home page books a call; the Martial Arts pages keep the demo request.
const cta = computed(() => route.path === '/'
  ? { label: 'Book a call', to: '#book-call' }
  : { label: 'Request a Demo', to: '/demo' })

// Watch the full path and hash: the home page CTA is an in-page link that does not change the path.
watch(() => route.fullPath, () => {
  open.value = false
})

function closeMenu() {
  open.value = false
}
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-sm">
    <SiteContainer class="flex h-16 items-center justify-between gap-4">
      <NuxtLink
        to="/"
        aria-label="Nuxxion home"
      >
        <SiteLogo />
      </NuxtLink>
      <nav
        class="hidden items-center gap-8 md:flex"
        aria-label="Primary"
      >
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="text-sm font-medium text-navy-800 hover:text-brand-700"
        >
          {{ item.label }}
        </NuxtLink>
        <PrimaryButton :to="cta.to">
          {{ cta.label }}
        </PrimaryButton>
      </nav>
      <button
        type="button"
        class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line md:hidden"
        :aria-expanded="open"
        aria-controls="mobile-nav"
        @click="open = !open"
      >
        <span class="sr-only">{{ open ? 'Close menu' : 'Open menu' }}</span>
        <span
          aria-hidden="true"
          class="text-sm font-semibold text-navy-900"
        >{{ open ? 'Close' : 'Menu' }}</span>
      </button>
    </SiteContainer>
    <div
      v-if="open"
      id="mobile-nav"
      class="border-t border-line md:hidden"
      @keydown.esc="closeMenu"
    >
      <SiteContainer class="flex flex-col gap-1 py-3">
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="min-h-11 py-2 text-base font-medium text-navy-900"
          @click="closeMenu"
        >
          {{ item.label }}
        </NuxtLink>
        <PrimaryButton
          :to="cta.to"
          class="mt-2"
          @click="closeMenu"
        >
          {{ cta.label }}
        </PrimaryButton>
      </SiteContainer>
    </div>
  </header>
</template>
