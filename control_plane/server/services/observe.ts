import type { Database } from '../database'
import { observeRegisteredContainer, observeRegisteredImage, observeRequestedStop, type RuntimeState } from './docker-runtime'
import { latestBackupsByEnvironment, summarizeBackup } from './fleet-backup'
import { combineStatus, probeRegisteredHealth } from './health'
import { adoptEarlierStops, stopsStoredSince } from './operator-stop'
import { environmentHeadline, listRegisteredEnvironments } from './registry'

export async function observeRegisteredEnvironments(db: Database) {
  const rows = await listRegisteredEnvironments(db)
  const backups = await latestBackupsByEnvironment(db)
  const registeredNames = rows.map(row => row.containerName)
  const registeredHealth = rows.map(row => row.healthUrl)
  const views = []
  for (const row of rows.sort((left, right) => left.type.localeCompare(right.type) * -1)) {
    if (row.lifecycleStatus === 'archived') {
      views.push(toEnvironmentView(row, 'missing', false, 'archived', lastBackupFor(row.id, backups), {
        runningImage: null,
        releaseId: row.finalReleaseId || undefined,
        schemaVersion: row.finalSchemaVersion || undefined,
      }))
      continue
    }
    const runtime = await observeRegisteredContainer(row.containerName, registeredNames)
    const health = runtime === 'running' || runtime === 'unknown'
      ? await probeRegisteredHealth(row.healthUrl, registeredHealth)
      : { ok: false as const, error: 'not running' }
    const last = backups.get(row.id)
    const runningImage = runtime === 'running'
      ? await observeRegisteredImage(row.containerName, registeredNames)
      : null
    views.push(toEnvironmentView(row, runtime, health.ok, health.error, last ? summarizeBackup(last) : null, {
      warnings: health.warnings,
      releaseId: health.releaseId,
      schemaVersion: health.schemaVersion,
      runningImage,
    }))
  }
  // Here, so that no page or check ever reports such a stop as an outage, also right after the update.
  return await adoptEarlierStops(db, views, await stopsStoredSince(db), env => observeRequestedStop(env.containerName, registeredNames))
}

export function toEnvironmentView(
  row: Awaited<ReturnType<typeof listRegisteredEnvironments>>[number],
  runtime: RuntimeState,
  healthOk: boolean,
  healthError?: string,
  lastBackup: ReturnType<typeof summarizeBackup> | null = null,
  extras: {
    warnings?: string[]
    releaseId?: string
    schemaVersion?: string
    runningImage?: { imageId: string, imageName: string } | null
  } = {},
) {
  const status = combineStatus(runtime, healthOk)
  return {
    id: row.id,
    status,
    headline: environmentHeadline({
      customerDisplayName: row.customer.displayName,
      type: row.type,
      status,
      productDisplayName: row.productInstance.displayName,
    }),
    customer: row.customer,
    productInstance: row.productInstance,
    node: row.node,
    type: row.type,
    displayName: row.displayName,
    slug: row.slug,
    containerName: row.containerName,
    composeFile: row.composeFile,
    envFileLocal: row.envFileLocal,
    envFileExample: row.envFileExample,
    healthUrl: row.healthUrl,
    accessUrl: row.accessUrl,
    publicHostname: row.publicHostname || null,
    publicOrigin: row.publicHostname ? `https://${row.publicHostname}` : null,
    hostPort: row.hostPort,
    lifecycleStatus: row.lifecycleStatus,
    provisionError: row.provisionError,
    composeProject: row.composeProject,
    expectedImage: row.expectedImage,
    sqliteVolume: row.sqliteVolume,
    assetsVolume: row.assetsVolume,
    isolationMarker: row.isolationMarker,
    runtime,
    healthOk,
    healthError,
    lastBackup,
    healthWarnings: extras.warnings || [],
    releaseId: extras.releaseId || null,
    schemaVersion: extras.schemaVersion || null,
    runningImage: extras.runningImage || null,
    archivedAt: row.archivedAt || null,
    archiveNote: row.archiveNote || null,
    finalBackupId: row.finalBackupId || null,
    finalReleaseId: row.finalReleaseId || null,
    finalSchemaVersion: row.finalSchemaVersion || null,
    finalExpectedImage: row.finalExpectedImage || null,
    formerPublicHostname: row.formerPublicHostname || null,
    dataRemovedAt: row.dataRemovedAt || null,
    operatorStoppedAt: row.operatorStoppedAt || null,
    backupFailedAt: row.backupFailedAt || null,
  }
}

function lastBackupFor(
  environmentId: string,
  backups: Awaited<ReturnType<typeof latestBackupsByEnvironment>>,
) {
  const last = backups.get(environmentId)
  return last ? summarizeBackup(last) : null
}
