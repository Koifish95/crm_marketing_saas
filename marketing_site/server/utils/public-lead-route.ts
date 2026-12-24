import { createError, getRequestIP, readBody, type H3Event } from 'h3'
import type { ZodType } from 'zod'
import { LeadForwardError, leadIntakeEnabled, type ForwardResult, type LeadIntakeConfig } from './lead-intake'
import { allowCallRequest } from './rate-limit'

function intakeFromEvent(event: H3Event): LeadIntakeConfig {
  const config = useRuntimeConfig(event)
  return {
    url: config.leadIntakeUrl,
    key: config.leadIntakeKey,
    campaign: config.leadIntakeCampaign,
  }
}

/**
 * Shared public-form handler: validate, throttle when forwarding is on, then forward with the same
 * settings, idempotency key, and failure behavior for both the call form and the demo form.
 */
export async function handlePublicLeadRequest<T>(
  event: H3Event,
  options: {
    schema: ZodType<T>
    invalidMessage: string
    logTag: string
    forward: (input: T, intake: LeadIntakeConfig) => Promise<ForwardResult>
  },
) {
  const parsed = options.schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: options.invalidMessage })
  }
  const intake = intakeFromEvent(event)
  // Only forwarded requests spend the shared Sales intake quota, so only those are throttled.
  // The forwarded-for address is used because the site runs behind a proxy; the site-wide cap bounds a spoofed one.
  if (leadIntakeEnabled(intake) && !allowCallRequest(getRequestIP(event, { xForwardedFor: true }) || 'unknown')) {
    console.warn(`[${options.logTag}] Rate limit reached; the request was not forwarded.`)
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again later.' })
  }
  try {
    const result = await options.forward(parsed.data, intake)
    if (!result.forwarded) {
      console.info(`[${options.logTag}] Forwarding is off (no lead intake URL or key configured). The request was validated and acknowledged, not sent.`)
    }
  } catch (error) {
    const status = error instanceof LeadForwardError ? error.status : null
    console.error(`[${options.logTag}] Forward to the lead intake failed${status === null ? '' : ` (status ${status})`}.`)
    throw createError({ statusCode: 502, statusMessage: 'The request could not be sent.' })
  }
  return { ok: true }
}
