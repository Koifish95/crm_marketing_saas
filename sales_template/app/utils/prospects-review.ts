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

export type ProspectApproveUi = {
  confirmingId: number | null
  confirmingBulk: boolean
}

export type ProspectApproveDecision = ProspectApproveUi & {
  send: boolean
  ids: number[] | null
  focusConfirm: boolean
}

export function idleProspectApprove(): ProspectApproveDecision {
  return {
    confirmingId: null,
    confirmingBulk: false,
    send: false,
    ids: null,
    focusConfirm: false,
  }
}

/** First Approve click asks for confirmation and sends nothing. */
export function requestProspectApprove(id: number): ProspectApproveDecision {
  return {
    confirmingId: id,
    confirmingBulk: false,
    send: false,
    ids: null,
    focusConfirm: true,
  }
}

export function requestProspectBulkApprove(): ProspectApproveDecision {
  return {
    confirmingId: null,
    confirmingBulk: true,
    send: false,
    ids: null,
    focusConfirm: true,
  }
}

/** Cancel leaves the list unchanged and sends nothing. */
export function cancelProspectApprove(): ProspectApproveDecision {
  return idleProspectApprove()
}

export function confirmProspectApprove(ids: number[]): ProspectApproveDecision {
  return {
    confirmingId: null,
    confirmingBulk: false,
    send: true,
    ids,
    focusConfirm: false,
  }
}

export type ProspectDetailApproveDecision = {
  confirming: boolean
  send: boolean
  focusConfirm: boolean
}

export function requestProspectDetailApprove(): ProspectDetailApproveDecision {
  return { confirming: true, send: false, focusConfirm: true }
}

export function cancelProspectDetailApprove(): ProspectDetailApproveDecision {
  return { confirming: false, send: false, focusConfirm: false }
}

export function confirmProspectDetailApprove(): ProspectDetailApproveDecision {
  return { confirming: true, send: true, focusConfirm: false }
}

/** After the confirm control is in the page, move focus to it. */
export async function moveFocusToProspectConfirm(
  afterRender: () => Promise<void>,
  focusConfirm: () => void,
) {
  await afterRender()
  focusConfirm()
}
