import { existsSync } from 'node:fs'
import process from 'node:process'

/** Chrome or Edge in its usual places on Windows and Linux; undefined when there is none. */
export function findBrowser(platform = process.platform, env = process.env, exists = existsSync) {
  const windows = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
  const candidates = platform === 'win32'
    ? ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']
        .flatMap(path => windows.map(root => `${root.replaceAll('\\', '/')}/${path}`))
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].map(name => `/usr/bin/${name}`)
  return candidates.find(path => exists(path))
}

/** Only this machine: the journey types a password and changes data. */
export function isLocalAddress(address) {
  try {
    const { protocol, hostname, username } = new URL(address)
    return protocol === 'http:' && !username && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  } catch {
    return false
  }
}

export function requireBrowser(find = findBrowser) {
  const path = find()
  if (!path) {
    throw new Error('No Chrome or Edge found on this computer. Install Google Chrome, then run this again. Nothing was tested.')
  }
  return path
}
