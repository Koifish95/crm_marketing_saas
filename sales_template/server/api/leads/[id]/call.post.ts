import { createError, defineEventHandler, getRouterParam, readBody } from 'h3'
import { leadCallSchema } from '../../../../shared/schemas/sales'
import { recordLeadCall } from '../../../services/sales'
import { useDb } from '../../../database'
import { throwDomain } from '../../../utils/api'
import { requireSalesAccess } from '../../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireSalesAccess(event, 'MANAGE_SALES')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) {
    throw createError({ statusCode: 400, message: 'Invalid lead id.' })
  }
  const parsed = leadCallSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: 'Choose Reached them, Left a message, or No answer.' })
  }
  try {
    return await recordLeadCall(useDb(), id, parsed.data.outcome, user.id)
  } catch (error) {
    throwDomain(error)
  }
})
