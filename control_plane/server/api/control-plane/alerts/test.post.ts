import { operatorEmailConfig, sendOperatorTestEmail } from '../../../services/operator-email'

export default defineEventHandler(async () => {
  const { config, offReason } = operatorEmailConfig()
  return config ? await sendOperatorTestEmail(config) : { sent: false, reason: offReason }
})
