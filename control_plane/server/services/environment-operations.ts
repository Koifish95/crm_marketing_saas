/**
 * Which environments have an upgrade, restore, rollback or relaunch running, so an outage the
 * operator is causing is not emailed. In memory on purpose: a restart also ends the operation.
 * Provisioning is not tracked here; it is the `provisioning` lifecycle status.
 */
const running = new Map<string, number>()
const settlingUntil = new Map<string, number>()
const lastInLine = new Map<string, Promise<unknown>>()

/** The app needs a moment to start after its container was recreated. */
export const OPERATION_SETTLE_MS = 2 * 60 * 1000

/**
 * One operation at a time per environment: a Stop pressed during a restore waits, then stops the restored app.
 * So `work` must never track another operation on the same environment.
 */
export async function trackEnvironmentOperation<T>(id: string, work: () => T | Promise<T>): Promise<T> {
  running.set(id, (running.get(id) || 0) + 1)
  const turn = (lastInLine.get(id) ?? Promise.resolve()).then(work)
  // The next one starts after this one, whether it worked or not.
  const over = turn.catch(() => undefined)
  lastInLine.set(id, over)
  let refused = false
  try {
    return await turn
  } catch (error) {
    // A 4xx is a request that was turned down, such as a missing confirmation: the app is as it was.
    const status = (error as { statusCode?: unknown } | null)?.statusCode
    refused = typeof status === 'number' && status >= 400 && status < 500
    throw error
  } finally {
    if (lastInLine.get(id) === over) {
      lastInLine.delete(id)
    }
    const left = (running.get(id) || 1) - 1
    if (left > 0) {
      running.set(id, left)
    } else {
      running.delete(id)
    }
    if (!refused) {
      settlingUntil.set(id, Date.now() + OPERATION_SETTLE_MS)
    }
  }
}

export function environmentsInOperation(now = Date.now()): Set<string> {
  for (const [id, until] of settlingUntil) {
    if (until <= now) {
      settlingUntil.delete(id)
    }
  }
  return new Set([...running.keys(), ...settlingUntil.keys()])
}
