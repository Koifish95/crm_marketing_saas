<script setup lang="ts">
/**
 * Sales staff shell (UI-1). Shadows the `internal` layout from @crm/core so
 * every Sales staff page keeps `layout: 'internal'` without core edits.
 * Navigation still comes from the shared nav registry, so every role-gated
 * link (and the prospect desk toggle) behaves exactly as before.
 */
import { listNavItems } from '@crm/core/shared/utils/nav'

const { user, clear } = useUserSession()
const route = useRoute()
const config = useRuntimeConfig()
const navOpen = ref(false)
const staffSubtitle = computed(() => String(config.public.staffSubtitle || '').trim())

const railEl = ref<HTMLElement | null>(null)
const menuButton = ref<HTMLButtonElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)

const { data: me, error: sessionError } = await useFetch<{
  user?: { id: number, displayName: string, role: string }
  accessRights?: string[]
}>('/api/auth/me')
if (sessionError.value) {
  await clear()
  await navigateTo('/login')
}

const currentUser = computed(() => me.value?.user ?? user.value)

const links = computed(() => listNavItems({
  role: currentUser.value?.role,
  accessRights: me.value?.accessRights,
}))

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Admin',
  STAFF: 'Staff',
  VIEWER: 'Viewer',
}

function roleLabel(role: string) {
  return ROLE_LABELS[role] ?? role
}

function isActive(match: string) {
  return route.path === match || route.path.startsWith(`${match}/`)
}

function openNav() {
  navOpen.value = true
  nextTick(() => closeButton.value?.focus())
}

function closeNav(options: { restoreFocus?: boolean } = {}) {
  if (!navOpen.value) {
    return
  }
  navOpen.value = false
  if (options.restoreFocus) {
    nextTick(() => menuButton.value?.focus())
  }
}

function onRailKeydown(event: KeyboardEvent) {
  if (!navOpen.value) {
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    closeNav({ restoreFocus: true })
    return
  }
  if (event.key !== 'Tab' || !railEl.value) {
    return
  }
  // Keep focus inside the open drawer.
  const focusable = [...railEl.value.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
    .filter(el => el.offsetParent !== null)
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (!first || !last) {
    return
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(() => route.fullPath, () => {
  closeNav()
})

watch(navOpen, (open) => {
  if (!import.meta.client) {
    return
  }
  document.body.style.overflow = open ? 'hidden' : ''
})

onBeforeUnmount(() => {
  if (import.meta.client) {
    document.body.style.overflow = ''
  }
})

async function logout() {
  try {
    await $fetch('/api/auth/logout', { method: 'POST' })
  } catch {
    // Session is cleared locally even if the request fails.
  }
  await clear()
  await navigateTo('/login')
}
</script>

<template>
  <div class="sales-shell">
    <AppEnvBanner />
    <div class="sales-shell-body">
      <a
        href="#main"
        class="sales-skip-link"
      >
        Skip to content
      </a>

      <div
        v-if="navOpen"
        class="sales-rail-backdrop"
        aria-hidden="true"
        @click="closeNav({ restoreFocus: true })"
      />

      <aside
        id="staff-nav"
        ref="railEl"
        class="sales-rail"
        :class="{ 'is-open': navOpen }"
        aria-label="Sales navigation"
        @keydown="onRailKeydown"
      >
        <div class="sales-rail-head">
          <div class="flex items-start justify-between gap-2">
            <AppBrandMark
              compact
              to="/dashboard"
            />
            <button
              ref="closeButton"
              type="button"
              class="sales-icon-btn lg:hidden"
              aria-label="Close menu"
              @click="closeNav({ restoreFocus: true })"
            >
              <SalesIcon
                name="close"
                class="size-5"
              />
            </button>
          </div>
          <p
            v-if="staffSubtitle"
            class="mt-1.5 text-xs text-muted"
          >
            {{ staffSubtitle }}
          </p>
          <AppEnvSwitcher class="mt-3" />
        </div>
        <nav
          class="sales-rail-nav"
          aria-label="Staff"
        >
          <NuxtLink
            v-for="link in links"
            :key="link.id"
            :to="link.to"
            class="sales-rail-link"
            :class="{ 'is-active': isActive(link.match) }"
            :aria-current="isActive(link.match) ? 'page' : undefined"
          >
            <SalesIcon
              :name="link.id"
              class="size-[1.125rem]"
            />
            <span class="min-w-0 truncate">{{ link.label }}</span>
          </NuxtLink>
        </nav>
        <div class="sales-rail-foot">
          <SalesThemeSwitch />
          <div
            v-if="currentUser"
            class="mt-4 min-w-0"
          >
            <p class="truncate text-sm font-medium text-ink">
              {{ currentUser.displayName }}
            </p>
            <p class="text-xs text-muted">
              {{ roleLabel(currentUser.role) }}
            </p>
          </div>
          <div class="mt-2 flex flex-col">
            <NuxtLink
              to="/account"
              class="sales-rail-link sales-rail-link-quiet"
            >
              <SalesIcon
                name="account"
                class="size-4"
              />
              Account
            </NuxtLink>
            <button
              type="button"
              class="sales-rail-link sales-rail-link-quiet"
              @click="logout"
            >
              <SalesIcon
                name="logout"
                class="size-4"
              />
              Log out
            </button>
          </div>
        </div>
      </aside>

      <div class="sales-main-column">
        <header class="sales-mobile-header">
          <AppBrandMark
            compact
            to="/dashboard"
          />
          <div class="flex items-center gap-2">
            <SalesThemeSwitch compact />
            <button
              ref="menuButton"
              type="button"
              class="btn btn-secondary px-3"
              :aria-expanded="navOpen"
              aria-controls="staff-nav"
              @click="navOpen ? closeNav() : openNav()"
            >
              <SalesIcon
                name="menu"
                class="size-4"
              />
              Menu
            </button>
          </div>
        </header>
        <main
          id="main"
          class="page-width py-6 sm:py-8"
          tabindex="-1"
        >
          <slot />
        </main>
      </div>
    </div>
  </div>
</template>
