<script setup lang="ts">
definePageMeta({
  layout: 'default',
})
</script>

<template>
  <div class="public-inquiry-page">
    <PublicInquiryExperience />
  </div>
</template>

<style scoped>
.public-inquiry-page {
  width: 100%;
  max-width: 32rem;
  margin-inline: auto;
  overflow-x: clip;
  overflow-wrap: anywhere;
}

@media (max-width: 639px) {
  .public-inquiry-page {
    max-width: 100%;
  }
}
</style>
