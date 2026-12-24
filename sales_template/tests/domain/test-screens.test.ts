import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { findBrowser, isLocalAddress, requireBrowser } from '../../scripts/screens/browser.mjs'

const folder = mkdtempSync(join(tmpdir(), 'sales-screens-test-'))
const guard = pathToFileURL('scripts/screens/block-outbound.mjs').href
afterAll(() => rmSync(folder, { recursive: true, force: true }))

function underGuard(name: string, args: string[]) {
  const log = join(folder, name)
  const { status } = spawnSync(process.execPath, ['--import', guard, ...args], {
    env: { ...process.env, SCREENS_OUTBOUND_LOG: log },
    encoding: 'utf8',
  })
  return { status, log: readFileSync(log, 'utf8').trim().split('\n') }
}

describe('pnpm test:screens', () => {
  it('lets no lead email, SMTP or IMAP connection leave this machine', () => {
    const { status, log } = underGuard('proof.log', ['--import', 'tsx', 'scripts/screens/prove-no-mail.ts'])
    expect(status).toBe(0)
    expect(log).toEqual(['guard on', 'blocked api.resend.com:443', 'blocked smtp.example.test:587', 'blocked imap.example.test:993'])
  }, 30_000)

  it('still allows connections on this machine', async () => {
    const server = net.createServer(socket => socket.end()).listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    const { port } = server.address() as net.AddressInfo
    const { status, log } = underGuard('local.log', ['-e', `require('net').connect(${port}, '127.0.0.1').on('connect', () => process.exit(0)).on('error', () => process.exit(1))`])
    server.close()
    expect(status).toBe(0)
    expect(log).toEqual(['guard on'])
  }, 30_000)

  it('finds Chrome or Edge on Windows and Chrome on Ubuntu, and fails when there is none', () => {
    const windows = { 'PROGRAMFILES': 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' }
    expect(findBrowser('win32', windows, () => true)).toBe('C:/Program Files/Google/Chrome/Application/chrome.exe')
    expect(findBrowser('win32', windows, path => String(path).includes('Edge') && String(path).includes('x86')))
      .toBe('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
    expect(findBrowser('linux', {}, path => path === '/usr/bin/google-chrome')).toBe('/usr/bin/google-chrome')
    expect(() => requireBrowser(() => undefined)).toThrow(/No Chrome or Edge found/)
  })

  it('only accepts an address on this machine', () => {
    expect(isLocalAddress('http://127.0.0.1:20507')).toBe(true)
    for (const address of ['', 'https://nuxxion.com', 'http://127.0.0.1.example.com', 'http://localhost@example.com', 'http://192.168.1.5:5040']) {
      expect(isLocalAddress(address)).toBe(false)
    }
    for (const args of [['--base', 'https://nuxxion.com'], ['--only', 'nowhere'], ['--only']]) {
      const run = spawnSync(process.execPath, ['scripts/test-screens.mjs', ...args], { encoding: 'utf8' })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('Usage: pnpm test:screens')
    }
  }, 30_000)
})
