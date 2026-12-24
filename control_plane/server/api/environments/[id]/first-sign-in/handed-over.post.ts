import { useDb } from '../../../../database'
import { FirstSignInError, markFirstSignInHandedOver } from '../../../../services/first-sign-in'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Environment id required.' })
  }
  setResponseHeader(event, 'Cache-Control', 'no-store')
  try {
    return await markFirstSignInHandedOver(useDb(), id)
  } catch (error) {
    if (error instanceof FirstSignInError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    throw createError({ statusCode: 500, statusMessage: 'First sign-in request failed.' })
  }
})
