import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chooseListenPort, PREFERRED_PORT, FORBIDDEN_PORTS, isForbiddenPort } from '../../scripts/listen-port.mjs'

describe('Sales listen port', () => {
  it('prefers 5040 and forbids MA and Docker ports', () => {
    expect(PREFERRED_PORT).toBe(5040)
    expect(FORBIDDEN_PORTS).toEqual([3000, 5000, 5010, 5020, 5030])
    expect(isForbiddenPort(5030)).toBe(true)
    expect(isForbiddenPort(5040)).toBe(false)
  })

  it('leaves a busy port alone and uses the next free one', async () => {
    expect(await chooseListenPort(async () => true)).toBe(5040)
    expect(await chooseListenPort(async port => port !== 5040)).toBe(5041)
    await expect(chooseListenPort(async () => false)).rejects.toThrow(/are all in use/)
  })

  it('cannot stop another program', () => {
    expect(readFileSync(new URL('../../scripts/listen-port.mjs', import.meta.url), 'utf8')).not.toMatch(/child_process|taskkill|kill\(/)
  })
})
