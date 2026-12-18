/**
 * Keyboard handling for the Opportunities inspector. Escape closes. In
 * overlay mode Tab stays inside the dialog. Tests dispatch the same events
 * the panel listens for.
 */

export const INSPECTOR_FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export type InspectorKeyEvent = {
  key: string
  shiftKey?: boolean
  preventDefault: () => void
}

export type InspectorFocusNode = {
  focus: (options?: FocusOptions) => void
}

export type InspectorPanelNode = {
  contains: (node: unknown) => boolean
  querySelectorAll: (selectors: string) => ArrayLike<InspectorFocusNode & { getClientRects: () => { length: number } }>
}

export function overlayInspectorFocusables(panel: InspectorPanelNode) {
  return Array.from(panel.querySelectorAll(INSPECTOR_FOCUSABLE))
    .filter(el => el.getClientRects().length > 0)
}

export function handleInspectorKeydown(
  event: InspectorKeyEvent,
  context: {
    overlay: boolean
    close: () => void
    heading: InspectorFocusNode | null
    panel: InspectorPanelNode | null
    active: unknown
  },
) {
  if (event.key === 'Escape') {
    event.preventDefault()
    context.close()
    return
  }
  if (!context.overlay || event.key !== 'Tab' || !context.panel) {
    return
  }
  const nodes = overlayInspectorFocusables(context.panel)
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (!first || !last) {
    event.preventDefault()
    context.heading?.focus()
    return
  }
  const active = context.active
  if (event.shiftKey && (active === first || active === context.heading || !context.panel.contains(active))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (active === last || !context.panel.contains(active))) {
    event.preventDefault()
    first.focus()
  }
}
