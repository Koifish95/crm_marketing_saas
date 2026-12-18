/**
 * UI-11 closeout (issue #15): rendered Sales journey in a real browser.
 *
 * `tests/ui/sales-journeys.test.ts` checks the route manifest and drives the services
 * behind the pages. This script drives the rendered pages instead: it types into the
 * forms, presses the buttons, follows the route changes and answers the confirmation
 * steps, the way a person would. It is not part of `pnpm test` (it needs a running
 * dev server and a lab database), and it adds no dependencies: it talks to Edge or
 * Chrome already on the machine over the DevTools protocol, using Node's WebSocket.
 *
 * Run against a dev server on a LAB database only (never real data):
 *   SALES_E2E_PASSWORD=... node tests/e2e/sales-journey.e2e.mjs --base http://localhost:20436
 * Options: --browser <path to chrome/msedge>, --user <admin email>, --shots <dir> (optional
 * screenshots of each step), --mobile (390 × 844 instead of 1440 × 900).
 *
 * Exit code 0 when every step passed; 1 with the failing step otherwise.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const base = option('base', 'http://localhost:20436').replace(/\/$/, '')
const user = option('user', 'admin@local')
const password = process.env.SALES_E2E_PASSWORD
const shotsDir = option('shots', '')
const mobile = args.includes('--mobile')
const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
const browserPath = option('browser', [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(existsSync))

if (!password) {
  console.error('Set SALES_E2E_PASSWORD to the lab admin password.')
  process.exit(1)
}
if (!browserPath) {
  console.error('No Chrome or Edge found. Pass --browser <path>.')
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const stamp = Date.now().toString(36)
const fixture = {
  name: `E2E Journey ${stamp}`,
  email: `e2e-${stamp}@example.test`,
  phone: '555-0100',
  company: `E2E Synthetic Company ${stamp}`,
  message: 'Synthetic inquiry from the UI-11 browser journey. Not a real person.',
}

// --- Browser and DevTools protocol --------------------------------------------------------

const profile = mkdtempSync(join(tmpdir(), 'sales-e2e-'))
const browser = spawn(browserPath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  `--window-size=${viewport.width},${viewport.height}`,
  'about:blank',
], { stdio: 'ignore' })

async function devToolsPort() {
  const file = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100; i += 1) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, 'utf8').split('\n')
      if (port) {
        return port.trim()
      }
    }
    await sleep(100)
  }
  throw new Error('The browser did not open a DevTools port.')
}

let socket
let nextId = 1
const pending = new Map()

async function connect() {
  const port = await devToolsPort()
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = targets.find(target => target.type === 'page')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) {
        reject(new Error(message.error.message))
      } else {
        resolve(message.result)
      }
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile })
}

function send(method, params = {}) {
  const id = nextId
  nextId += 1
  socket.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

/** Runs `fn(...values)` in the page. `fn` must be self-contained (it is sent as source). */
async function run(fn, ...values) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression: `(${PAGE_HELPERS})(); (${fn})(...${JSON.stringify(values)})`,
    awaitPromise: true,
    returnByValue: true,
  })
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
  }
  return result.value
}

async function waitFor(description, fn, ...values) {
  const started = Date.now()
  let last
  while (Date.now() - started < 20000) {
    try {
      last = await run(fn, ...values)
      if (last) {
        return last
      }
    } catch (error) {
      last = error.message
    }
    await sleep(150)
  }
  throw new Error(`Timed out waiting for ${description} (last: ${JSON.stringify(last)}) at ${await run(() => location.href)}`)
}

async function hydrated() {
  await waitFor('the app to hydrate', () => Boolean(document.querySelector('#__nuxt')?.__vue_app__) && document.readyState === 'complete')
  await sleep(300)
}

async function goto(path) {
  await send('Page.navigate', { url: `${base}${path}` })
  await sleep(200)
  await hydrated()
}

async function reload() {
  await send('Page.reload')
  await sleep(200)
  await hydrated()
}

const shots = []
async function shot(name) {
  if (!shotsDir) {
    return
  }
  mkdirSync(shotsDir, { recursive: true })
  // The dev-only Nuxt DevTools pill is not part of the app.
  await run(() => {
    const style = document.createElement('style')
    style.textContent = '#nuxt-devtools-container { display: none !important; }'
    document.head.append(style)
    return true
  })
  // Grow the viewport to the page height so sticky bars sit where they really end.
  const { cssContentSize } = await send('Page.getLayoutMetrics')
  const height = Math.max(viewport.height, Math.ceil(cssContentSize.height))
  await send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height, deviceScaleFactor: 1, mobile })
  await sleep(250)
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile })
  const file = join(shotsDir, `${name}.png`)
  writeFileSync(file, Buffer.from(data, 'base64'))
  shots.push(file)
}

// Installed into the page before every call: find controls the way a person reads them.
const PAGE_HELPERS = function install() {
  if (window.__salesE2E) {
    return
  }
  const visible = el => Boolean(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
  const text = el => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
  const scopeOf = scope => (scope ? document.querySelector(scope) : document)
  window.__salesE2E = {
    visible,
    text,
    button(label, scope) {
      const root = scopeOf(scope)
      if (!root) {
        return null
      }
      const candidates = [...root.querySelectorAll('button, a, [role="button"]')].filter(visible)
      return candidates.find(el => text(el) === label || el.getAttribute('title') === label || el.getAttribute('aria-label') === label)
        ?? candidates.find(el => text(el).startsWith(label))
        ?? null
    },
    field(label, scope) {
      const root = scopeOf(scope)
      if (!root) {
        return null
      }
      const labels = [...root.querySelectorAll('label')].filter(visible)
      const match = labels.find(el => text(el.querySelector('span') || el).replace(/\s*\*$/, '') === label)
        ?? labels.find(el => text(el).startsWith(label))
      return match ? (match.control || match.querySelector('input, select, textarea')) : null
    },
    set(control, value) {
      const proto = control instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      if (control.type === 'checkbox') {
        if (control.checked !== value) {
          control.click()
        }
        return
      }
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(control, value)
      control.dispatchEvent(new Event('input', { bubbles: true }))
      control.dispatchEvent(new Event('change', { bubbles: true }))
    },
  }
}.toString()

async function click(label, scope) {
  await waitFor(`button "${label}"`, (label, scope) => {
    const el = window.__salesE2E.button(label, scope)
    if (!el || el.disabled) {
      return false
    }
    el.click()
    return true
  }, label, scope)
  await sleep(150)
}

async function fill(label, value, scope) {
  await waitFor(`field "${label}"`, (label, value, scope) => {
    const control = window.__salesE2E.field(label, scope)
    if (!control) {
      return false
    }
    window.__salesE2E.set(control, value)
    return true
  }, label, value, scope)
}

/** Picks the first option whose text contains `optionText`. */
async function choose(label, optionText, scope) {
  await waitFor(`option "${optionText}" in "${label}"`, (label, optionText, scope) => {
    const control = window.__salesE2E.field(label, scope)
    const option = control && [...control.options].find(item => item.text.includes(optionText))
    if (!option) {
      return false
    }
    window.__salesE2E.set(control, option.value)
    return true
  }, label, optionText, scope)
}

const seeText = (wanted, scope) => waitFor(`text "${wanted}"`, (wanted, scope) => {
  const root = scope ? document.querySelector(scope) : document.body
  return Boolean(root && window.__salesE2E.text(root).includes(wanted))
}, wanted, scope)

const atPath = pattern => waitFor(`URL matching ${pattern}`, source => new RegExp(source).test(location.pathname + location.search) && location.href, pattern)

// --- The journey ------------------------------------------------------------------------------

const results = []
async function step(name, body) {
  const started = Date.now()
  try {
    await body()
    results.push({ step: name, ok: true, ms: Date.now() - started })
    console.log(`ok   ${name}`)
  } catch (error) {
    results.push({ step: name, ok: false, error: error.message })
    console.log(`FAIL ${name}\n     ${error.message}`)
    throw error
  }
}

const noOverflow = () => waitFor('no horizontal page overflow', () => document.documentElement.scrollWidth <= window.innerWidth + 1)

/** Reads the saved Accept inquiries switch from a fresh load of /settings/intake. */
async function savedIntake() {
  await goto('/settings/intake')
  await waitFor('intake switch', () => Boolean(document.querySelector('#intake-settings input[type="checkbox"]')))
  return run(() => document.querySelector('#intake-settings input[type="checkbox"]').checked)
}

/**
 * Sets the Accept inquiries switch through /settings/intake, answering the confirm step.
 * With `mustChange`, the switch must actually flip (toggle, save, confirm); finding it already
 * in the requested state fails the step instead of passing silently.
 */
async function setIntake(on, shotName, mustChange = false) {
  await goto('/settings/intake')
  await waitFor('intake switch', () => Boolean(document.querySelector('#intake-settings input[type="checkbox"]')))
  const changed = await run((on) => {
    const box = document.querySelector('#intake-settings input[type="checkbox"]')
    if (box.checked === on) {
      return false
    }
    box.click()
    return true
  }, on)
  if (!changed) {
    if (mustChange) {
      throw new Error(`Public intake was already ${on ? 'on' : 'off'}; the toggle, save and confirm were not exercised.`)
    }
    return
  }
  await waitFor('unsaved status', () => /unsaved/i.test(document.querySelector('[data-testid="settings-save-status"]')?.textContent || ''))
  await run(() => {
    document.querySelector('.settings-save-row button[type="submit"]').click()
    return true
  })
  await waitFor('the confirm step', () => Boolean(document.querySelector('[data-testid="settings-confirm"]')))
  if (shotName) {
    await shot(shotName)
  }
  await click('Yes, save these changes')
  await waitFor('saved', () => !document.querySelector('[data-testid="settings-confirm"]') && !/unsaved/i.test(document.querySelector('[data-testid="settings-save-status"]')?.textContent || ''))
  if (mustChange && (await savedIntake()) !== on) {
    throw new Error(`Public intake did not stay ${on ? 'on' : 'off'} after saving and reloading.`)
  }
}

let leadPath = ''
let opportunityPath = ''

async function journey() {
  await step('signed out: /dashboard redirects to /login with the original path', async () => {
    await goto('/dashboard')
    await atPath('^/login\\?redirect=(%2F|/)dashboard')
  })

  await step('sign-in: empty submit is refused before the call, then a real sign-in lands on /dashboard', async () => {
    await click('Sign in', 'form')
    await waitFor('aria-invalid on the email field', () => document.querySelector('form input[type="text"]')?.getAttribute('aria-invalid') === 'true')
    await fill('Username or email', user)
    await waitFor('typed identifier', () => document.querySelector('form input[type="text"]').value.length > 0)
    await run((value) => {
      const input = document.querySelector('form input[type="password"]')
      window.__salesE2E.set(input, value)
      return true
    }, password)
    await click('Sign in', 'form')
    await atPath('^/dashboard$')
    await seeText('Work today')
    await noOverflow()
    await shot('dashboard')
  })

  await step('theme: Charcoal persists across a reload, then back to Pine (the default)', async () => {
    const theme = () => run(() => `${document.documentElement.dataset.salesTheme || 'pine'}|${getComputedStyle(document.documentElement).colorScheme}|${localStorage.getItem('sales-theme')}`)
    if (!(await theme()).startsWith('pine')) {
      throw new Error(`Expected Pine by default, got ${await theme()}`)
    }
    await click('Charcoal theme')
    await waitFor('Charcoal applied', () => document.documentElement.dataset.salesTheme === 'charcoal')
    await reload()
    const after = await theme()
    if (after !== 'charcoal|dark|charcoal') {
      throw new Error(`Charcoal did not survive the reload: ${after}`)
    }
    await click('Pine theme')
    await reload()
    const back = await theme()
    if (!back.startsWith('pine|light')) {
      throw new Error(`Pine did not come back: ${back}`)
    }
  })

  await step('shell: the Account link opens /account for the signed-in person', async () => {
    if (mobile) {
      await click('Menu')
    }
    await click('Account')
    await atPath('^/account$')
    await seeText(user)
  })

  await step('settings: switching public intake off asks to confirm, then /inquire shows the unavailable state', async () => {
    // A fresh lab database starts with intake off, so open it first (setup only) and then
    // require a real off toggle, save and confirm. Already being off must not pass this step.
    await setIntake(true)
    if (!(await savedIntake())) {
      throw new Error('Setup could not turn public intake on before testing the off toggle.')
    }
    await setIntake(false, 'settings-intake-off-confirm', true)
    await goto('/inquire')
    await seeText('Inquiry form unavailable')
  })

  await step('settings: turning public intake on asks to confirm, then saves', async () => {
    await setIntake(true, 'settings-intake-confirm', true)
  })

  await step('public: /inquire refuses missing required fields, then accepts a synthetic inquiry', async () => {
    await goto('/inquire')
    await waitFor('the inquiry form', () => Boolean(document.querySelector('form button[type="submit"]')))
    await run(() => {
      document.querySelector('form button[type="submit"]').click()
      return true
    })
    await sleep(300)
    const stillForm = await run(() => Boolean(document.querySelector('form button[type="submit"]')) && !document.body.innerText.includes('Inquiry received'))
    if (!stillForm) {
      throw new Error('An empty inquiry was accepted.')
    }
    await run((fixture) => {
      const form = document.querySelector('form')
      for (const label of form.querySelectorAll('label')) {
        const control = label.querySelector('input:not([tabindex="-1"]), textarea')
        if (!control || !window.__salesE2E.visible(control)) {
          continue
        }
        const name = window.__salesE2E.text(label).toLowerCase()
        const [first, ...rest] = fixture.name.split(' ')
        let value = fixture.name
        if (control.type === 'email') {
          value = fixture.email
        } else if (control.type === 'tel') {
          value = fixture.phone
        } else if (control instanceof HTMLTextAreaElement) {
          value = fixture.message
        } else if (name.includes('company') || name.includes('business')) {
          value = fixture.company
        } else if (name.includes('first')) {
          value = first
        } else if (name.includes('last')) {
          value = rest.join(' ')
        }
        window.__salesE2E.set(control, value)
      }
      return true
    }, fixture)
    await noOverflow()
    await run(() => {
      document.querySelector('form button[type="submit"]').click()
      return true
    })
    await seeText('Inquiry received')
  })

  await step('leads: the inquiry is a lead; opening it goes to its detail page', async () => {
    await goto(`/leads?q=${encodeURIComponent(fixture.name)}`)
    await seeText(fixture.name)
    await click(fixture.name)
    leadPath = new URL(await atPath('^/leads/\\d+$')).pathname
    await seeText('Convert Lead')
  })

  await step('lead → opportunity: Convert Lead routes to the new opportunity', async () => {
    await click('Convert Lead')
    opportunityPath = new URL(await atPath('^/opportunities/\\d+')).pathname
    await seeText(fixture.name)
    await seeText('Commercial lines')
  })

  await step('opportunity: add a commercial line', async () => {
    await click('Add line')
    await fill('Description', 'E2E onboarding package', '#opp-line-add')
    await fill('Qty', '1', '#opp-line-add')
    await fill('Quoted unit price (USD)', '1250', '#opp-line-add')
    await run(() => {
      document.querySelector('#opp-line-add button[type="submit"]').click()
      return true
    })
    await seeText('E2E onboarding package')
  })

  await step('proposal: create a draft, Issue asks to confirm, Confirm Issue issues it', async () => {
    await click('Create Draft Proposal')
    await seeText('Save Draft')
    await click('Issue')
    await waitFor('the Confirm issue group', () => Boolean(document.querySelector('[aria-label="Confirm issue"]')))
    await click('Confirm Issue', '[aria-label="Confirm issue"]')
    await waitFor('the issued proposal', () => !document.querySelector('[aria-label="Confirm issue"]') && Boolean(window.__salesE2E.button('Mark Sent')))
    await noOverflow()
    await shot('opportunity-proposal-issued')
  })

  await step('activities: create a call for the opportunity, complete it with an outcome and a follow-up', async () => {
    await goto('/activities?queue=all')
    const due = new Date(Date.now() - 60 * 60 * 1000)
    const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    await fill('Description', `E2E call ${stamp}`)
    await choose('Type', 'Call')
    await fill('Due', local)
    await choose('Opportunity', fixture.name)
    await click('Create activity')
    await seeText(`E2E call ${stamp}`, '.record-list')
    await run((stamp) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(`E2E call ${stamp}`))
      ;[...item.querySelectorAll('button')].find(el => el.innerText.trim() === 'Complete').click()
      return true
    }, stamp)
    await waitFor('the completion form', (stamp) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(`E2E call ${stamp}`))
      return Boolean(item?.querySelector('form'))
    }, stamp)
    await run((stamp) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(`E2E call ${stamp}`))
      const form = item.querySelector('form')
      const outcome = form.querySelector('select')
      const pick = [...outcome.options].find(option => option.value)
      window.__salesE2E.set(outcome, pick.value)
      window.__salesE2E.set(form.querySelector('textarea'), 'Synthetic call notes.')
      const schedule = [...form.querySelectorAll('input[type="checkbox"]')][0]
      window.__salesE2E.set(schedule, true)
      return true
    }, stamp)
    await waitFor('follow-up fields', () => Boolean(window.__salesE2E.field('Next description')))
    await fill('Next description', `E2E follow-up ${stamp}`)
    await run((stamp) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(`E2E call ${stamp}`))
      item.querySelector('form button[type="submit"]').click()
      return true
    }, stamp)
    await seeText(`E2E follow-up ${stamp}`)
  })

  await step('outcome: Mark Won (confirming the open follow-up), then the serve handoff shows', async () => {
    await goto(opportunityPath)
    await seeText('Mark Won')
    await click('Mark Won')
    // The activity step left an open follow-up, so Won must stop at the confirm step.
    // Reaching the handoff without it means the confirmation was bypassed: fail.
    const reached = await waitFor('confirm step (or a bypassed Won)', () => (document.querySelector('[aria-label="Confirm Won"]') ? 'confirm' : document.querySelector('#handoff') ? 'won' : ''))
    if (reached !== 'confirm') {
      throw new Error('Mark Won reached the handoff without the Confirm Won step, despite an open follow-up.')
    }
    await waitFor('focus on the confirm step', () => document.activeElement === document.querySelector('[aria-label="Confirm Won"]'))
    if (await run(() => Boolean(document.querySelector('#handoff')))) {
      throw new Error('The handoff appeared before Confirm Won was pressed.')
    }
    await shot('opportunity-confirm-won')
    await click('Confirm Won', '[aria-label="Confirm Won"]')
    await waitFor('the handoff section', () => Boolean(document.querySelector('#handoff')))
    await seeText('E2E onboarding package', '#handoff')
    await noOverflow()
    await shot('opportunity-won-handoff')
  })

  await step('lead stays converted and links to its records, with no Convert', async () => {
    await goto(leadPath)
    await seeText('Converted')
    const convert = await run(() => Boolean(window.__salesE2E.button('Convert Lead')))
    if (convert) {
      throw new Error('A converted lead still offers Convert Lead.')
    }
  })

  await step('sign out: Log out returns to /login and staff pages redirect again', async () => {
    await goto('/dashboard')
    if (mobile) {
      await click('Menu')
    }
    await click('Log out')
    await atPath('^/login')
    await goto('/opportunities')
    await atPath('^/login\\?redirect=')
  })
}

let failed = false
try {
  await connect()
  await journey()
} catch {
  failed = true
} finally {
  try {
    socket?.close()
  } catch {
    // already closed
  }
  browser.kill()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

console.log(JSON.stringify({ base, viewport: mobile ? 'mobile 390x844' : 'desktop 1440x900', passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, shots }, null, 2))
process.exit(failed ? 1 : 0)
