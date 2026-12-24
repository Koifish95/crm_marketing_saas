import { z } from 'zod'
import { useDb } from '../../../database'
import { trackEnvironmentOperation } from '../../../services/environment-operations'
import { FleetBackupError, rollbackRegisteredEnvironment } from '../../../services/fleet-backup'
import { clearOperatorStop } from '../../../services/operator-stop'

const Body = z.object({
  confirm: z.boolean(),
  backupId: z.string(),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Environment id required.' })
  }
  const parsed = Body.safeParse(await readBody(event).catch(() => ({})))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Confirm and backupId are required to roll back.' })
  }
  try {
    const result = await trackEnvironmentOperation(id, () => rollbackRegisteredEnvironment(useDb(), id, parsed.data.confirm, parsed.data.backupId))
    await clearOperatorStop(useDb(), id)
    return result
  } catch (error) {
    if (error instanceof FleetBackupError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    throw createError({
      statusCode: 500,
      statusMessage: error instanceof Error ? error.message : 'Rollback failed.',
    })
  }
})
