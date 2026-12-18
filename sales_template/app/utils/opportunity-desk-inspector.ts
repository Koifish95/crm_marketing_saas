import { computed, nextTick, watch, type Ref } from 'vue'
import {
  createOpportunityDeskSession,
  opportunityDeskApplySelectedQuery,
  opportunityDeskClose,
  opportunityDeskOnInspectorHidden,
  opportunityDeskOnInspectorShown,
  opportunityDeskOnOverlayChange,
  opportunityDeskRestoreOnMount,
  opportunityDeskSelectRow,
  type OpportunityDeskSessionAction,
} from './opportunity-desk-session'

/**
 * Reactive wiring for the Opportunities desk inspector. The page passes its
 * own refs and a small DOM adapter; tests pass the same refs with a fake
 * adapter, so the watchers that run in the browser are the ones under test.
 *
 * The inspector is shown only while the selected id is in the visible rows.
 * A stage or search change can hide it and later show it again with the same
 * selection; both transitions are handled here so focus never stays on a
 * control that just became inert or was removed.
 */
export type OpportunityDeskDom = {
  scrollY: () => number
  scrollTo: (y: number) => void
  focusHeading: () => void
  inspectorHasFocus: () => boolean
  /** Focus the row button, or its group toggle if collapsed, or the list heading. */
  focusReturn: (rowId: number | null) => void
  setChromeInert: (on: boolean) => void
}

export function useOpportunityDeskInspector(options: {
  selectedId: Ref<number | null>
  visibleRows: Readonly<Ref<ReadonlyArray<{ id: number }>>>
  overlay: Readonly<Ref<boolean>>
  dom: OpportunityDeskDom
  syncQuery: () => void
}) {
  const { selectedId, visibleRows, overlay, dom, syncQuery } = options
  const session = createOpportunityDeskSession(selectedId.value)

  const shownId = computed(() => {
    const id = selectedId.value
    return id != null && visibleRows.value.some(row => row.id === id) ? id : null
  })
  const overlayOpen = computed(() => overlay.value && shownId.value != null)

  // What the last render showed. `shownId` can already be ahead of the page.
  let renderedId = shownId.value
  watch(shownId, (id) => {
    renderedId = id
  }, { flush: 'post' })

  async function apply(action: OpportunityDeskSessionAction, sync: boolean) {
    if (!action.changed) {
      return
    }
    const wasShown = renderedId != null
    selectedId.value = action.selectedId
    if (sync) {
      syncQuery()
    }
    await nextTick()
    if (action.restoreScroll) {
      dom.scrollTo(action.scrollY)
    }
    if (action.focus === 'heading' && shownId.value != null) {
      dom.focusHeading()
    } else if (action.focus === 'row' && wasShown) {
      dom.focusReturn(action.focusRowId)
    }
  }

  /*
   * Visibility changes of a kept selection (stage filter, search, back/forward).
   * Opening and closing go through apply(). Runs before the DOM update so it can
   * see whether focus was inside the inspector that is about to be removed, and
   * where the list was scrolled before the inspector covers it.
   */
  watch([shownId, selectedId], async ([now, id], [before, previousId]) => {
    if (now === before || id == null) {
      return
    }
    if (now == null) {
      const hadFocus = dom.inspectorHasFocus()
      opportunityDeskOnInspectorHidden(session)
      await nextTick()
      if (hadFocus) {
        dom.focusReturn(before)
      }
      return
    }
    if (id !== previousId) {
      return
    }
    const scrollY = dom.scrollY()
    const focusInside = dom.inspectorHasFocus()
    await nextTick()
    if (shownId.value === now) {
      await apply(opportunityDeskOnInspectorShown(session, overlay.value, scrollY, focusInside), false)
    }
  })

  watch(overlayOpen, on => dom.setChromeInert(on), { flush: 'post' })

  return {
    session,
    shownId,
    overlayOpen,
    async mount() {
      if (overlay.value && shownId.value != null) {
        await apply(opportunityDeskOnOverlayChange(session, true, dom.scrollY(), dom.inspectorHasFocus()), false)
      }
      if (shownId.value != null) {
        await apply(opportunityDeskRestoreOnMount(session, dom.scrollY()), false)
      }
    },
    /** Call after `overlay` changes from the media query. */
    async overlayChanged(becameOverlay: boolean) {
      if (becameOverlay && shownId.value != null) {
        await apply(opportunityDeskOnOverlayChange(session, true, dom.scrollY(), dom.inspectorHasFocus()), false)
      }
    },
    async applyQuery(nextSelected: number | null) {
      const willShow = visibleRows.value.some(row => row.id === nextSelected)
      await apply(opportunityDeskApplySelectedQuery(session, nextSelected, dom.scrollY(), overlay.value, willShow), false)
    },
    async select(id: number) {
      await apply(opportunityDeskSelectRow(session, id, dom.scrollY()), true)
    },
    async close() {
      await apply(opportunityDeskClose(session, overlay.value), true)
    },
    dispose() {
      dom.setChromeInert(false)
    },
  }
}

export type DeskFocusable = {
  focus: (options?: FocusOptions) => void
  getClientRects: () => { length: number }
}

/**
 * Where focus goes when the inspector closes: the row if it is visible, its
 * group toggle if the group is collapsed, otherwise the list heading.
 */
export function resolveDeskReturnFocus(
  rowButton: DeskFocusable | null,
  groupToggle: DeskFocusable | null,
  fallback: DeskFocusable | null,
): DeskFocusable | null {
  if (rowButton && rowButton.getClientRects().length > 0) {
    return rowButton
  }
  if (groupToggle && groupToggle.getClientRects().length > 0) {
    return groupToggle
  }
  return fallback
}
