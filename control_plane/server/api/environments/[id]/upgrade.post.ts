import { z } from 'zod'
import { useDb } from '../../../database'
import { trackEnvironmentOperation } from '../../../services/environment-operations'
import { FleetBackupError, upgradeRegisteredEnvironment } from '../../../services/fleet-backup'
import { clearOperatorStop } from '../../../services/operator-stop'

const Body = z.object({
  expectedImage: z.string().optional(),
})

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Environment id required.' })
  }
  const parsed = Body.safeParse(await readBody(event).catch(() => ({})))
  try {
    const result = await trackEnvironmentOperation(id, () => upgradeRegisteredEnvironment(useDb(), id, parsed.success ? parsed.data.expectedImage : undefined))
    await clearOperatorStop(useDb(), id)
    return result
  } catch (error) {
    if (error instanceof FleetBackupError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.message })
    }
    throw createError({
      statusCode: 500,
      statusMessage: error instanceof Error ? error.message : 'Upgrade failed.',
    })
  }
})
