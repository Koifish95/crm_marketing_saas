import type { CallRequestInput } from '../../shared/call-request'

/** Header names of the Sales keyed public lead intake (`sales_template/server/api/public/lead-intake.post.ts`). */
export const LEAD_INTAKE_KEY_HEADER = 'X-Intake-Key'
export const LEAD_IDEMPOTENCY_HEADER = 'Idempotency-Key'
export const DEFAULT_CAMPAIGN_TAG = 'nuxxion-site'

export interface LeadIntakeConfig {
  url?: string
  key?: string
  campaign?: string
}

/** Body accepted by the Sales keyed intake. It has no `website` field: that name is a honeypot in Sales. */
export interface LeadIntakePayload {
  name: string
  email: string
  phone?: string
  message: string
  source: 'website'
}

export function campaignTag(input: CallRequestInput, config: LeadIntakeConfig) {
  return input.attribution?.utm_campaign?.trim() || config.campaign?.trim() || DEFAULT_CAMPAIGN_TAG
}

/**
 * Maps the call request onto the keyed intake. First and last names are separate on the form and join
 * into the intake's single `name`. Business details and the campaign tag ride in the message, because
 * the keyed intake has no company or campaign field.
 */
export function toLeadIntakePayload(input: CallRequestInput, config: LeadIntakeConfig = {}): LeadIntakePayload {
  const lines = [
    'Book a 15-minute call (nuxxion.com)',
    `Business: ${input.businessName.trim()}`,
    `Type of business: ${input.businessType.trim()}`,
    `Campaign: ${campaignTag(input, config)}`,
  ]
  const message = input.message?.trim()
  if (message) {
    lines.push('', message)
  }
  const payload: LeadIntakePayload = {
    name: `${input.firstName.trim()} ${input.lastName.trim()}`,
    email: input.email.trim(),
    message: lines.join('\n'),
    source: 'website',
  }
  const phone = input.phone?.trim()
  if (phone) {
    payload.phone = phone
  }
  return payload
}

export function leadIntakeEnabled(config: LeadIntakeConfig) {
  return Boolean(config.url?.trim() && config.key?.trim())
}

export type ForwardResult = { forwarded: true } | { forwarded: false, reason: 'off' }

export class LeadForwardError extends Error {
  constructor(public readonly status: number | null) {
    super(status === null ? 'Lead intake could not be reached.' : `Lead intake returned ${status}.`)
    this.name = 'LeadForwardError'
  }
}

/** Posts the request to Sales. Never logs or returns the URL or the key. */
export async function forwardCallRequest(
  input: CallRequestInput,
  config: LeadIntakeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<ForwardResult> {
  if (!leadIntakeEnabled(config)) {
    return { forwarded: false, reason: 'off' }
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    [LEAD_INTAKE_KEY_HEADER]: config.key!.trim(),
  }
  if (input.requestId) {
    headers[LEAD_IDEMPOTENCY_HEADER] = `nuxxion-site-${input.requestId}`
  }
  let response: Response
  try {
    response = await fetchImpl(config.url!.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify(toLeadIntakePayload(input, config)),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new LeadForwardError(null)
  }
  if (!response.ok) {
    throw new LeadForwardError(response.status)
  }
  return { forwarded: true }
}
