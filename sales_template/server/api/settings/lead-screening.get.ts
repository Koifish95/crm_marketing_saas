import { defineEventHandler } from 'h3'
import { readLeadScreeningSettings } from '../../services/lead-screening'
import { useDb } from '../../database'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'VIEW_SALES')
  return readLeadScreeningSettings(useDb())
})
