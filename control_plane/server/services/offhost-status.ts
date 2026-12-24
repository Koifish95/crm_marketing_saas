import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { localHostingNodeSpec } from './hosting-node'
import type { FleetEnvironment, OperatorAlert } from '../../shared/utils/fleet'

/** The job runs every 24 hours; two more hours cover a slow upload. */
export const OFFHOST_STALE_MS = 26 * 60 * 60 * 1000
/** Written by deploy/hosting-node/offhost-backup.sh: `<time> OK <remote>` or `<time> <CODE> <detail>`. */
export const OFFHOST_STATUS_FILE = 'offhost-status.txt'

/** Plain words per code. The detail after the code can hold paths and is never shown. */
const FAILURES: Record<string, string> = {
  BACKUP_FAILED: 'an environment could not be backed up',
  UPLOAD_FAILED: 'the upload failed',
  VERIFY_FAILED: 'the uploaded copy did not match',
  OFFHOST_RECORD_FAILED: 'the copy was made but could not be recorded',
  MISSING_DESTINATION: 'no off-host destination is set up',
  SAME_DISK: 'the destination is on the same disk',
}

/** A VPS always has the nightly job; elsewhere an explicit SIC_BACKUP_STATUS_DIR opts in. */
export function hasNightlyOffhostJob() {
  return localHostingNodeSpec().kind === 'vps' || Boolean(process.env.SIC_BACKUP_STATUS_DIR?.trim())
}

/** The same environments that offhost-backup.sh copies. A stopped one is still copied, so its copy can still fail. */
export function isCopiedNightly(env: FleetEnvironment) {
  return env.type === 'PROD' && !['decommissioned', 'archived', 'failed'].includes(env.lifecycleStatus || '')
}

export function nightlyOffhostAlert(
  environments: readonly FleetEnvironment[],
  input: { statusDir?: string, now?: number, nightlyJob?: boolean } = {},
): OperatorAlert | null {
  if (!(input.nightlyJob ?? hasNightlyOffhostJob()) || !environments.some(isCopiedNightly)) {
    return null
  }
  const alert = (message: string): OperatorAlert => ({ kind: 'offhost', message })
  const now = input.now ?? Date.now()
  let text: string
  try {
    text = readFileSync(join(input.statusDir || process.env.SIC_BACKUP_STATUS_DIR?.trim() || '/var/lib/sic/backups', OFFHOST_STATUS_FILE), 'utf8')
  } catch (error) {
    return alert((error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
      ? 'The nightly off-host copy has never written a result on this server.'
      : 'The nightly off-host copy result is unreadable.')
  }
  const [, time = '', code = ''] = /^(\S+)\s+(\S+)/.exec(text) || []
  const ranAt = Date.parse(time)
  if (!Number.isFinite(ranAt)) {
    return alert('The nightly off-host copy result is unreadable.')
  }
  const at = `${new Date(ranAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`
  const old = now - ranAt > OFFHOST_STALE_MS
  if (code === 'OK') {
    return old ? alert(`The last good nightly off-host copy is from ${at}, more than 26 hours ago.`) : null
  }
  // Last night there was nothing to copy; the first production environment came after that.
  if (code === 'NO_PROD_ENVIRONMENTS' && !old) {
    return null
  }
  return alert(`The nightly off-host copy failed at ${at}: ${FAILURES[code] || 'the job stopped with an error'}.`)
}
