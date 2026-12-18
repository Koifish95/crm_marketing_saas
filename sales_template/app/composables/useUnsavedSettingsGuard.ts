export const UNSAVED_LEAVE_MESSAGE = 'You have unsaved settings on this page. Leave without saving?'

type BeforeUnloadLike = { preventDefault: () => void, returnValue: unknown }
type UnloadTarget = {
  addEventListener: (type: 'beforeunload', listener: (event: BeforeUnloadLike) => void) => void
  removeEventListener: (type: 'beforeunload', listener: (event: BeforeUnloadLike) => void) => void
}

export type UnsavedGuardHooks = {
  onLeave: (guard: () => false | undefined) => void
  onMounted: (hook: () => void) => void
  onUnmounted: (hook: () => void) => void
  ask: (message: string) => boolean
  target: () => UnloadTarget
}

/**
 * The guard itself, with the Vue/router hooks and the browser passed in so tests can run
 * route leave, beforeunload and cleanup without a browser.
 */
export function installUnsavedSettingsGuard(dirty: { readonly value: boolean }, hooks: UnsavedGuardHooks) {
  hooks.onLeave(() => {
    if (dirty.value && !hooks.ask(UNSAVED_LEAVE_MESSAGE)) {
      return false
    }
    return undefined
  })

  function onBeforeUnload(event: BeforeUnloadLike) {
    if (dirty.value) {
      event.preventDefault()
      event.returnValue = ''
    }
  }

  hooks.onMounted(() => hooks.target().addEventListener('beforeunload', onBeforeUnload))
  hooks.onUnmounted(() => hooks.target().removeEventListener('beforeunload', onBeforeUnload))
}

/**
 * Settings pages (issue #12): asks before leaving with unsaved edits, both for in-app
 * navigation and for closing or reloading the tab.
 */
export function useUnsavedSettingsGuard(dirty: { readonly value: boolean }) {
  installUnsavedSettingsGuard(dirty, {
    onLeave: guard => onBeforeRouteLeave(guard),
    onMounted,
    onUnmounted: onBeforeUnmount,
    ask: message => window.confirm(message),
    target: () => window as unknown as UnloadTarget,
  })
}
