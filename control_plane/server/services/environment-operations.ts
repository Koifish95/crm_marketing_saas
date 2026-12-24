/**
 * Which environments have an upgrade, restore, rollback or relaunch running, so an outage the
 * operator is causing is not emailed. In memory on purpose: a restart also ends the operation.
 * Provisioning is not tracked here; it is the `provisioning` lifecycle status.
 */
const running = new Map<string, number>()
const settlingUntil = new Map<string, number>()

/** The app needs a moment to start after its container was recreated. */
export const OPERATION_SETTLE_MS = 2 * 60 * 1000

export async function trackEnvironmentOperation<T>(id: string, work: () => T | Promise<T>): Promise<T> {
  running.set(id, (running.get(id) || 0) + 1)
  try {
    return await work()
  } finally {
    const left = (running.get(id) || 1) - 1
    if (left > 0) {
      running.set(id, left)
    } else {
      running.delete(id)
    }
    settlingUntil.set(id, Date.now() + OPERATION_SETTLE_MS)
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
