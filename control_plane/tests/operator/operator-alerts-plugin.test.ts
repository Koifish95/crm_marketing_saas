import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { alertState, runAlertCheck } = vi.hoisted(() => ({ alertState: vi.fn(), runAlertCheck: vi.fn() }))

vi.mock('../../server/database', () => ({ useDb: () => 'db' }))
vi.mock('../../server/services/operator-alerts', () => ({ alertState, runAlertCheck }))

const MINUTE = 60_000
const START = Date.parse('2026-12-20T03:00:00.000Z')
let lastCheckAt: string | null
let close: () => void

/** What the server does at start: nobody opens a page. */
async function start() {
  vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
  vi.resetModules()
  const plugin = (await import('../../server/plugins/operator-alerts')).default as unknown as (nitro: unknown) => void
  plugin({ hooks: { hook: (name: string, handler: () => void) => {
    expect(name).toBe('close')
    close = handler
  } } })
}

beforeEach(() => {
  vi.useFakeTimers({ now: START })
  lastCheckAt = null
  alertState.mockReset().mockImplementation(async () => lastCheckAt ? { lastCheckAt } : null)
  runAlertCheck.mockReset().mockImplementation(async () => {
    lastCheckAt = new Date().toISOString()
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the alert check runs by itself', () => {
  it('soon after the start and then every 5 minutes, until the server closes', async () => {
    await start()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(runAlertCheck).toHaveBeenCalledExactlyOnceWith('db')
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(runAlertCheck).toHaveBeenCalledTimes(5)
    close()
    await vi.advanceTimersByTimeAsync(20 * MINUTE)
    expect(runAlertCheck).toHaveBeenCalledTimes(5)
  })

  it('keeps to the stored time after a restart', async () => {
    lastCheckAt = new Date(START - 2 * MINUTE).toISOString()
    await start()
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(runAlertCheck).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(runAlertCheck).toHaveBeenCalledOnce()
  })

  it('never runs two checks at once, and goes on after one that failed', async () => {
    let finish: (() => void) | undefined
    runAlertCheck.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      finish = () => reject(new Error('Docker did not answer'))
    }))
    await start()
    await vi.advanceTimersByTimeAsync(15 * MINUTE)
    expect(runAlertCheck).toHaveBeenCalledOnce()
    finish!()
    await vi.advanceTimersByTimeAsync(MINUTE)
    expect(runAlertCheck).toHaveBeenCalledTimes(2)
  })
})
