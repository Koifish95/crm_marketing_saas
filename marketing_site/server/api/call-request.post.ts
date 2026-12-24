import { createError, defineEventHandler, getRequestIP, readBody } from 'h3'
import { callRequestSchema } from '~~/shared/call-request'
import { LeadForwardError, forwardCallRequest, leadIntakeEnabled } from '../utils/lead-intake'
import { allowCallRequest } from '../utils/rate-limit'

export default defineEventHandler(async (event) => {
  const parsed = callRequestSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Check the call request fields.' })
  }
  const config = useRuntimeConfig(event)
  const intake = {
    url: config.leadIntakeUrl,
    key: config.leadIntakeKey,
    campaign: config.leadIntakeCampaign,
  }
  // Only forwarded requests spend the shared Sales intake quota, so only those are throttled.
  // The forwarded-for address is used because the site runs behind a proxy; the site-wide cap bounds a spoofed one.
  if (leadIntakeEnabled(intake) && !allowCallRequest(getRequestIP(event, { xForwardedFor: true }) || 'unknown')) {
    console.warn('[call-request] Rate limit reached; the request was not forwarded.')
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again later.' })
  }
  try {
    const result = await forwardCallRequest(parsed.data, intake)
    if (!result.forwarded) {
      console.info('[call-request] Forwarding is off (no lead intake URL or key configured). The request was validated and acknowledged, not sent.')
    }
  } catch (error) {
    const status = error instanceof LeadForwardError ? error.status : null
    console.error(`[call-request] Forward to the lead intake failed${status === null ? '' : ` (status ${status})`}.`)
    throw createError({ statusCode: 502, statusMessage: 'The request could not be sent.' })
  }
  return { ok: true }
})
