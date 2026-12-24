import { useDb } from '../database'
import { observeRegisteredEnvironments } from '../services/observe'
import { needsAttentionAlerts } from '../services/operator-alerts'
import { listCustomers, listProductInstances } from '../services/registry'
import { buildOperatorReports } from '../../shared/utils/operator-reports'

export default defineEventHandler(async () => {
  const db = useDb()
  const environments = await observeRegisteredEnvironments(db)
  const customers = await listCustomers(db)
  const productInstances = await listProductInstances(db)
  const { alerts, diskWarning } = await needsAttentionAlerts(db, environments)
  return {
    checkedAt: new Date().toISOString(),
    reports: buildOperatorReports({
      environments,
      customers,
      productInstances,
      diskWarning,
    }),
    alerts,
  }
})
