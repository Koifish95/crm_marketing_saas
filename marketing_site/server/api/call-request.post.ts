import { createError, defineEventHandler, readBody } from 'h3'
import { callRequestSchema } from '~~/shared/call-request'
import { LeadForwardError, forwardCallRequest } from '../utils/lead-intake'

export default defineEventHandler(async (event) => {
  const parsed = callRequestSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Check the call request fields.' })
  }
  const config = useRuntimeConfig(event)
  try {
    const result = await forwardCallRequest(parsed.data, {
      url: config.leadIntakeUrl,
      key: config.leadIntakeKey,
      campaign: config.leadIntakeCampaign,
    })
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
