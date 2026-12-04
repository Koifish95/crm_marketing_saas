import { useDb } from '../database'
import { runSuspiciousDigest } from '../services/lead-digest'

// Checks every 5 minutes whether the daily Suspicious digest is due. The service sends at most once a day.
export default defineNitroPlugin(() => {
  if (process.env.VITEST) {
    return
  }
  const run = () => {
    void runSuspiciousDigest(useDb()).catch((error: unknown) => {
      console.error('[lead-digest]', error instanceof Error ? error.message : error)
    })
  }
  const start = setTimeout(run, 30_000)
  const timer = setInterval(run, 5 * 60_000)
  start.unref()
  timer.unref()
})
