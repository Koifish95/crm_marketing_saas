<template>
  <div class="sales-auth">
    <a
      href="#main"
      class="sales-skip-link"
    >
      Skip to content
    </a>
    <AppEnvBanner />
    <div class="relative z-10 flex flex-wrap items-center justify-center gap-3 px-4 pt-3">
      <AppEnvSwitcher inverted />
      <SalesThemeSwitch compact />
    </div>
    <main
      id="main"
      class="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12"
    >
      <slot />
    </main>
  </div>
</template>
