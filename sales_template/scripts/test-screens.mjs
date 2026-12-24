/**
 * `pnpm test:screens [--only <screen>]`: runs the browser journey on made-up data and saves
 * the same pictures every time in `test-screens/` (ignored by git).
 *
 * It builds Sales into a private folder, then for 1440 and 390 px side by side: a temporary
 * database, a server on a free port of this machine and tests/e2e/sales-journey.e2e.mjs.
 * Children get a clean environment, so `.env` and `data/app.sqlite` are never used, and the
 * servers cannot connect to anything outside this machine (screens/block-outbound.mjs).
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isForbiddenPort } from './listen-port.mjs'
import { requireBrowser } from './screens/browser.mjs'
import { ADMIN, BUSINESS, SCREENS, WEBSITE_LEAD, WIDTHS } from './screens/fixture.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const shotsDir = join(root, 'test-screens')
const JOURNEY_LIMIT_MS = 5 * 60_000
const sleep = ms => new Promise(done => setTimeout(done, ms))
const started = Date.now()
const say = line => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${line}`)

let only
let browser
try {
  only = readOnly(process.argv.slice(2))
  browser = requireBrowser()
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

const temp = mkdtempSync(join(tmpdir(), 'sales-screens-'))
mkdirSync(join(root, '.cache'), { recursive: true })
const buildDir = mkdtempSync(join(root, '.cache/screens-'))
const children = new Set()
let stopping = false

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => void cleanUp().then(() => process.exit(1)))
}

let failed = false
try {
  await main()
} catch (error) {
  failed = true
  console.error(`FAILED: ${error.message}`)
} finally {
  await cleanUp()
}
say(failed ? 'Failed. Everything was shut down.' : `Passed. Pictures are in ${shotsDir}`)
process.exit(failed ? 1 : 0)

async function main() {
  const pictures = Object.entries(SCREENS)
    .filter(([screen]) => !only || screen === only)
    .flatMap(([, names]) => names.flatMap(name => WIDTHS.map(width => join(shotsDir, `${name}-${width}.png`))))
  // An old picture must not pass for a new one.
  pictures.forEach(file => rmSync(file, { force: true }))

  say('Building Sales and preparing two temporary databases')
  const runs = WIDTHS.map(width => prepareRun(width))
  await Promise.all([
    node('build', ['scripts/screens/build.mjs', buildDir], { cwd: root, env: runs[0].env }).done,
    proveNoMail(runs[0]),
    ...runs.map(run => node(`seed-${run.width}`, ['--import', tsx(), script('seed.ts')], run).done),
  ])

  say(`Running the journey at ${WIDTHS.join(' and ')} px`)
  await Promise.all(runs.map(runJourney))

  const missing = pictures.filter(file => !existsSync(file))
  if (missing.length) {
    throw new Error(`These pictures were not taken: ${missing.join(', ')}`)
  }
}

/** Folder, throwaway secrets and environment of one width. */
function prepareRun(width) {
  const cwd = join(temp, String(width))
  mkdirSync(cwd)
  const outboundLog = join(cwd, 'outbound.log')
  const env = {
    APP_ENV: 'dev',
    NODE_ENV: 'production',
    NUXT_TELEMETRY_DISABLED: '1',
    DATABASE_URL: `file:${join(cwd, 'screens.sqlite').replaceAll('\\', '/')}`,
    SALES_PROPOSALS_DIR: join(cwd, 'proposals'),
    SCREENS_OUTBOUND_LOG: outboundLog,
    NUXT_SESSION_PASSWORD: randomBytes(32).toString('hex'),
    NUXT_AUTH_USERNAME: ADMIN.username,
    NUXT_AUTH_EMAIL: ADMIN.email,
    NUXT_AUTH_PASSWORD: randomBytes(18).toString('base64url'),
    LEAD_INTAKE_KEY: randomBytes(32).toString('hex'),
    // No email key and no recipient: lead emails are off.
    RESEND_API_KEY: '',
    LEAD_NOTIFY_TO: '',
    NUXT_PUBLIC_APP_NAME: BUSINESS,
    NUXT_PUBLIC_BRAND_NAME: BUSINESS,
    NUXT_PUBLIC_BRAND_LOCATION: 'Sales',
    NUXT_PUBLIC_TIMEZONE: 'America/Denver',
  }
  // What programs need to start, and nothing else a developer may have set.
  for (const name of ['PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'LANG', 'CI']) {
    if (process.env[name] !== undefined) {
      env[name] = process.env[name]
    }
  }
  return { width, cwd, env, outboundLog }
}

/** The app's own senders must fail under the guard that the servers run with. */
async function proveNoMail(run) {
  const log = join(run.cwd, 'proof.log')
  await node('prove-no-mail', ['--import', guard(), '--import', tsx(), script('prove-no-mail.ts')], { cwd: run.cwd, env: { ...run.env, SCREENS_OUTBOUND_LOG: log } }).done
  const blocked = readFileSync(log, 'utf8').split('\n').filter(line => line.startsWith('blocked'))
  if (blocked.length !== 3) {
    throw new Error(`Expected the lead email, SMTP and IMAP to be blocked, but saw: ${blocked.join(', ') || 'nothing'}`)
  }
  say('Checked: the lead email, SMTP and IMAP senders cannot get out')
}

async function runJourney(run) {
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const server = node(`server-${run.width}`, ['--import', guard(), join(buildDir, 'output/server/index.mjs')], {
    cwd: run.cwd,
    env: { ...run.env, NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port) },
  })
  const serverEnded = server.done.then(() => {
    throw new Error(`The server at ${run.width} px stopped early.`)
  })
  serverEnded.catch(() => {})
  await Promise.race([serverEnded, serverReady(base)])
  await sendWebsiteLead(base, run.env.LEAD_INTAKE_KEY)

  const journey = node(`journey-${run.width}`, [
    'tests/e2e/sales-journey.e2e.mjs', '--base', base, '--width', String(run.width), '--shots', shotsDir, '--browser', browser, ...(only ? ['--only', only] : []),
  ], { cwd: root, env: { ...run.env, SALES_E2E_PASSWORD: run.env.NUXT_AUTH_PASSWORD, SALES_E2E_PROFILE: join(run.cwd, 'browser') }, prefix: `${run.width}px ` })
  const limit = new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`The journey at ${run.width} px took longer than 5 minutes.`)), JOURNEY_LIMIT_MS).unref()
  })
  await Promise.race([serverEnded, journey.done, limit])

  const outbound = readFileSync(run.outboundLog, 'utf8').trim().split('\n')
  if (outbound[0] !== 'guard on' || outbound.length !== 1) {
    throw new Error(`The server at ${run.width} px tried to connect to the outside: ${outbound.slice(1).join(', ') || 'the guard was not on'}`)
  }
  say(`${run.width} px done; the server tried no outside connection`)
}

/** Starts a Node child. With `prefix` its output is shown; otherwise it is kept and shown on failure. */
function node(name, args, { cwd, env, prefix }) {
  const logFile = join(temp, `${name}.log`)
  const log = prefix ? 'pipe' : openSync(logFile, 'a')
  // The channel ('ipc') closes when this process ends in any way, and then the child stops too.
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', log, log, 'ipc'] })
  children.add(child)
  if (prefix) {
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', text => process.stdout.write(text.replace(/^(?=.)/gm, prefix)))
    }
  }
  const done = new Promise((resolveDone, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => {
      children.delete(child)
      if (code === 0) {
        resolveDone()
        return
      }
      if (!prefix && !stopping) {
        console.error(readFileSync(logFile, 'utf8').split('\n').slice(-40).join('\n'))
      }
      reject(new Error(`${name} ended with code ${code}.`))
    })
  })
  done.catch(() => {})
  return { child, done }
}

async function cleanUp() {
  if (stopping) {
    return
  }
  stopping = true
  await Promise.all([...children].map(async (child) => {
    const ended = new Promise(done => child.once('exit', done))
    if (child.connected) {
      child.disconnect()
    }
    // Asked first, so the journey can close its browser; then forced.
    if (await Promise.race([ended.then(() => false), sleep(5000).then(() => true)])) {
      child.kill('SIGKILL')
      await ended
    }
  }))
  for (const folder of [temp, buildDir]) {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch (error) {
      console.error(`Could not delete ${folder}: ${error.message}`)
    }
  }
}

function freePort() {
  return new Promise((done, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => (isForbiddenPort(port) ? freePort().then(done, reject) : done(port)))
    })
  })
}

async function serverReady(base) {
  for (let i = 0; i < 150; i += 1) {
    const health = await fetch(`${base}/api/health`).then(response => response.text()).catch(() => '')
    if (health.includes(BUSINESS)) {
      return
    }
    await sleep(200)
  }
  throw new Error(`The server did not answer at ${base}.`)
}

async function sendWebsiteLead(base, key) {
  const response = await fetch(`${base}/api/public/lead-intake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-intake-key': key },
    body: JSON.stringify(WEBSITE_LEAD),
  })
  if (!response.ok) {
    throw new Error(`The website form endpoint answered ${response.status}.`)
  }
}

function script(name) {
  return join(root, 'scripts/screens', name)
}

function guard() {
  return pathToFileURL(script('block-outbound.mjs')).href
}

function tsx() {
  return import.meta.resolve('tsx')
}

function readOnly(args) {
  const [flag, screen, ...rest] = args.filter(arg => arg !== '--')
  if (flag === undefined) {
    return ''
  }
  if (flag !== '--only' || rest.length || !Object.hasOwn(SCREENS, screen ?? '')) {
    throw new Error(`Usage: pnpm test:screens [--only <${Object.keys(SCREENS).join('|')}>]`)
  }
  return screen
}
