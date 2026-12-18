/**
 * Inspector open / close / restore state for the Opportunities desk.
 * No Vue: query restore, row select, overlay resize and close all share
 * this state so tests can execute the same scroll and focus rules.
 */

export type OpportunityDeskSession = {
  selectedId: number | null
  returnFocusId: number | null
  savedScrollY: number
  scrollSaved: boolean
}

export type OpportunityDeskFocusTarget = 'heading' | 'row' | null

export type OpportunityDeskSessionAction = {
  changed: boolean
  selectedId: number | null
  focus: OpportunityDeskFocusTarget
  restoreScroll: boolean
  scrollY: number
  focusRowId: number | null
}

function idleAction(session: OpportunityDeskSession): OpportunityDeskSessionAction {
  return {
    changed: false,
    selectedId: session.selectedId,
    focus: null,
    restoreScroll: false,
    scrollY: session.savedScrollY,
    focusRowId: session.returnFocusId,
  }
}

function rememberScroll(session: OpportunityDeskSession, scrollY: number) {
  if (!session.scrollSaved) {
    session.savedScrollY = scrollY
    session.scrollSaved = true
  }
}

export function createOpportunityDeskSession(selectedId: number | null = null): OpportunityDeskSession {
  return {
    selectedId,
    returnFocusId: selectedId,
    savedScrollY: 0,
    scrollSaved: false,
  }
}

/**
 * Client mount. `?selected=` may already have opened the inspector, so save
 * the list scroll and move focus into the panel.
 */
export function opportunityDeskRestoreOnMount(
  session: OpportunityDeskSession,
  scrollY: number,
): OpportunityDeskSessionAction {
  if (!session.selectedId) {
    return idleAction(session)
  }
  rememberScroll(session, scrollY)
  session.returnFocusId = session.selectedId
  return {
    changed: true,
    selectedId: session.selectedId,
    focus: 'heading',
    restoreScroll: false,
    scrollY: session.savedScrollY,
    focusRowId: session.returnFocusId,
  }
}

export function opportunityDeskSelectRow(
  session: OpportunityDeskSession,
  id: number,
  scrollY: number,
): OpportunityDeskSessionAction {
  if (session.selectedId == null) {
    rememberScroll(session, scrollY)
  }
  session.selectedId = id
  session.returnFocusId = id
  return {
    changed: true,
    selectedId: id,
    focus: 'heading',
    restoreScroll: false,
    scrollY: session.savedScrollY,
    focusRowId: id,
  }
}

/**
 * Later `?selected=` changes (reload already handled on mount, plus
 * back/forward and query-only reuse). Opening from the query saves scroll
 * the same way a row click does. Clearing the query closes and restores.
 */
export function opportunityDeskApplySelectedQuery(
  session: OpportunityDeskSession,
  nextSelected: number | null,
  scrollY: number,
  overlay: boolean,
): OpportunityDeskSessionAction {
  if (session.selectedId === nextSelected) {
    return idleAction(session)
  }
  if (nextSelected == null) {
    return opportunityDeskClose(session, overlay)
  }
  rememberScroll(session, scrollY)
  session.selectedId = nextSelected
  session.returnFocusId = nextSelected
  return {
    changed: true,
    selectedId: nextSelected,
    focus: 'heading',
    restoreScroll: false,
    scrollY: session.savedScrollY,
    focusRowId: nextSelected,
  }
}

export function opportunityDeskClose(
  session: OpportunityDeskSession,
  overlay: boolean,
): OpportunityDeskSessionAction {
  const focusRowId = session.returnFocusId ?? session.selectedId
  const restoreScroll = overlay && session.scrollSaved
  const scrollY = session.savedScrollY
  session.selectedId = null
  session.scrollSaved = false
  return {
    changed: true,
    selectedId: null,
    focus: focusRowId ? 'row' : null,
    restoreScroll,
    scrollY,
    focusRowId,
  }
}

/**
 * Crossing below 1280 px turns the inspector into a modal sheet. The list
 * becomes inert, so a focused list control must move into the dialog.
 */
export function opportunityDeskOnOverlayChange(
  session: OpportunityDeskSession,
  overlay: boolean,
  scrollY: number,
  focusInsideInspector: boolean,
): OpportunityDeskSessionAction {
  if (!overlay || session.selectedId == null) {
    return idleAction(session)
  }
  rememberScroll(session, scrollY)
  return {
    changed: true,
    selectedId: session.selectedId,
    focus: focusInsideInspector ? null : 'heading',
    restoreScroll: false,
    scrollY: session.savedScrollY,
    focusRowId: session.returnFocusId,
  }
}

/**
 * The selection stays, but a stage or search change hid its row, so the
 * inspector unmounted. Forget the saved scroll; showing it again saves a
 * fresh position like a new open.
 */
export function opportunityDeskOnInspectorHidden(session: OpportunityDeskSession) {
  session.scrollSaved = false
}
