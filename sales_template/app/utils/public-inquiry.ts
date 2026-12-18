/**
 * Public inquiry helpers for /inquire and /t/{token}.
 * Token strings stay in the URL and API path; they are never shown on the page.
 */

export type PublicInquiryField = {
  id: string
  label: string
  required: boolean
  order: number
  helpText: string
}

export type PublicInquiryPresentation = {
  enabled: boolean
  introText: string
  helpText: string
  submitLabel: string
  thankYouText: string
  unavailableText: string
  honeypotField: string
  fields: PublicInquiryField[]
}

export type PublicInquiryView
  = 'loading'
    | 'invalid-link'
    | 'load-error'
    | 'unavailable'
    | 'submitted'
    | 'form'

export const PUBLIC_INQUIRY_INVALID_LINK = 'That link is not available.'
export const PUBLIC_INQUIRY_LOAD_ERROR = 'Could not load the inquiry form.'
export const PUBLIC_INQUIRY_SUBMIT_ERROR = 'Could not submit that inquiry.'
export const PUBLIC_INQUIRY_EMAIL_INVALID = 'Enter a valid email address.'

/**
 * Same constraint the browser applied to type="email" before the form used novalidate.
 * HTML email values need a local part and a domain; a TLD is not required.
 */
const PUBLIC_INQUIRY_EMAIL_PATTERN = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/

export function publicInquiryEmailLooksValid(value: string): boolean {
  return PUBLIC_INQUIRY_EMAIL_PATTERN.test(value.trim())
}

export function publicInquiryFieldType(id: string): 'email' | 'tel' | 'text' {
  if (id === 'email') {
    return 'email'
  }
  if (id === 'phone') {
    return 'tel'
  }
  return 'text'
}

export function publicInquiryAutocomplete(id: string): string {
  if (id === 'firstName') {
    return 'given-name'
  }
  if (id === 'lastName') {
    return 'family-name'
  }
  if (id === 'email') {
    return 'email'
  }
  if (id === 'phone') {
    return 'tel'
  }
  if (id === 'companyName') {
    return 'organization'
  }
  return 'off'
}

export function publicInquiryLoadPath(token?: string | null): string {
  const trimmed = token?.trim()
  if (!trimmed) {
    return '/api/public/intake'
  }
  return `/api/public/tracking/${encodeURIComponent(trimmed)}`
}

export function publicInquiryErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') {
    return null
  }
  const record = error as { statusCode?: unknown, status?: unknown }
  if (typeof record.statusCode === 'number') {
    return record.statusCode
  }
  if (typeof record.status === 'number') {
    return record.status
  }
  return null
}

export function publicInquiryViewState(input: {
  token?: string | null
  pending: boolean
  hasIntake: boolean
  loadError: unknown
  submitted: boolean
  enabled?: boolean
}): PublicInquiryView {
  if (input.pending && !input.hasIntake) {
    return 'loading'
  }
  if (input.loadError) {
    // Unknown, inactive, and other token failures share one public message.
    if (input.token?.trim()) {
      return 'invalid-link'
    }
    return 'load-error'
  }
  if (!input.hasIntake) {
    return input.token?.trim() ? 'invalid-link' : 'load-error'
  }
  if (input.submitted) {
    return 'submitted'
  }
  if (input.enabled === false) {
    return 'unavailable'
  }
  return 'form'
}

export function publicInquiryStatusMessage(view: PublicInquiryView, intake?: Pick<PublicInquiryPresentation, 'unavailableText' | 'thankYouText'> | null, thankYou?: string): string {
  if (view === 'invalid-link') {
    return PUBLIC_INQUIRY_INVALID_LINK
  }
  if (view === 'load-error') {
    return PUBLIC_INQUIRY_LOAD_ERROR
  }
  if (view === 'unavailable') {
    return intake?.unavailableText || 'This inquiry form is not accepting submissions right now.'
  }
  if (view === 'submitted') {
    return thankYou || intake?.thankYouText || ''
  }
  if (view === 'loading') {
    return 'Loading the inquiry form'
  }
  return ''
}

export function validatePublicInquiry(
  fields: PublicInquiryField[],
  values: Record<string, string | undefined>,
): { ok: true } | { ok: false, errors: Record<string, string>, formError: string } {
  const errors: Record<string, string> = {}
  let missingRequired = false
  for (const field of fields) {
    const value = values[field.id]?.trim() ?? ''
    if (field.required && !value) {
      errors[field.id] = `${field.label} is required.`
      missingRequired = true
      continue
    }
    if (field.id === 'email' && value && !publicInquiryEmailLooksValid(value)) {
      errors[field.id] = PUBLIC_INQUIRY_EMAIL_INVALID
    }
  }
  if (Object.keys(errors).length) {
    return {
      ok: false,
      errors,
      formError: missingRequired ? 'Please complete the required fields.' : PUBLIC_INQUIRY_EMAIL_INVALID,
    }
  }
  return { ok: true }
}

export function publicInquirySubmitBody(input: {
  token?: string | null
  idempotencyKey: string
  honeypot: string
  values: Record<string, string | undefined>
}) {
  return {
    token: input.token?.trim() || undefined,
    idempotencyKey: input.idempotencyKey,
    website: input.honeypot,
    firstName: input.values.firstName,
    lastName: input.values.lastName,
    email: input.values.email,
    phone: input.values.phone,
    companyName: input.values.companyName,
    message: input.values.message,
  }
}

/** Visible copy must never include the tracking token or a campaign name from a fixture. */
export function publicInquiryVisibleCopyLeaksSecret(visible: string, secret: string): boolean {
  const needle = secret.trim()
  if (!needle) {
    return false
  }
  return visible.includes(needle)
}
