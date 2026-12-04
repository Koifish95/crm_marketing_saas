import { defineEventHandler } from 'h3'
import { alertDelivery, readLeadScreeningSettings } from '../../services/lead-screening'
import { useDb } from '../../database'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'MANAGE_SALES')
  const settings = await readLeadScreeningSettings(useDb())
  return { ...settings, delivery: alertDelivery(settings) }
})
