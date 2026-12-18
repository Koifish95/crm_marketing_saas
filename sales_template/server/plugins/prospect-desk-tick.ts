import { useDb } from '../database'
import { runProspectTick } from '../services/prospect-outreach'
import { closeInterruptedRuns } from '../services/prospect-runs'
import { sealStoredMailboxPassword } from '../services/prospect-desk-settings'

export default defineNitroPlugin(() => {
  if (process.env.VITEST) {
    return
  }
  void sealStoredMailboxPassword(useDb()).then((sealed) => {
    if (sealed) {
      console.info('[prospect-desk] Mailbox password encrypted at rest.')
    }
  }).catch((error: unknown) => {
    console.error('[prospect-desk]', error instanceof Error ? error.message : error)
  })
  void closeInterruptedRuns(useDb()).catch((error: unknown) => {
    console.error('[prospect-desk]', error instanceof Error ? error.message : error)
  })
  const run = () => {
    void runProspectTick(useDb()).catch((error: unknown) => {
      console.error('[prospect-desk]', error instanceof Error ? error.message : error)
    })
  }
  const start = setTimeout(run, 15_000)
  const timer = setInterval(run, 60_000)
  start.unref()
  timer.unref()
})
