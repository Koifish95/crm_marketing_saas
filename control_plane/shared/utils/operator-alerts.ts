import { isActiveStatus } from './lifecycle'
import type { FleetEnvironment } from './fleet'
import { isOperatorStopped } from './operator-filters'

export const ALERT_CHECK_INTERVAL_MS = 5 * 60 * 1000
export const ALERT_CHECK_STALE_MS = 15 * 60 * 1000

export type OperatorAlertingStatus = {
  enabled: boolean
  offReason: string | null
  recipient: string | null
  lastCheckAt: string | null
  lastEmailAt: string | null
  lastSendError: string | null
  /** No check has finished for 15 minutes. */
  checkStale: boolean
}

/** Production that should be up: not stopped by the operator, retired, or part of an inactive account. */
export function isWatchedProduction(env: FleetEnvironment) {
  return env.type === 'PROD'
    && !isOperatorStopped(env)
    && env.lifecycleStatus !== 'archived'
    && env.lifecycleStatus !== 'decommissioned'
    && isActiveStatus(env.customer.status)
    && isActiveStatus(env.productInstance?.status)
}
