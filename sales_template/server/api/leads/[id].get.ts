import { createError, defineEventHandler } from 'h3'
import { leadWebsiteMessage } from '../../services/public-intake'
import { getLeadDetail } from '../../services/sales'
import { useDb } from '../../database'
import { throwDomain } from '../../utils/api'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'VIEW_SALES')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) {
    throw createError({ statusCode: 400, message: 'Invalid lead id.' })
  }
  try {
    const lead = await getLeadDetail(useDb(), id)
    return { ...lead, websiteMessage: await leadWebsiteMessage(useDb(), id) }
  } catch (error) {
    throwDomain(error)
  }
})
