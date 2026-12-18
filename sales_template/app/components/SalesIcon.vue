<script setup lang="ts">
/**
 * Small Sales-local stroke icon set. Decorative only: always aria-hidden.
 * Pair every icon with visible text or an aria-label on its control.
 */
const props = defineProps<{
  name: string
}>()

const paths: Record<string, string[]> = {
  dashboard: ['M4 4h7v7H4z', 'M13 4h7v4h-7z', 'M13 10h7v10h-7z', 'M4 13h7v7H4z'],
  prospects: ['M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z', 'M20 20l-4-4'],
  companies: ['M4 20V6l7-2v16', 'M11 9h9v11', 'M3 20h18', 'M7 9h1', 'M7 13h1', 'M15 13h1', 'M15 16h1'],
  opportunities: ['M4 17l5-5l4 4l7-8', 'M15 8h5v5'],
  activities: ['M5 5h14v15H5z', 'M8 3v4', 'M16 3v4', 'M8.5 13.5l2.5 2.5l4.5-5'],
  contacts: ['M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M5 20c1-4 4-6 7-6s6 2 7 6'],
  leads: ['M4 13l3-8h10l3 8v6H4z', 'M4 13h5l1 2h4l1-2h5'],
  campaigns: ['M4 10v4h3l7 4V6l-7 4z', 'M18 9c1 1 1 5 0 6'],
  offers: ['M4 4h7l9 9l-7 7l-9-9z', 'M8 8h.01'],
  proposals: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5', 'M10 16h5'],
  users: ['M9 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z', 'M3 20c.8-3.5 3.2-5 6-5s5.2 1.5 6 5', 'M16 5.5a3 3 0 0 1 0 6', 'M18 15c1.6.6 2.6 2.2 3 5'],
  security: ['M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6z'],
  settings: ['M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3', 'M4.9 4.9l2.1 2.1', 'M17 17l2.1 2.1', 'M4.9 19.1L7 17', 'M17 7l2.1-2.1'],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  sun: ['M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M5 5l1.4 1.4', 'M17.6 17.6L19 19', 'M5 19l1.4-1.4', 'M17.6 6.4L19 5'],
  moon: ['M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  account: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', 'M6.5 18c1.2-2 3.2-3 5.5-3s4.3 1 5.5 3'],
  logout: ['M10 4H5v16h5', 'M14 8l4 4l-4 4', 'M18 12H9'],
  alert: ['M12 3l10 18H2z', 'M12 10v4', 'M12 17h.01'],
  empty: ['M4 7l8-4l8 4v10l-8 4l-8-4z', 'M4 7l8 4l8-4', 'M12 11v10'],
  dot: ['M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4z'],
}

const navIcon: Record<string, string> = {
  'core-dashboard': 'dashboard',
  'sales-prospects': 'prospects',
  'sales-companies': 'companies',
  'sales-opportunities': 'opportunities',
  'sales-activities': 'activities',
  'sales-contacts': 'contacts',
  'sales-leads': 'leads',
  'sales-campaigns': 'campaigns',
  'sales-offers': 'offers',
  'sales-proposals': 'proposals',
  'core-users': 'users',
  'core-security': 'security',
  'core-settings': 'settings',
}

const d = computed(() => paths[props.name] ?? paths[navIcon[props.name] ?? ''] ?? paths.dot!)
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.6"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    class="shrink-0"
  >
    <path
      v-for="(segment, index) in d"
      :key="index"
      :d="segment"
    />
  </svg>
</template>
