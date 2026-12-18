/**
 * Local rules for the Sales prospects pages: import file size, when Import
 * stays disabled, and the two-step Approve confirmation. No fetch.
 */
import { parseProspectImport } from '#shared/utils/prospect-import'

export const PROSPECT_IMPORT_FILE_MAX_BYTES = 500_000
export const PROSPECT_IMPORT_FILE_TOO_LARGE = 'That file is over 500 KB. Split it into smaller lists.'

export function prospectImportFileIsTooLarge(size: number) {
  return size > PROSPECT_IMPORT_FILE_MAX_BYTES
}

/** Import stays disabled until the paste can be read as at least one named row. */
export function prospectImportListDisabled(pasted: string) {
  const text = pasted.trim()
  if (!text) {
    return true
  }
  return parseProspectImport(text).rows.length === 0
}

/** A Vue ref, or anything with a writable `value`. */
type Box<T> = { value: T }

/** How the page waits for the confirm control to render, then focuses it. */
export type ProspectConfirmFocus = {
  afterRender: () => Promise<unknown>
  focusConfirm: () => void
}

export const PROSPECT_APPROVE_CONFIRM_SELECTOR = '[data-testid="prospect-approve-confirm"]'

/** Focus the rendered "Yes, approve" control, if it is in the page. */
export function focusProspectApproveConfirm(root: { querySelector: (selector: string) => { focus: () => void } | null } = document) {
  root.querySelector(PROSPECT_APPROVE_CONFIRM_SELECTOR)?.focus()
}

/**
 * The desk's two-step Approve. The page binds these handlers to its own refs
 * and buttons. The first click and Cancel only change what is shown; sending
 * happens solely from the page's "Yes, approve" handler.
 */
export function prospectDeskApprove(
  ui: { confirmingId: Box<number | null>, confirmingBulk: Box<boolean> },
  focus: ProspectConfirmFocus,
) {
  async function showConfirm() {
    await focus.afterRender()
    focus.focusConfirm()
  }
  return {
    async begin(id: number) {
      ui.confirmingBulk.value = false
      ui.confirmingId.value = id
      await showConfirm()
    },
    async beginBulk() {
      ui.confirmingId.value = null
      ui.confirmingBulk.value = true
      await showConfirm()
    },
    cancel() {
      ui.confirmingId.value = null
      ui.confirmingBulk.value = false
    },
  }
}

/** The prospect record's two-step Approve, on the page's own ref. */
export function prospectDetailApprove(confirming: Box<boolean>, focus: ProspectConfirmFocus) {
  return {
    async begin() {
      confirming.value = true
      await focus.afterRender()
      focus.focusConfirm()
    },
    cancel() {
      confirming.value = false
    },
  }
}
