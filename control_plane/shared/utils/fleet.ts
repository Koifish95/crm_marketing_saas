import { environmentAttention } from './operator-filters'
import { isActiveStatus } from './lifecycle'
import type { OperatorAlertingStatus } from './operator-alerts'

export type CombinedStatus = 'healthy' | 'stopped' | 'missing' | 'unhealthy' | 'unknown'
export type OperatorStatus = CombinedStatus | 'provisioning' | 'failed' | 'decommissioned' | 'archived'
export type OperatorAlert = {
  kind: 'outage' | 'provision' | 'backup' | 'offhost' | 'release' | 'disk' | 'certificate'
  /** Set when customers are already affected or about to be, so the list can make it stand out. */
  severity?: 'critical'
  message: string
  environmentId?: string
}

export type FleetEnvironment = {
  id: string
  status: CombinedStatus
  headline: string
  type: string
  displayName: string
  slug: string
  containerName: string
  composeFile: string
  composeProject?: string
  envFileLocal: string
  envFileExample: string
  healthUrl: string
  accessUrl: string
  publicHostname?: string | null
  publicOrigin?: string | null
  hostPort?: number
  lifecycleStatus?: string
  archivedAt?: string | null
  archiveNote?: string | null
  finalBackupId?: string | null
  finalReleaseId?: string | null
  finalSchemaVersion?: string | null
  finalExpectedImage?: string | null
  formerPublicHostname?: string | null
  dataRemovedAt?: string | null
  operatorStoppedAt?: string | null
  backupFailedAt?: string | null
  provisionError?: string | null
  expectedImage: string
  sqliteVolume: string
  assetsVolume: string
  isolationMarker: string
  runtime: string
  healthOk: boolean
  healthError?: string
  lastBackup?: {
    id: string
    createdAt: string
    bytes: number
    zipPath: string
    offhostPath?: string | null
    offhostCopiedAt?: string | null
  } | null
  healthWarnings?: string[]
  releaseId?: string | null
  schemaVersion?: string | null
  runningImage?: { imageId: string, imageName: string } | null
  customer: {
    id: string
    slug: string
    displayName: string
    timezone: string
    adminEmail: string
    status?: string
  }
  productInstance?: {
    id: string
    productId: string
    displayName: string
    slug: string
    status?: string
  }
  node: {
    id: string
    name: string
    kind: string
    driver: string
  }
}

export type FleetAccount = {
  id: string
  slug: string
  displayName: string
  timezone: string
  adminEmail: string
  industryTemplate?: string
  status?: string
  deactivatedAt?: string | null
  deactivatedNote?: string | null
  reactivatedAt?: string | null
}

export type FleetProductInstance = {
  id: string
  customerId: string
  productId: string
  displayName: string
  slug: string
  status?: string
  deactivatedAt?: string | null
  deactivatedNote?: string | null
  reactivatedAt?: string | null
}

export type FleetHostingNode = {
  id: string
  name: string
  kind: string
  driver: string
}

export type FleetStatusResponse = {
  checkedAt: string
  environments: FleetEnvironment[]
  customers?: FleetAccount[]
  productInstances?: FleetProductInstance[]
  hostingNodes?: FleetHostingNode[]
  alerts?: OperatorAlert[]
  diskWarning?: string | null
  alerting?: OperatorAlertingStatus
}

const STATUS_RANK: Record<CombinedStatus, number> = {
  unhealthy: 5,
  unknown: 4,
  missing: 3,
  stopped: 2,
  healthy: 1,
}

const OPERATOR_RANK: Record<OperatorStatus, number> = {
  failed: 8,
  unhealthy: 7,
  unknown: 6,
  provisioning: 5,
  missing: 4,
  stopped: 3,
  healthy: 2,
  decommissioned: 1,
  archived: 0,
}

export function worstStatus(statuses: readonly CombinedStatus[]): CombinedStatus {
  if (statuses.length === 0) {
    return 'unknown'
  }
  return statuses.reduce((worst, status) => (
    STATUS_RANK[status] > STATUS_RANK[worst] ? status : worst
  ))
}

export function operatorEnvironmentStatus(env: {
  status: CombinedStatus
  lifecycleStatus?: string
}): OperatorStatus {
  if (env.lifecycleStatus === 'archived') {
    return 'archived'
  }
  if (env.lifecycleStatus === 'decommissioned') {
    return 'decommissioned'
  }
  if (env.lifecycleStatus === 'failed') {
    return 'failed'
  }
  if (env.lifecycleStatus === 'provisioning') {
    return 'provisioning'
  }
  return env.status
}

export function worstOperatorStatus(statuses: readonly OperatorStatus[]): OperatorStatus {
  const live = statuses.filter(status => status !== 'decommissioned' && status !== 'archived')
  if (live.length === 0) {
    if (statuses.includes('archived') && statuses.every(status => status === 'archived')) {
      return 'archived'
    }
    return statuses.length === 0 ? 'unknown' : 'decommissioned'
  }
  return live.reduce((worst, status) => (
    OPERATOR_RANK[status] > OPERATOR_RANK[worst] ? status : worst
  ))
}

export function firstProvisionError(environments: readonly { provisionError?: string | null }[]) {
  return environments.map(env => env.provisionError).find(error => Boolean(error)) || ''
}

export function shortProvisionError(error?: string | null, max = 180) {
  if (!error) {
    return ''
  }
  const text = error.replace(/\s+/g, ' ').trim()
  if (text.length <= max) {
    return text
  }
  return `…${text.slice(-max)}`
}

export function needsAttention(env: FleetEnvironment) {
  if (env.lifecycleStatus === 'decommissioned' || env.lifecycleStatus === 'provisioning' || env.lifecycleStatus === 'archived') {
    return false
  }
  if (env.lifecycleStatus === 'failed') {
    return true
  }
  return env.status === 'unhealthy' || env.status === 'unknown' || env.status === 'missing'
}

export function operatorAlerts(
  environments: readonly FleetEnvironment[],
  diskWarning?: string | null,
  extraAlerts: readonly OperatorAlert[] = [],
  now = Date.now(),
): OperatorAlert[] {
  const grouped = new Map<string, FleetEnvironment[]>()
  for (const env of environments) {
    const key = env.productInstance?.id || env.customer.id
    grouped.set(key, [...(grouped.get(key) || []), env])
  }
  const alerts: OperatorAlert[] = []
  const seen = new Set<string>()
  for (const env of environments) {
    const instanceEnvs = grouped.get(env.productInstance?.id || env.customer.id) || [env]
    for (const alert of environmentAttention(env, instanceEnvs, now)) {
      const key = `${alert.kind}:${alert.environmentId}:${alert.message}`
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      alerts.push(alert)
    }
    for (const warning of env.healthWarnings || []) {
      if (/backup failed/i.test(warning)) {
        alerts.push({
          kind: 'backup',
          environmentId: env.id,
          message: `${env.headline}: ${warning}`,
        })
      }
    }
  }
  alerts.push(...extraAlerts)
  if (diskWarning) {
    alerts.push({ kind: 'disk', message: diskWarning })
  }
  return alerts
}

function defaultProductInstance(env: FleetEnvironment) {
  return env.productInstance ?? {
    id: `${env.customer.id}-martial-arts`,
    productId: 'martial-arts',
    displayName: 'Martial Arts',
    slug: 'martial-arts',
  }
}

export function groupProductInstances(
  environments: readonly FleetEnvironment[],
  instances: readonly FleetProductInstance[] = [],
) {
  const byId = new Map<string, FleetProductInstance & { environments: FleetEnvironment[] }>()
  for (const instance of instances) {
    byId.set(instance.id, { ...instance, environments: [] })
  }
  for (const env of environments) {
    const productInstance = defaultProductInstance(env)
    const existing = byId.get(productInstance.id)
    if (existing) {
      existing.environments.push(env)
      continue
    }
    byId.set(productInstance.id, {
      ...productInstance,
      customerId: env.customer.id,
      environments: [env],
    })
  }
  return [...byId.values()]
    .map(instance => ({
      ...instance,
      environmentCount: instance.environments.length,
      prod: instance.environments.find(env => env.type === 'PROD') ?? null,
      dev: instance.environments.find(env => env.type === 'DEV') ?? null,
      overall: worstOperatorStatus(instance.environments.map(operatorEnvironmentStatus)),
      provisionError: firstProvisionError(instance.environments),
    }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName))
}

export function groupCustomers(
  environments: readonly FleetEnvironment[],
  accounts: readonly FleetAccount[] = [],
  instances: readonly FleetProductInstance[] = [],
) {
  const byId = new Map<string, {
    id: string
    slug: string
    displayName: string
    timezone: string
    adminEmail: string
    status?: string
    deactivatedAt?: string | null
    deactivatedNote?: string | null
    reactivatedAt?: string | null
    environments: FleetEnvironment[]
  }>()
  for (const account of accounts) {
    byId.set(account.id, {
      id: account.id,
      slug: account.slug,
      displayName: account.displayName,
      timezone: account.timezone,
      adminEmail: account.adminEmail,
      status: account.status,
      deactivatedAt: account.deactivatedAt,
      deactivatedNote: account.deactivatedNote,
      reactivatedAt: account.reactivatedAt,
      environments: [],
    })
  }
  for (const env of environments) {
    const existing = byId.get(env.customer.id)
    if (existing) {
      existing.environments.push(env)
      continue
    }
    byId.set(env.customer.id, {
      ...env.customer,
      environments: [env],
    })
  }
  const groupedInstances = groupProductInstances(environments, instances)
  return [...byId.values()]
    .map((customer) => {
      const customerInstances = groupedInstances.filter(instance => instance.customerId === customer.id)
      return {
        ...customer,
        instances: customerInstances,
        instanceCount: customerInstances.length,
        environmentCount: customer.environments.length,
        prod: customer.environments.find(env => env.type === 'PROD') ?? null,
        dev: customer.environments.find(env => env.slug === `${customer.slug}-dev`)
          ?? customer.environments.find(env => env.type === 'DEV') ?? null,
        overall: customer.environments.length === 0
          ? 'unknown' as const
          : worstOperatorStatus(customer.environments.map(operatorEnvironmentStatus)),
      }
    })
    .sort((left, right) => left.displayName.localeCompare(right.displayName))
}

export function groupNodes(
  environments: readonly FleetEnvironment[],
  registeredNodes: readonly FleetHostingNode[] = [],
) {
  const byId = new Map<string, {
    id: string
    name: string
    kind: string
    driver: string
    environments: FleetEnvironment[]
  }>()
  for (const node of registeredNodes) {
    byId.set(node.id, {
      ...node,
      environments: [],
    })
  }
  for (const env of environments) {
    const existing = byId.get(env.node.id)
    if (existing) {
      existing.environments.push(env)
      continue
    }
    byId.set(env.node.id, {
      ...env.node,
      environments: [env],
    })
  }
  return [...byId.values()]
    .map(node => ({
      ...node,
      environmentCount: node.environments.length,
      overall: worstOperatorStatus(node.environments.map(operatorEnvironmentStatus)),
    }))
    .sort((left, right) => left.name.localeCompare(right.name))
}

export function summarizeFleet(
  environments: readonly FleetEnvironment[],
  accounts: readonly FleetAccount[] = [],
  instances: readonly FleetProductInstance[] = [],
  registeredNodes: readonly FleetHostingNode[] = [],
) {
  const customers = groupCustomers(environments, accounts, instances)
  const nodes = groupNodes(environments, registeredNodes)
  const byStatus = (status: CombinedStatus) => environments.filter(env => env.status === status).length
  return {
    customerCount: customers.length,
    environmentCount: environments.length,
    prodCount: environments.filter(env => env.type === 'PROD').length,
    devCount: environments.filter(env => env.type === 'DEV').length,
    nonProdCount: environments.filter(env => env.type !== 'PROD').length,
    healthyCount: byStatus('healthy'),
    unhealthyCount: byStatus('unhealthy'),
    stoppedCount: byStatus('stopped'),
    missingCount: byStatus('missing'),
    unknownCount: byStatus('unknown'),
    runningCount: environments.filter(env => env.runtime === 'running').length,
    failedCount: environments.filter(env => env.lifecycleStatus === 'failed').length,
    provisioningCount: environments.filter(env => env.lifecycleStatus === 'provisioning').length,
    decommissionedCount: environments.filter(env => env.lifecycleStatus === 'decommissioned').length,
    archivedCount: environments.filter(env => env.lifecycleStatus === 'archived').length,
    activeCustomerCount: customers.filter(row => (row.status || 'active') !== 'inactive').length,
    inactiveCustomerCount: customers.filter(row => row.status === 'inactive').length,
    activeInstanceCount: instances.filter(row => (row.status || 'active') !== 'inactive').length,
    nodeCount: nodes.length,
    needsAttention: environments.filter(needsAttention),
    customers,
    nodes,
  }
}

export function filterByQuery<T>(rows: readonly T[], query: string, text: (row: T) => string) {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return [...rows]
  }
  return rows.filter(row => text(row).toLowerCase().includes(needle))
}

export function filterEnvironments(
  environments: readonly FleetEnvironment[],
  query: string,
  typeFilter = '',
) {
  const typed = typeFilter
    ? environments.filter(env => env.type === typeFilter)
    : environments
  return filterByQuery(
    typed,
    query,
    env => `${env.customer.displayName} ${env.productInstance?.displayName || ''} ${env.slug} ${env.type} ${env.node.name}`,
  )
}

export function findById<T extends { id: string }>(rows: readonly T[], id: string) {
  return rows.find(row => row.id === id) ?? null
}

export function isBlockedLifecycle(lifecycleStatus?: string) {
  return lifecycleStatus === 'decommissioned'
    || lifecycleStatus === 'provisioning'
    || lifecycleStatus === 'failed'
    || lifecycleStatus === 'archived'
}

export function isStartableEnvironment(env: {
  status: CombinedStatus
  lifecycleStatus?: string
  customer?: { status?: string }
  productInstance?: { status?: string }
}) {
  if (isBlockedLifecycle(env.lifecycleStatus)) {
    return false
  }
  if (!isActiveStatus(env.customer?.status) || !isActiveStatus(env.productInstance?.status)) {
    return false
  }
  return env.status === 'stopped'
}

export function isStoppableEnvironment(env: { status: CombinedStatus, runtime?: string, lifecycleStatus?: string }) {
  if (env.lifecycleStatus === 'decommissioned' || env.lifecycleStatus === 'archived') {
    return false
  }
  if (env.runtime === 'running') {
    return true
  }
  return env.status === 'healthy' || env.status === 'unhealthy'
}

export type BulkLifecycleScope = 'selected' | 'all'
export type BulkLifecycleOutcome = 'ok' | 'skipped' | 'failed'
export type BulkLifecyclePlanItem = {
  id: string
  slug: string
  outcome: 'run' | BulkLifecycleOutcome
  message: string
}

export function planBulkLifecycle(input: {
  action: 'start' | 'stop'
  scope: BulkLifecycleScope
  ids?: readonly string[]
  environments: readonly FleetEnvironment[]
}): BulkLifecyclePlanItem[] {
  const eligible = input.action === 'start' ? isStartableEnvironment : isStoppableEnvironment
  const verb = input.action === 'start' ? 'start' : 'stop'
  if (input.scope === 'all') {
    return input.environments
      .filter(env => eligible(env))
      .map(env => ({ id: env.id, slug: env.slug, outcome: 'run' as const, message: '' }))
  }
  const planned: BulkLifecyclePlanItem[] = []
  for (const id of [...new Set(input.ids || [])]) {
    const env = findById(input.environments, id)
    if (!env) {
      planned.push({ id, slug: id, outcome: 'failed', message: 'Environment not registered.' })
      continue
    }
    if (env.lifecycleStatus === 'decommissioned' || env.lifecycleStatus === 'archived') {
      planned.push({
        id,
        slug: env.slug,
        outcome: 'failed',
        message: env.lifecycleStatus === 'archived'
          ? `Archived environments cannot be ${verb === 'start' ? 'started' : 'stopped'}.`
          : `Decommissioned environments cannot be ${verb === 'start' ? 'started' : 'stopped'}.`,
      })
      continue
    }
    if (!eligible(env)) {
      planned.push({ id, slug: env.slug, outcome: 'skipped', message: `Not eligible to ${verb}.` })
      continue
    }
    planned.push({ id, slug: env.slug, outcome: 'run', message: '' })
  }
  return planned
}

export function toggleVisibleSelection(
  selected: readonly string[],
  visibleIds: readonly string[],
  checked: boolean,
) {
  const visible = new Set(visibleIds)
  if (checked) {
    return [...new Set([...selected, ...visibleIds])]
  }
  return selected.filter(id => !visible.has(id))
}

export function allVisibleSelected(selected: readonly string[], visibleIds: readonly string[]) {
  return visibleIds.length > 0 && visibleIds.every(id => selected.includes(id))
}

export function formatBulkNotice(
  action: 'start' | 'stop',
  results: readonly { outcome: string, slug?: string, id?: string, message?: string }[],
) {
  const verb = action === 'start' ? 'started' : 'stopped'
  const ok = results.filter(row => row.outcome === 'ok').length
  const skipped = results.filter(row => row.outcome === 'skipped').length
  const failed = results.filter(row => row.outcome === 'failed')
  const first = failed[0]
  const detail = first ? ` — ${first.slug || first.id}: ${first.message || 'failed'}` : ''
  return `${ok} ${verb}, ${skipped} skipped, ${failed.length} failed${detail}`
}

export const FLEET_STATUS_KEY = 'fleet-status'
export const FLEET_HEALTH_POLL_MS = 3000
export const FLEET_HEALTH_POLL_ATTEMPTS = 20
export const FLEET_PROVISION_POLL_MS = 4000
export const FLEET_PROVISION_POLL_ATTEMPTS = 180

export function shouldReuseFleetStatusCache(cause?: string) {
  return cause === 'initial'
}

export function fleetStatusCachedData(
  key: string,
  payload: Record<string, unknown> | undefined,
  staticData?: Record<string, unknown>,
) {
  return payload?.[key] ?? staticData?.[key]
}

export async function pollFleetUntilHealthy(input: {
  isHealthy: () => boolean
  refresh: () => Promise<void>
  sleep?: (ms: number) => Promise<void>
  attempts?: number
  delayMs?: number
}) {
  if (input.isHealthy()) {
    return 'healthy' as const
  }
  const attempts = input.attempts ?? FLEET_HEALTH_POLL_ATTEMPTS
  const delayMs = input.delayMs ?? FLEET_HEALTH_POLL_MS
  const sleep = input.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await sleep(delayMs)
    await input.refresh()
    if (input.isHealthy()) {
      return 'healthy' as const
    }
  }
  return 'timeout' as const
}
