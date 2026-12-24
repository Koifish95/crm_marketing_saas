import { isLoopbackOnlyRequest } from '../../../shared/utils/loopback'
import { useDb } from '../../database'
import { applyProductionEdge } from '../../services/production-edge-sync'
import { listRegisteredEnvironments } from '../../services/registry'
import { localHostingNodeSpec } from '../../services/hosting-node'

export default defineEventHandler(async (event) => {
  const socket = event.node.req.socket
  const forwardedFor = getHeader(event, 'x-forwarded-for')
  const realIp = getHeader(event, 'x-real-ip')
  if (!isLoopbackOnlyRequest({
    socket,
    remoteAddress: socket?.remoteAddress,
    forwardedFor,
    realIp,
  })) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Production edge sync is loopback-only.',
      message: 'Production edge sync is loopback-only.',
    })
  }

  try {
    const spec = localHostingNodeSpec()
    const edge = applyProductionEdge(await listRegisteredEnvironments(useDb()), {
      kind: spec.kind,
    })
    if (!edge.written || !edge.reloaded) {
      throw createError({
        statusCode: 500,
        statusMessage: edge.reason || 'Production edge sync failed.',
        data: { edge, checkedAt: new Date().toISOString() },
      })
    }
    const failed = edge.hostnames.filter(item => item.certificate.status === 'failed')
    if (failed.length > 0) {
      throw createError({
        statusCode: 500,
        statusMessage: `Certificate setup failed for ${failed.map(item => item.hostname).join(', ')}.`,
        data: { edge, checkedAt: new Date().toISOString() },
      })
    }
    return {
      edge,
      checkedAt: new Date().toISOString(),
    }
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) {
      throw error
    }
    throw createError({
      statusCode: 500,
      statusMessage: error instanceof Error ? error.message : 'Production edge sync failed.',
    })
  }
})
