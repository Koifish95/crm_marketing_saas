import type { Ref } from 'vue'

export const UNSAVED_LEAVE_MESSAGE = 'You have unsaved settings on this page. Leave without saving?'

/**
 * Settings pages (issue #12): asks before leaving with unsaved edits, both for in-app
 * navigation and for closing or reloading the tab.
 */
export function useUnsavedSettingsGuard(dirty: Ref<boolean>) {
  onBeforeRouteLeave(() => {
    if (dirty.value && !window.confirm(UNSAVED_LEAVE_MESSAGE)) {
      return false
    }
  })

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (dirty.value) {
      event.preventDefault()
      event.returnValue = ''
    }
  }

  onMounted(() => window.addEventListener('beforeunload', onBeforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))
}
