import { createError, defineEventHandler, readBody } from 'h3'
import { setLeadScreeningSchema } from '../../../../shared/schemas/sales'
import { setLeadScreening } from '../../../services/lead-screening'
import { useDb } from '../../../database'
import { throwDomain } from '../../../utils/api'
import { requireSalesAccess } from '../../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireSalesAccess(event, 'MANAGE_SALES')
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id < 1) {
    throw createError({ statusCode: 400, message: 'Invalid lead id.' })
  }
  const parsed = setLeadScreeningSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: 'Choose Real, Suspicious, or Spam.' })
  }
  try {
    return await setLeadScreening(useDb(), id, parsed.data.tier, user.id)
  } catch (error) {
    throwDomain(error)
  }
})
