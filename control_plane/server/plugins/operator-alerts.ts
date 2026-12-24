import { useDb } from '../database'
import { alertState, runAlertCheck } from '../services/operator-alerts'
import { ALERT_CHECK_INTERVAL_MS } from '../../shared/utils/operator-alerts'

const TICK_MS = 30_000
// The stored time is a few seconds after the tick that started the check, so allow half a tick.
const DUE_MS = ALERT_CHECK_INTERVAL_MS - TICK_MS / 2

/**
 * Runs the alert check every 5 minutes. The time of the last check is stored, so a restart
 * neither skips a check nor counts two quick ones as an outage.
 */
export default defineNitroPlugin((nitro) => {
  let checking = false
  async function tick() {
    if (checking) {
      return
    }
    checking = true
    try {
      const db = useDb()
      const lastCheckAt = Date.parse((await alertState(db))?.lastCheckAt || '')
      const since = Date.now() - lastCheckAt
      if (!(since >= 0 && since < DUE_MS)) {
        await runAlertCheck(db)
      }
    } catch (error) {
      console.error(`[operator-alerts] check failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    } finally {
      checking = false
    }
  }
  const timer = setInterval(tick, TICK_MS)
  nitro.hooks.hook('close', () => clearInterval(timer))
})
