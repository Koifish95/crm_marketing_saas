#!/usr/bin/env node
// Off-server check: run once from cron or Task Scheduler on another machine.
// Notices when customer HTTPS addresses (or the whole VPS) stop answering,
// and emails the operator. No packages. Node 22. Never prints the sending key.
//
//   node tools/outside-check.mjs
//   node tools/outside-check.mjs --dry-run
//   node tools/outside-check.mjs --test
//   node tools/outside-check.mjs --settings <path>

import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import https from 'node:https'
import http from 'node:http'
import { homedir, tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CHECK_TIMEOUT_MS = 10_000
export const FAIL_THRESHOLD = 2
export const REMINDER_MS = 24 * 60 * 60 * 1000
export const LOCK_STALE_MS = 2 * 60 * 1000
export const DEFAULT_MAIL_URL = 'https://api.resend.com/emails'
export const DEFAULT_INTERNET_CHECKS = [
  'https://www.google.com',
  'https://www.apple.com',
]

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

export function defaultSettingsPath() {
  if (process.platform === 'win32') {
    return join(process.env.USERPROFILE || homedir(), '.nuxxion', 'outside-check.json')
  }
  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(configHome, 'nuxxion', 'outside-check.json')
}

export function statePathFor(settingsPath) {
  return join(dirname(settingsPath), 'outside-check.state.json')
}

export function lockPathFor(settingsPath) {
  return join(dirname(settingsPath), 'outside-check.lock')
}

function isEmail(value) {
  return EMAIL.test(String(value || '').trim())
}

function fromAddress(from) {
  const raw = String(from || '').trim()
  const angled = raw.match(/<([^>]+)>/)
  return (angled ? angled[1] : raw).trim()
}

export function checkUrl(address) {
  const url = new URL(address.url)
  if (address.kind === 'app') {
    if (!url.pathname || url.pathname === '/') url.pathname = '/api/health'
    else if (!url.pathname.endsWith('/api/health')) {
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/health`
    }
  }
  return url.toString()
}

export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Settings must be a JSON object.')
  if (!Array.isArray(raw.addresses) || raw.addresses.length === 0) {
    throw new Error('Settings need a non-empty "addresses" list.')
  }
  const addresses = raw.addresses.map((entry, i) => {
    const item = typeof entry === 'string' ? { url: entry, kind: 'site' } : entry
    if (!item || typeof item.url !== 'string' || !item.url) {
      throw new Error(`Address ${i + 1} needs a url.`)
    }
    let parsed
    try {
      parsed = new URL(item.url)
    } catch {
      throw new Error(`Address ${i + 1} is not a valid URL.`)
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(`Address ${i + 1} must be HTTPS.`)
    }
    const kind = item.kind === 'app' ? 'app' : 'site'
    return { url: item.url.replace(/\/+$/, '') || item.url, kind }
  })
  const to = String(raw.to || '').trim()
  const from = String(raw.from || '').trim()
  const apiKey = String(raw.apiKey || '').trim()
  if (!isEmail(to)) throw new Error('Settings need a recipient email in "to".')
  if (!isEmail(fromAddress(from))) throw new Error('Settings need a sender in "from".')
  if (!apiKey) throw new Error('Settings need a sending key in "apiKey".')
  return { addresses, to, from, apiKey }
}

function othersCanReadUnix(path) {
  const mode = statSync(path).mode
  return (mode & 0o077) !== 0
}

const WINDOWS_SYSTEM_SIDS = new Set(['SY', 'S-1-5-18'])

export function windowsSddlAllowsOthers(saved, currentSid) {
  const sid = String(currentSid || '').trim().toUpperCase()
  if (!/^S-1-[0-9-]+$/.test(sid)) return true
  const daclLine = String(saved || '').split(/\r?\n/).map(line => line.trim()).find(line => /^D:/i.test(line))
  if (!daclLine) return true
  const dacl = daclLine.slice(2)
  if (/NO_ACCESS_CONTROL/i.test(dacl)) return true
  const aces = dacl.match(/\([^)]*\)/g) || []
  for (const ace of aces) {
    const parts = ace.slice(1, -1).split(';')
    if (parts.length < 6) return true
    const type = parts[0].trim().toUpperCase()
    if (type === 'D' || type === 'OD' || type === 'XD') continue
    if (type !== 'A' && type !== 'OA' && type !== 'XA') return true
    const principal = parts[5].trim().toUpperCase()
    if (!principal) return true
    if (WINDOWS_SYSTEM_SIDS.has(principal)) continue
    if (principal === sid) continue
    return true
  }
  return false
}

function currentWindowsSid() {
  const result = spawnSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) return null
  const match = String(result.stdout || '').toUpperCase().match(/S-1-[0-9-]+/)
  return match ? match[0] : null
}

function readWindowsSavedAcl(path) {
  const dir = mkdtempSync(join(tmpdir(), 'outside-check-acl-'))
  const savePath = join(dir, 'acl.txt')
  try {
    const result = spawnSync('icacls', [path, '/save', savePath], { encoding: 'utf8', windowsHide: true })
    if (result.status !== 0 || !existsSync(savePath)) return null
    const raw = readFileSync(savePath)
    if (raw.length >= 2 && raw[0] === 0xFF && raw[1] === 0xFE) return raw.slice(2).toString('utf16le')
    if (raw.length >= 2 && raw[1] === 0x00) return raw.toString('utf16le')
    return raw.toString('utf8')
  } catch {
    return null
  } finally {
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* temp leftover is harmless */ }
  }
}

function othersCanReadWindows(path) {
  const sid = currentWindowsSid()
  if (!sid) return true
  const saved = readWindowsSavedAcl(path)
  if (saved == null) return true
  return windowsSddlAllowsOthers(saved, sid)
}

function restrictSettingsFileWindows(path) {
  const user = process.env.USERNAME || userInfo().username
  spawnSync('icacls', [path, '/inheritance:r', '/grant:r', `${user}:(R,W)`], { encoding: 'utf8', windowsHide: true })
  if (!othersCanReadWindows(path)) return
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '$path = $env:OUTSIDE_CHECK_ACL_PATH',
    '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
    '$acl = Get-Acl -LiteralPath $path',
    '$acl.SetAccessRuleProtection($true, $false)',
    'foreach ($ace in @($acl.Access)) { [void]$acl.RemoveAccessRule($ace) }',
    "$rule = New-Object System.Security.AccessControl.FileSystemAccessRule($user, 'Read,Write', 'Allow')",
    '$acl.AddAccessRule($rule)',
    'Set-Acl -LiteralPath $path -AclObject $acl',
  ].join('; ')
  spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
  ], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, OUTSIDE_CHECK_ACL_PATH: path },
  })
}

export function assertSettingsPrivate(path) {
  if (!existsSync(path)) throw new Error(`Missing settings file ${path}.`)
  if (process.platform === 'win32') {
    if (othersCanReadWindows(path)) {
      throw new Error('Settings file can be read by other users on this machine.')
    }
    return
  }
  if (othersCanReadUnix(path)) {
    throw new Error('Settings file can be read by other users on this machine.')
  }
}

export function restrictSettingsFile(path) {
  if (process.platform === 'win32') {
    restrictSettingsFileWindows(path)
    return
  }
  chmodSync(path, 0o600)
}

export function loadSettings(path) {
  assertSettingsPrivate(path)
  let raw
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new Error('Settings file is not valid JSON.')
  }
  return normalizeSettings(raw)
}

export function emptyState() {
  return { addresses: {}, ownConnection: { ok: true, at: null } }
}

export function loadState(path) {
  if (!existsSync(path)) return emptyState()
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    if (!raw || typeof raw !== 'object' || !raw.addresses || typeof raw.addresses !== 'object') {
      return emptyState()
    }
    return {
      addresses: raw.addresses,
      ownConnection: raw.ownConnection && typeof raw.ownConnection === 'object'
        ? raw.ownConnection
        : { ok: true, at: null },
    }
  } catch {
    return emptyState()
  }
}

export function saveState(path, state) {
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8' })
  restrictSettingsFile(path)
}

export function acquireLock(lockPath, now = Date.now()) {
  try {
    const fd = openSync(lockPath, 'wx')
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw error
    let age = LOCK_STALE_MS
    try {
      age = now - statSync(lockPath).mtimeMs
    } catch {
      age = LOCK_STALE_MS
    }
    if (age < LOCK_STALE_MS) return false
    try { unlinkSync(lockPath) } catch { /* another run may have finished */ }
    try {
      const fd = openSync(lockPath, 'wx')
      writeSync(fd, String(process.pid))
      closeSync(fd)
      return true
    } catch (retryError) {
      if (retryError && retryError.code === 'EEXIST') return false
      throw retryError
    }
  }
}

export function releaseLock(lockPath) {
  try { unlinkSync(lockPath) } catch { /* already gone */ }
}

function requestOnce(url, {
  timeoutMs,
  method = 'GET',
  headers,
  body,
  acceptIncompleteOk = false,
} = {}) {
  return new Promise((resolve, reject) => {
    let parsed
    try {
      parsed = new URL(url)
    } catch (error) {
      reject(error)
      return
    }
    const lib = parsed.protocol === 'http:' ? http : https
    let settled = false
    let req
    const settle = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) reject(error)
      else resolve(value)
    }
    const deadline = setTimeout(() => {
      if (req) req.destroy()
      settle(new Error('timeout'))
    }, timeoutMs)
    req = lib.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
      path: `${parsed.pathname}${parsed.search}`,
      method,
      timeout: timeoutMs,
      rejectUnauthorized: true,
      ...(headers ? { headers } : {}),
      ...(parsed.protocol === 'https:' && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(parsed.hostname)
        ? { servername: parsed.hostname }
        : {}),
    }, (res) => {
      const chunks = []
      let size = 0
      const finish = () => {
        settle(null, {
          status: res.statusCode || 0,
          body: Buffer.concat(chunks).toString('utf8'),
        })
      }
      const finishIncomplete = () => {
        const status = res.statusCode || 0
        if (acceptIncompleteOk && status >= 200 && status < 300) {
          finish()
          return
        }
        settle(new Error('incomplete'))
      }
      res.on('data', (chunk) => {
        size += chunk.length
        if (size <= 65_536) chunks.push(chunk)
      })
      res.on('end', finish)
      res.on('error', (error) => settle(error))
      res.on('aborted', finishIncomplete)
      res.on('close', () => {
        if (!res.complete) finishIncomplete()
      })
    })
    req.on('timeout', () => {
      req.destroy()
      settle(new Error('timeout'))
    })
    req.on('error', (error) => settle(error))
    req.end(body)
  })
}

function healthOk(body) {
  try {
    const parsed = JSON.parse(body)
    return parsed && parsed.ok === true
  } catch {
    return String(body || '').trim() === 'ok'
  }
}

export async function probeAddress(address, { timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  const url = checkUrl(address)
  try {
    const result = await requestOnce(url, { timeoutMs })
    if (result.status !== 200) return { ok: false, url, reason: `status_${result.status}` }
    if (address.kind === 'app' && !healthOk(result.body)) {
      return { ok: false, url, reason: 'health_not_ok' }
    }
    return { ok: true, url }
  } catch (error) {
    const reason = error && error.message === 'timeout' ? 'timeout' : 'unreachable'
    return { ok: false, url, reason }
  }
}

export async function probeInternet(urls, { timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  for (const url of urls) {
    try {
      const result = await requestOnce(url, { timeoutMs })
      if (result.status >= 200 && result.status < 400) return true
    } catch {
      // try the next well-known address
    }
  }
  return false
}

function iso(now) {
  return new Date(now).toISOString()
}

function sinceOf(entry, now) {
  return entry.downSince || iso(now)
}

export function planRun(prev, results, now) {
  const state = {
    addresses: { ...prev.addresses },
    ownConnection: { ok: true, at: iso(now) },
  }
  const emails = []
  const down = []
  const recovered = []

  for (const result of results) {
    const key = result.key
    const prior = prev.addresses[key] && typeof prev.addresses[key] === 'object'
      ? prev.addresses[key]
      : { consecutiveFailures: 0, downSince: null, lastAlertAt: null, alerted: false }

    if (result.ok) {
      if (prior.alerted) {
        recovered.push({ key, url: result.url })
        // Keep the alerted flag until the recovery email is accepted, so a failed send retries.
        state.addresses[key] = {
          consecutiveFailures: 0,
          downSince: prior.downSince || null,
          lastAlertAt: prior.lastAlertAt || null,
          alerted: true,
        }
      } else {
        state.addresses[key] = {
          consecutiveFailures: 0,
          downSince: null,
          lastAlertAt: null,
          alerted: false,
        }
      }
      continue
    }

    const consecutiveFailures = (Number(prior.consecutiveFailures) || 0) + 1
    const downSince = prior.downSince || iso(now)
    const next = {
      consecutiveFailures,
      downSince,
      lastAlertAt: prior.lastAlertAt || null,
      alerted: Boolean(prior.alerted),
    }
    const dueFirst = consecutiveFailures >= FAIL_THRESHOLD && !next.alerted
    const dueReminder = next.alerted && next.lastAlertAt
      && (now - Date.parse(next.lastAlertAt)) >= REMINDER_MS
    if (dueFirst || dueReminder) {
      down.push({
        key,
        url: result.url,
        downSince,
        reminder: Boolean(dueReminder && !dueFirst),
      })
    }
    state.addresses[key] = next
  }

  const allDown = results.length > 0 && results.every(result => !result.ok)
  if (down.length) {
    emails.push(buildDownEmail(down, allDown, now))
  }
  if (recovered.length) {
    emails.push(buildRecoveryEmail(recovered))
  }
  return { state, emails, down, recovered, allDown }
}

export function markAlerted(state, down, now) {
  for (const item of down) {
    const entry = state.addresses[item.key]
    if (!entry) continue
    entry.alerted = true
    entry.lastAlertAt = iso(now)
  }
  return state
}

export function markRecovered(state, recovered) {
  for (const item of recovered) {
    state.addresses[item.key] = {
      consecutiveFailures: 0,
      downSince: null,
      lastAlertAt: null,
      alerted: false,
    }
  }
  return state
}

export function buildDownEmail(down, allDown, now) {
  const names = down.map(item => item.url)
  const lines = []
  if (allDown) {
    lines.push('The whole server looks down. Every checked address failed.')
    lines.push('')
  }
  lines.push(down.length === 1 ? 'This address does not answer:' : 'These addresses do not answer:')
  for (const item of down) {
    lines.push(`- ${item.url} (since ${sinceOf(item, now)})`)
  }
  const reminder = down.every(item => item.reminder)
  const subject = allDown
    ? (reminder ? 'Nuxxion reminder: the whole server looks down' : 'Nuxxion: the whole server looks down')
    : reminder
      ? `Nuxxion reminder: ${names.join(', ')} still ${names.length === 1 ? 'does' : 'do'} not answer`
      : (names.length === 1
        ? `Nuxxion: ${names[0]} does not answer`
        : `Nuxxion: ${names.length} addresses do not answer`)
  return { kind: reminder ? 'reminder' : 'down', subject, text: lines.join('\n') }
}

export function buildRecoveryEmail(recovered) {
  const names = recovered.map(item => item.url)
  const lines = [
    names.length === 1 ? 'This address answers again:' : 'These addresses answer again:',
    ...names.map(url => `- ${url}`),
  ]
  const subject = names.length === 1
    ? `Nuxxion: ${names[0]} answers again`
    : `Nuxxion: ${names.length} addresses answer again`
  return { kind: 'recovery', subject, text: lines.join('\n') }
}

export function buildTestEmail() {
  return {
    kind: 'test',
    subject: 'Nuxxion outside check: test email',
    text: 'This is a test from the outside check. If you received it, mail from the checking machine works.',
  }
}

function redact(text, apiKey) {
  return apiKey ? String(text).split(apiKey).join('[redacted]') : String(text)
}

export async function sendMail(payload, settings, { mailUrl = DEFAULT_MAIL_URL, timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  const body = JSON.stringify({
    from: settings.from,
    to: [settings.to],
    subject: payload.subject,
    text: payload.text,
  })
  try {
    const result = await requestOnce(mailUrl, {
      timeoutMs,
      method: 'POST',
      body,
      acceptIncompleteOk: true,
      headers: {
        authorization: `Bearer ${settings.apiKey}`,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      },
    })
    const status = result.status || 0
    if (status >= 200 && status < 300) return { accepted: true, status }
    return { accepted: false, status, detail: redact(String(result.body || '').slice(0, 300), settings.apiKey) }
  } catch (error) {
    const detail = error && error.message === 'timeout'
      ? 'timeout'
      : redact(error && error.message ? error.message : 'send failed', settings.apiKey)
    return { accepted: false, status: 0, detail }
  }
}

function printEmail(email) {
  console.log(`Would send: ${email.subject}`)
  console.log(email.text)
}

function internetCheckUrls() {
  const raw = process.env.OUTSIDE_CHECK_INTERNET_CHECKS
  if (!raw) return DEFAULT_INTERNET_CHECKS
  return raw.split(',').map(item => item.trim()).filter(Boolean)
}

function mailUrl() {
  return process.env.OUTSIDE_CHECK_MAIL_URL || DEFAULT_MAIL_URL
}

function nowMs() {
  const raw = process.env.OUTSIDE_CHECK_NOW
  if (!raw) return Date.now()
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

export async function runCheck({
  settingsPath,
  dryRun = false,
  testMail = false,
} = {}) {
  const path = settingsPath || process.env.OUTSIDE_CHECK_SETTINGS || defaultSettingsPath()
  const settings = loadSettings(path)
  const now = nowMs()

  if (testMail) {
    const email = buildTestEmail()
    if (dryRun) {
      printEmail(email)
      return 0
    }
    const sent = await sendMail(email, settings, { mailUrl: mailUrl() })
    if (sent.accepted) {
      console.log('Test email accepted.')
      return 0
    }
    console.log(`Test email was not accepted${sent.status ? ` (status ${sent.status})` : ''}.`)
    return 1
  }

  const lockPath = lockPathFor(path)
  if (!acquireLock(lockPath, now)) {
    console.log('Another outside check is already running.')
    return 0
  }

  try {
    const internetOk = await probeInternet(internetCheckUrls())
    const stateFile = statePathFor(path)
    const prev = loadState(stateFile)

    if (!internetOk) {
      const next = {
        addresses: prev.addresses,
        ownConnection: { ok: false, at: iso(now) },
      }
      if (!dryRun) saveState(stateFile, next)
      console.log('Own internet connection failed. Recorded it and sent nothing.')
      return 0
    }

    const results = []
    for (const address of settings.addresses) {
      const probed = await probeAddress(address)
      results.push({
        key: address.url,
        url: probed.url,
        ok: probed.ok,
      })
      console.log(`${probed.url}: ${probed.ok ? 'ok' : 'down'}`)
    }

    const planned = planRun(prev, results, now)
    planned.state.ownConnection = { ok: true, at: iso(now) }

    if (dryRun) {
      if (!planned.emails.length) console.log('Would send nothing.')
      for (const email of planned.emails) printEmail(email)
      return 0
    }

    let sendFailed = false
    for (const email of planned.emails) {
      const sent = await sendMail(email, settings, { mailUrl: mailUrl() })
      if (!sent.accepted) {
        sendFailed = true
        console.log(`Email was not accepted${sent.status ? ` (status ${sent.status})` : ''}.`)
        continue
      }
      console.log(`Email accepted: ${email.subject}`)
      if (email.kind === 'down' || email.kind === 'reminder') markAlerted(planned.state, planned.down, now)
      if (email.kind === 'recovery') markRecovered(planned.state, planned.recovered)
    }
    saveState(stateFile, planned.state)
    return sendFailed ? 1 : 0
  } finally {
    releaseLock(lockPath)
  }
}

function parseArgs(argv) {
  const out = { dryRun: false, testMail: false, settingsPath: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') out.dryRun = true
    else if (arg === '--test') out.testMail = true
    else if (arg === '--settings') {
      out.settingsPath = argv[i + 1]
      i += 1
    } else if (arg === '--help' || arg === '-h') out.help = true
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log('Usage: node tools/outside-check.mjs [--settings path] [--dry-run] [--test]')
    return 0
  }
  return await runCheck(args)
}

const isEntry = process.argv[1]
  && resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()
if (isEntry) {
  main().then(code => process.exit(code), (error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
