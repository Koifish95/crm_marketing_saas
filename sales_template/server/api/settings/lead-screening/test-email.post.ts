import { createError, defineEventHandler, readBody } from 'h3'
import { buildTestEmail, sendNotifyEmail } from '../../../services/lead-notify'
import { leadNotifyConfigForDb } from '../../../services/lead-screening'
import { testLeadEmailSchema } from '../../../../shared/schemas/sales'
import { useDb } from '../../../database'
import { requireSalesAccess } from '../../../utils/auth'

/**
 * Sends a short test email, one per address, so staff can check delivery address by address.
 * With no `to`, every current recipient gets one. A test only goes to addresses that already
 * receive lead emails, so this cannot be used to email anyone else.
 */
export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'MANAGE_SALES')
  const parsed = testLeadEmailSchema.safeParse(await readBody(event).catch(() => ({})) ?? {})
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: 'Choose saved addresses to test.' })
  }
  const config = await leadNotifyConfigForDb(useDb())
  if (!config) {
    return { results: [] as Array<{ to: string, sent: boolean, reason?: string }>, reason: 'not_configured' }
  }
  const wanted = parsed.data.to?.length ? parsed.data.to : config.to
  const unknown = wanted.filter(address => !config.to.includes(address))
  if (unknown.length) {
    throw createError({ statusCode: 400, message: `Save ${unknown.join(', ')} to the list before testing it.` })
  }
  const results = []
  for (const address of wanted) {
    const single = { ...config, to: [address] }
    results.push({ to: address, ...(await sendNotifyEmail(buildTestEmail(single), `test email to ${address}`, single)) })
  }
  return { results }
})
