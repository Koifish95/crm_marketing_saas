import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  FALLBACK_PORTS,
  FORBIDDEN_PORT,
  PREFERRED_PORT,
  chooseListenPort,
  isForbiddenPort,
} from '../scripts/listen-port.mjs'

describe('listen port helpers', () => {
  it('never treats Docker host ports or 3000 as allowed and keeps 5030 then 5031–5035', () => {
    expect(PREFERRED_PORT).toBe(5030)
    expect(FALLBACK_PORTS).toEqual([5031, 5032, 5033, 5034, 5035])
    expect(isForbiddenPort(FORBIDDEN_PORT)).toBe(true)
    expect(isForbiddenPort(3000)).toBe(true)
    expect(isForbiddenPort(5000)).toBe(true)
    expect(isForbiddenPort(5010)).toBe(true)
    expect(isForbiddenPort(5020)).toBe(true)
    expect(isForbiddenPort(5030)).toBe(false)
    expect(FALLBACK_PORTS).not.toContain(3000)
    expect(FALLBACK_PORTS).not.toContain(5000)
  })

  it('leaves a busy port alone and uses the next free one', async () => {
    expect(await chooseListenPort(async () => true)).toBe(5030)
    expect(await chooseListenPort(async port => port !== 5030)).toBe(5031)
    expect(await chooseListenPort(async port => port === 5034)).toBe(5034)
    await expect(chooseListenPort(async () => false)).rejects.toThrow(/5030, 5031, 5032, 5033, 5034, 5035 are all in use/)
  })

  it('cannot stop another program', () => {
    expect(readFileSync(new URL('../scripts/listen-port.mjs', import.meta.url), 'utf8')).not.toMatch(/child_process|taskkill|kill\(/)
  })
})
