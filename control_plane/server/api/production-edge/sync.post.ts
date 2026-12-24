import { useDb } from '../../database'
import { applyProductionEdge } from '../../services/production-edge-sync'
import { listRegisteredEnvironments } from '../../services/registry'
import { localHostingNodeSpec } from '../../services/hosting-node'

export default defineEventHandler(async () => {
  try {
    const spec = localHostingNodeSpec()
    const edge = applyProductionEdge(await listRegisteredEnvironments(useDb()), {
      kind: spec.kind,
    })
    return {
      edge,
      checkedAt: new Date().toISOString(),
    }
  } catch (error) {
    throw createError({
      statusCode: 500,
      statusMessage: error instanceof Error ? error.message : 'Production edge sync failed.',
    })
  }
})
