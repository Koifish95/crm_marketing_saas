/**
 * Local rules for the Sales prospects pages: import file size, when Import
 * stays disabled, the batch selection, and the two-step Approve confirmation. No fetch.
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

type ReviewItem = { id: number, review: { blockedReason: string | null } | null }

/** Everything that can be approved is selected unless the owner unselected it. Blocked rows never are. */
export function selectedProspectIds(items: ReviewItem[], unselected: ReadonlySet<number>) {
  return items
    .filter(item => item.review && !item.review.blockedReason && !unselected.has(item.id))
    .map(item => item.id)
}

/** When a touch goes out, counted from touch 1. */
export function touchPlanLabel(touch: { step: number, daysAfterFirst: number }) {
  if (touch.step === 1) {
    return 'Touch 1 · next open send window'
  }
  return `Touch ${touch.step} · day ${touch.daysAfterFirst} (${touch.daysAfterFirst} ${touch.daysAfterFirst === 1 ? 'day' : 'days'} after touch 1)`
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
 * The two-step Approve, on the page's own ref. The first click and Cancel only
 * change what is shown; approving happens solely from the page's "Yes" handler.
 */
export function prospectApproveConfirm(confirming: Box<boolean>, focus: ProspectConfirmFocus) {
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
