import { createError, defineEventHandler, getRouterParam } from 'h3'
import { sourceLeadRequest } from '../../services/public-intake'
import { getOpportunity } from '../../services/sales'
import { useDb } from '../../database'
import { throwDomain } from '../../utils/api'
import { requireSalesAccess } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'VIEW_SALES')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) {
    throw createError({ statusCode: 400, message: 'Invalid opportunity id.' })
  }
  try {
    const opportunity = await getOpportunity(useDb(), id)
    return { ...opportunity, sourceLead: await sourceLeadRequest(useDb(), opportunity.sourceLeadId) }
  } catch (error) {
    throwDomain(error)
  }
})
