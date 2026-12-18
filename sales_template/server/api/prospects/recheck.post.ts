import { defineEventHandler } from 'h3'
import { useDb } from '../../database'
import { startEmailRecheck } from '../../services/prospect-runs'
import { throwDomain } from '../../utils/api'
import { requireSalesAccess } from '../../utils/auth'

// Looks set-aside businesses up again (homepage and contact page) for an email address.
export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'MANAGE_SALES')
  try {
    const { run } = await startEmailRecheck(useDb())
    return run
  } catch (error) {
    throwDomain(error)
  }
})
