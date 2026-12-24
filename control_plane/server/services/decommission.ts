import type { Database } from '../database'
import { decommissionRegisteredEnvironment } from './docker-relaunch'
import { generateProductionEdgeFilesFromRegistry } from './production-edge-sync'
import { readMarketingSiteEdge } from './marketing-site-edge'
import { recordOperatorEvent } from './operator-events'
import { setLifecycleStatus } from './provision-runtime'
import { getRegisteredEnvironment, listRegisteredEnvironments } from './registry'

export class DecommissionError extends Error {
  statusCode: number

  constructor(message: string, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

export async function decommissionEnvironment(db: Database, id: string, filesRoot?: string) {
  const row = await getRegisteredEnvironment(db, id)
  if (!row) {
    throw new DecommissionError('Environment not registered.', 404)
  }
  if (row.lifecycleStatus === 'archived') {
    throw new DecommissionError('Archived environments cannot be decommissioned.', 409)
  }
  if (row.lifecycleStatus === 'decommissioned') {
    return { id: row.id, slug: row.slug, lifecycleStatus: 'decommissioned' as const, args: [] as string[] }
  }
  const result = decommissionRegisteredEnvironment({
    slug: row.slug,
    composeFile: row.composeFile,
    envFileLocal: row.envFileLocal,
    envFileExample: row.envFileExample,
    composeProject: row.composeProject,
    filesRoot,
    productInstance: row.productInstance,
  })
  await setLifecycleStatus(db, row.id, 'decommissioned')
  await recordOperatorEvent(db, {
    action: 'environment.decommission',
    summary: `Decommissioned ${row.slug}. Volumes were left in place.`,
    customerId: row.customer.id,
    productInstanceId: row.productInstance.id,
    environmentId: row.id,
  })
  const remaining = await listRegisteredEnvironments(db)
  if (row.publicHostname || remaining.some(item => item.publicHostname) || process.env.EDGE_ROOT || readMarketingSiteEdge()) {
    generateProductionEdgeFilesFromRegistry(remaining, {
      kind: row.node.kind === 'vps' ? 'vps' : 'laptop',
    })
  }
  return {
    id: row.id,
    slug: row.slug,
    lifecycleStatus: 'decommissioned' as const,
    args: result.args,
  }
}

export async function decommissionCustomer(db: Database, customerId: string, filesRoot?: string) {
  const rows = (await listRegisteredEnvironments(db)).filter(row => row.customer.id === customerId)
  if (rows.length === 0) {
    return { customerId, environments: [] }
  }
  const environments = []
  for (const row of rows) {
    if (row.lifecycleStatus === 'archived') {
      continue
    }
    environments.push(await decommissionEnvironment(db, row.id, filesRoot))
  }
  return { customerId, environments }
}
