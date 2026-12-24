import { useDb } from '../database'
import { observeRegisteredEnvironments } from '../services/observe'
import { needsAttentionAlerts, operatorAlertingStatus } from '../services/operator-alerts'
import { listCustomers, listHostingNodes, listProductInstances } from '../services/registry'

export default defineEventHandler(async () => {
  const db = useDb()
  const environments = await observeRegisteredEnvironments(db)
  const { alerts, diskWarning } = await needsAttentionAlerts(db, environments)
  return {
    checkedAt: new Date().toISOString(),
    environments,
    customers: (await listCustomers(db)).map(row => ({
      id: row.id,
      slug: row.slug,
      displayName: row.displayName,
      timezone: row.timezone,
      adminEmail: row.adminEmail,
      industryTemplate: row.industryTemplate,
      status: row.status,
      deactivatedAt: row.deactivatedAt,
      deactivatedNote: row.deactivatedNote,
      reactivatedAt: row.reactivatedAt,
    })),
    productInstances: (await listProductInstances(db)).map(row => ({
      id: row.id,
      customerId: row.customerId,
      productId: row.productId,
      displayName: row.displayName,
      slug: row.slug,
      status: row.status,
      deactivatedAt: row.deactivatedAt,
      deactivatedNote: row.deactivatedNote,
      reactivatedAt: row.reactivatedAt,
    })),
    hostingNodes: (await listHostingNodes(db)).map(row => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      driver: row.driver,
    })),
    alerts,
    diskWarning,
    alerting: await operatorAlertingStatus(db),
  }
})
