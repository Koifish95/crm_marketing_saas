import { createError, defineEventHandler, readBody } from 'h3'
import { patchLeadScreeningSettingsSchema } from '../../../shared/schemas/sales'
import { alertDelivery, validTimeZone, writeLeadScreeningSettings } from '../../services/lead-screening'
import { useDb } from '../../database'
import { throwDomain } from '../../utils/api'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireSalesAccess(event, 'MANAGE_SALES')
  const parsed = patchLeadScreeningSettingsSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: parsed.error.issues[0]?.message || 'Invalid screening settings.' })
  }
  if (parsed.data.digestTimeZone !== undefined && !validTimeZone(parsed.data.digestTimeZone)) {
    throw createError({ statusCode: 400, message: 'Unknown time zone.' })
  }
  try {
    const settings = await writeLeadScreeningSettings(useDb(), parsed.data, user.id)
    return { ...settings, delivery: alertDelivery(settings) }
  } catch (error) {
    throwDomain(error)
  }
})
