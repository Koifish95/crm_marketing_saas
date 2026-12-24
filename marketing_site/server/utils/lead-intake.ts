import type { CallRequestInput } from '../../shared/call-request'
import type { DemoRequestInput } from '../../shared/demo-request'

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

type AttributionCarrier = {
  attribution?: { utm_campaign?: string }
  requestId?: string
}

/**
 * Copy of `STRONG_PITCH` in `sales_template/server/services/lead-screening.ts` (read only here; a unit test
 * fails if the two drift). Sales files any message matching one of these as Spam, and a Spam lead makes every
 * later lead from the same email or phone Spam too. Genuine Website + Sales inquiries use this wording
 * ("website redesign", "more leads", "SEO"), so the forwarder must never send it unmarked.
 */
export const SALES_STRONG_PITCH: ReadonlyArray<readonly [string, RegExp]> = [
  ['receptionist', /\breceptionist\b/i],
  ['answering service', /\banswering service\b/i],
  ['lead generation', /\blead[- ]?gen(eration)?\b/i],
  ['new customers', /\bnew (customers|clients)\b/i],
  ['more leads', /\bmore (leads|customers|clients)\b/i],
  ['backing you', /\bbacking you\b/i],
  ['funding', /\b(funding|working capital|business loans?|line of credit)\b/i],
  ['SEO', /\b(SEO|search engine optimi[sz]ation|rank (higher|first) on google)\b/i],
  ['website redesign', /\bwebsite (re)?design\b/i],
  ['set it up for you', /\bset (it|one|this) up for (free|you)\b/i],
  ['set it up for you', /\bset (it|one|this) up for\b.{0,40}\b(try|test) it\b/i],
  ['appointment setting', /\bappointment setting\b/i],
  ['virtual assistant', /\bvirtual assistants?\b/i],
  ['backlinks', /\b(backlinks?|guest posts?)\b/i],
]

export const PITCH_MARK = '\u00B7'
/** A link in the message makes Sales screen the lead as Suspicious (rule U3): held for the daily digest, never Spam. */
export const HELD_FOR_REVIEW_LINE = `Held for review: some wording that Sales screening reads as a sales pitch is marked with ${PITCH_MARK}. Sent from https://nuxxion.com/#book-call`

export function hasStrongPitch(text: string) {
  return SALES_STRONG_PITCH.some(([, pattern]) => pattern.test(text))
}

function markOnce(match: string) {
  // Break the phrase at its first space or hyphen; a single word gets the mark after its first letter.
  const gap = /[\s-]/.exec(match)
  if (gap) {
    return `${match.slice(0, gap.index)}${PITCH_MARK}${match.slice(gap.index + gap[0].length)}`
  }
  return `${match.slice(0, 1)}${PITCH_MARK}${match.slice(1)}`
}

/**
 * Marks every phrase Sales would read as a strong sales pitch, so the visitor's own words reach staff (one
 * visible mark per phrase, nothing removed or reworded) without filing the request and its sender as Spam.
 */
export function markPitchWording(text: string) {
  let marked = text
  for (let pass = 0; pass < 20 && hasStrongPitch(marked); pass++) {
    for (const [, pattern] of SALES_STRONG_PITCH) {
      marked = marked.replace(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`), markOnce)
    }
  }
  return marked
}

export function campaignTag(input: AttributionCarrier, config: LeadIntakeConfig) {
  return input.attribution?.utm_campaign?.trim() || config.campaign?.trim() || DEFAULT_CAMPAIGN_TAG
}

function withPitchHold(text: string) {
  // Wording Sales files as Spam is marked, and the lead is held as Suspicious so staff still review it:
  // a genuine inquiry is never Spam, and a real pitch sent through this form is not emailed as a Real lead.
  if (hasStrongPitch(text)) {
    return `${HELD_FOR_REVIEW_LINE}\n${markPitchWording(text)}`
  }
  return text
}

function intakePayload(name: string, email: string, phone: string | undefined, message: string): LeadIntakePayload {
  const payload: LeadIntakePayload = {
    name,
    email: email.trim(),
    message,
    source: 'website',
  }
  const trimmedPhone = phone?.trim()
  if (trimmedPhone) {
    payload.phone = trimmedPhone
  }
  return payload
}

/**
 * Maps the call request onto the keyed intake. First and last names are separate on the form and join
 * into the intake's single `name`. Business details and the campaign tag ride in the message, because
 * the keyed intake has no company or campaign field. See `markPitchWording` for Sales spam screening.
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
  return intakePayload(
    `${input.firstName.trim()} ${input.lastName.trim()}`,
    input.email,
    input.phone,
    withPitchHold(lines.join('\n')),
  )
}

/**
 * Maps a Martial Arts demo request onto the same keyed intake. First and last names join into `name`.
 * The academy and campaign ride in the message. The lead is labeled as a demo request.
 */
export function toDemoLeadIntakePayload(input: DemoRequestInput, config: LeadIntakeConfig = {}): LeadIntakePayload {
  const lines = [
    'Martial Arts demo request (nuxxion.com)',
    `Academy: ${input.academy.trim()}`,
    `Campaign: ${campaignTag(input, config)}`,
  ]
  return intakePayload(
    `${input.firstName.trim()} ${input.lastName.trim()}`,
    input.email,
    input.phone,
    withPitchHold(lines.join('\n')),
  )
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

/** Posts a mapped lead to Sales. Never logs or returns the URL or the key. */
export async function forwardLeadPayload(
  payload: LeadIntakePayload,
  requestId: string | undefined,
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
  if (requestId) {
    headers[LEAD_IDEMPOTENCY_HEADER] = `nuxxion-site-${requestId}`
  }
  let response: Response
  try {
    response = await fetchImpl(config.url!.trim(), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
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

/** Posts the call request to Sales. Never logs or returns the URL or the key. */
export async function forwardCallRequest(
  input: CallRequestInput,
  config: LeadIntakeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<ForwardResult> {
  return forwardLeadPayload(toLeadIntakePayload(input, config), input.requestId, config, fetchImpl)
}

/** Posts the demo request through the same intake path as the call request. */
export async function forwardDemoRequest(
  input: DemoRequestInput,
  config: LeadIntakeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<ForwardResult> {
  return forwardLeadPayload(toDemoLeadIntakePayload(input, config), input.requestId, config, fetchImpl)
}
