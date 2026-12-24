import { defineEventHandler } from 'h3'
import { useDb } from '../../database'
import { prospectSendingHold } from '../../services/prospect-outreach'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'VIEW_SALES')
  return prospectSendingHold(useDb())
})
