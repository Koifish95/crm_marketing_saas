/**
 * UI-11 closeout (issue #15): rendered Sales journey in a real browser.
 *
 * `tests/ui/sales-journeys.test.ts` checks the route manifest and drives the services
 * behind the pages. This script drives the rendered pages instead: it types into the
 * forms, presses the buttons, follows the route changes and answers the confirmation
 * steps, the way a person would. It adds no dependencies: it talks to Edge or Chrome
 * already on the machine over the DevTools protocol, using Node's WebSocket.
 *
 * Run it with `pnpm test:screens` (scripts/test-screens.mjs). That command prepares the
 * temporary database this journey expects (scripts/screens/seed.ts), starts the server and
 * passes the options: --base, --width (1440 or 390), --shots <dir>, --browser and --only.
 *
 * A step also fails on an uncaught browser error, a page that scrolls sideways, or Martial
 * Arts wording. Exit code 0 when every step passed; 1 with the failing step otherwise.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { isLocalAddress } from '../../scripts/screens/browser.mjs'
import { ADMIN, BUSINESS, INQUIRY as fixture, PROSPECTS, SCREENS, WEBSITE_LEAD } from '../../scripts/screens/fixture.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 ? args[index + 1] : fallback
}
const base = option('base', '').replace(/\/$/, '')
const user = ADMIN.email
const password = process.env.SALES_E2E_PASSWORD
const profile = process.env.SALES_E2E_PROFILE
const shotsDir = option('shots', '')
const only = option('only', '')
const width = Number(option('width', '1440'))
const mobile = width < 1024
const viewport = { width, height: mobile ? 844 : 900 }
const browserPath = option('browser', '')

if (!password || !profile || !shotsDir || !browserPath) {
  console.error('Run this journey with `pnpm test:screens`.')
  process.exit(1)
}
if (!isLocalAddress(base)) {
  console.error(`Refusing ${base || 'an empty address'}: the journey only runs against this machine.`)
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const LINE = 'Repair retainer'
const CALL = 'Call about the start date'
const FOLLOW_UP = 'Send the welcome letter'
const LEAD_CALL = 'Call Dana to set a time for the gutters'

// --- Browser and DevTools protocol --------------------------------------------------------

const browser = spawn(browserPath, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-networking',
  // The page may only reach this machine.
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
  // CI containers may lack the sandbox; only our own local pages are opened.
  ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  `--window-size=${viewport.width},${viewport.height}`,
  'about:blank',
], { stdio: 'ignore' })
const browserClosed = new Promise((resolve) => {
  browser.once('exit', resolve)
  browser.once('error', resolve)
})

async function closeBrowser() {
  browser.kill()
  await Promise.race([browserClosed, sleep(3000)])
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    // The runner deletes the whole temporary folder.
  }
}

// The runner closes this channel to stop the journey; it also closes when the runner dies.
process.on('disconnect', () => void closeBrowser().then(() => process.exit(1)))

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
const browserErrors = []

/** Uncaught errors and rejections, plus the errors Vue catches in a production build and only logs. */
function noteBrowserError({ method, params }) {
  if (method === 'Runtime.exceptionThrown') {
    const { exception, text } = params.exceptionDetails
    browserErrors.push(exception?.description || text)
  }
  if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
    const error = params.args.find(arg => arg.subtype === 'error')
    if (error) {
      browserErrors.push(error.description)
    }
  }
}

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
    noteBrowserError(message)
  })
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) {
      reject(new Error('The browser closed.'))
    }
    pending.clear()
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

// Compared with the size we asked for: on a phone, window.innerWidth grows with a page that is too wide.
async function noOverflow() {
  let found = 0
  for (let i = 0; i < 20; i += 1) {
    found = await run(() => document.documentElement.scrollWidth).catch(() => found)
    if (found && found <= width) {
      return
    }
    await sleep(150)
  }
  throw new Error(`The page is ${found} px wide, so it scrolls sideways at ${width} px: ${await run(() => location.href)}`)
}

// A line the app itself shows after Won (server/services/sales.ts, opportunityServeHandoff).
// Only this exact line is let through, and never in a picture.
const KNOWN_HANDOFF_LINE = 'Add a Martial Arts product instance'

/** What must hold on every page of the journey. */
async function checkPage(allowed = '') {
  await noOverflow()
  const wording = await run(allowed => `${document.title}\n${document.body.innerText}`.replace(allowed, '').match(/martial|academy|dojo|karate|jiu.?jitsu|\bgym\b/i)?.[0], allowed)
  if (wording) {
    throw new Error(`Martial Arts wording on a Sales page: "${wording}"`)
  }
  if (browserErrors.length) {
    throw new Error(`Uncaught browser error: ${browserErrors.splice(0).join('\n')}`)
  }
}

const shots = []
async function shot(name) {
  if (only && !SCREENS[only].includes(name)) {
    return
  }
  // The styles may show the name in capitals.
  await waitFor(`the business name ${BUSINESS}`, name => document.body.innerText.toLowerCase().includes(name.toLowerCase()), BUSINESS)
  await checkPage()
  mkdirSync(shotsDir, { recursive: true })
  // Grow the viewport to the page height so sticky bars sit where they really end.
  const { cssContentSize } = await send('Page.getLayoutMetrics')
  const height = Math.max(viewport.height, Math.ceil(cssContentSize.height))
  await send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height, deviceScaleFactor: 1, mobile })
  await sleep(250)
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile })
  const file = join(shotsDir, `${name}-${width}.png`)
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
const ALL = 'all'
/** With --only, a step runs when it takes that screen's pictures or `screens` says they need it. */
async function step(name, screens, body) {
  if (only && screens !== ALL && !screens.includes(only)) {
    return
  }
  const started = Date.now()
  try {
    await body()
    await checkPage(KNOWN_HANDOFF_LINE)
    results.push({ step: name, ok: true, ms: Date.now() - started })
    console.log(`ok   ${name}`)
  } catch (error) {
    results.push({ step: name, ok: false, error: error.message })
    console.log(`FAIL ${name}\n     ${error.message}`)
    throw error
  }
}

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
  await step('signed out: /dashboard redirects to /login with the original path', ALL, async () => {
    await goto('/dashboard')
    await atPath('^/login\\?redirect=(%2F|/)dashboard')
  })

  await step('sign-in: empty submit is refused before the call, then a real sign-in lands on /dashboard', ALL, async () => {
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
  })

  await step('dashboard: the website lead waits for a first call', ['dashboard'], async () => {
    await seeText('New leads waiting')
    await seeText(WEBSITE_LEAD.name)
    await seeText('Open opportunities')
    await shot('dashboard')
  })

  await step('leads: the list shows the website lead with its service and phone', ['leads'], async () => {
    await goto('/leads')
    await seeText(WEBSITE_LEAD.name, '.sales-row')
    await seeText(WEBSITE_LEAD.service, '.sales-row')
    await seeText(WEBSITE_LEAD.phone, '.sales-row')
    await shot('leads')
  })

  await step('lead: the website form details are there, and no email went out', ['lead'], async () => {
    await goto('/leads')
    await click(WEBSITE_LEAD.name)
    await atPath('^/leads/\\d+$')
    for (const asked of [WEBSITE_LEAD.message, WEBSITE_LEAD.service, WEBSITE_LEAD.address, WEBSITE_LEAD.timeline]) {
      await seeText(asked, '[data-testid="lead-asked-for"]')
    }
    await seeText('Reached them', '[data-testid="lead-call-result"]')
    await seeText('for a first response', '[data-testid="lead-contact-status"]')
    await seeText('not sent, because email notifications are not configured')
    await shot('lead')
  })

  await step('convert: the opportunity keeps the request and the open call of the website lead', ['convert'], async () => {
    await goto('/leads')
    await click(WEBSITE_LEAD.name)
    const path = new URL(await atPath('^/leads/\\d+$')).pathname
    const status = await run(async (leadId, description, dueAt) => (await fetch('/api/activities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ leadId, type: 'call', description, dueAt }),
    })).status, Number(path.split('/').pop()), LEAD_CALL, Date.now() + 24 * 60 * 60 * 1000)
    if (status !== 200) {
      throw new Error(`Adding a call to the lead answered ${status}.`)
    }
    await seeText(`Converting creates a company named ${WEBSITE_LEAD.name}, a contact and an opportunity, and moves any open activities to the opportunity.`)
    await shot('lead-convert')
    await click('Convert Lead')
    await atPath('^/opportunities/\\d+')
    for (const asked of [WEBSITE_LEAD.message, WEBSITE_LEAD.service, WEBSITE_LEAD.address, WEBSITE_LEAD.timeline]) {
      await seeText(asked, '[data-testid="lead-asked-for"]')
    }
    await seeText(LEAD_CALL, '.opp-next')
    await shot('opportunity-from-lead')
    await goto(path)
    await seeText(`Moved to the opportunity when converted: ${LEAD_CALL}`)
  })

  await step('prospects: stored businesses wait for an OK, and nothing can send', ['prospects'], async () => {
    await goto('/prospects?view=awaiting_approval')
    for (const prospect of PROSPECTS) {
      await seeText(prospect.name)
    }
    await seeText('Nothing sends yet. Still needed in Desk settings: the mailbox connection, the mailbox password.')
    await shot('prospects')
  })

  await step('settings: every settings page is listed', ['settings'], async () => {
    await goto('/settings')
    for (const title of ['Public intake', 'Lead screening', 'Prospect desk', 'Proposal letterhead', 'Access']) {
      await seeText(title, '.settings-task-grid')
    }
    await shot('settings')
  })

  await step('proposal: the issued proposal carries our name, the customer and the price', ['proposal'], async () => {
    await goto('/proposals')
    await waitFor('a proposal link', () => {
      const link = [...document.querySelectorAll('a')].find(el => /^\/proposals\/\d+\/r\/\d+$/.test(el.getAttribute('href') || '') && window.__salesE2E.visible(el))
      link?.click()
      return Boolean(link)
    })
    await atPath('^/proposals/\\d+/r/\\d+$')
    await seeText(BUSINESS, '.proposal-review-paper')
    await seeText('Northwind Advisors', '.proposal-review-paper')
    await seeText('$12000.00', '.proposal-review-paper')
    await shot('proposal')
  })

  await step('theme: Charcoal persists across a reload, then back to Pine (the default)', [], async () => {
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

  await step('shell: the Account link opens /account for the signed-in person', [], async () => {
    if (mobile) {
      await click('Menu')
    }
    await click('Account')
    await atPath('^/account$')
    await seeText(user)
  })

  await step('settings: switching public intake off asks to confirm, then /inquire shows the unavailable state', ['intake'], async () => {
    // A fresh lab database starts with intake off, so open it first (setup only) and then
    // require a real off toggle, save and confirm. Already being off must not pass this step.
    await setIntake(true)
    if (!(await savedIntake())) {
      throw new Error('Setup could not turn public intake on before testing the off toggle.')
    }
    await setIntake(false, 'intake-off-confirm', true)
    await goto('/inquire')
    await seeText('Inquiry form unavailable')
  })

  await step('settings: turning public intake on asks to confirm, then saves', ['intake', 'opportunity'], async () => {
    await setIntake(true, 'intake-on-confirm', true)
  })

  await step('public: /inquire refuses missing required fields, then accepts a synthetic inquiry', ['opportunity'], async () => {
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

  await step('leads: the inquiry is a lead; opening it goes to its detail page', ['opportunity'], async () => {
    await goto(`/leads?q=${encodeURIComponent(fixture.name)}`)
    await seeText(fixture.name)
    await click(fixture.name)
    leadPath = new URL(await atPath('^/leads/\\d+$')).pathname
    await seeText('Convert Lead')
  })

  await step('lead → opportunity: Convert Lead routes to the new opportunity', ['opportunity'], async () => {
    await click('Convert Lead')
    opportunityPath = new URL(await atPath('^/opportunities/\\d+')).pathname
    await seeText(fixture.name)
    await seeText('Commercial lines')
  })

  await step('opportunity: add a commercial line', ['opportunity'], async () => {
    await click('Add line')
    await fill('Description', LINE, '#opp-line-add')
    await fill('Qty', '1', '#opp-line-add')
    await fill('Quoted unit price (USD)', '1250', '#opp-line-add')
    await run(() => {
      document.querySelector('#opp-line-add button[type="submit"]').click()
      return true
    })
    await seeText(LINE)
  })

  await step('proposal: create a draft, Issue asks to confirm, Confirm Issue issues it', ['opportunity'], async () => {
    await click('Create Draft Proposal')
    await seeText('Save Draft')
    await click('Issue')
    await waitFor('the Confirm issue group', () => Boolean(document.querySelector('[aria-label="Confirm issue"]')))
    await click('Confirm Issue', '[aria-label="Confirm issue"]')
    await waitFor('the issued proposal', () => !document.querySelector('[aria-label="Confirm issue"]') && Boolean(window.__salesE2E.button('Mark Sent')))
    await noOverflow()
    await shot('opportunity-proposal-issued')
  })

  await step('activities: create a call for the opportunity, complete it with an outcome and a follow-up', ['opportunity'], async () => {
    await goto('/activities?queue=all')
    const due = new Date(Date.now() - 60 * 60 * 1000)
    const local = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    await fill('Description', CALL)
    await choose('Type', 'Call')
    await fill('Due', local)
    await choose('Opportunity', fixture.name)
    await click('Create activity')
    await seeText(CALL, '.record-list')
    await run((call) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(call))
      ;[...item.querySelectorAll('button')].find(el => el.innerText.trim() === 'Complete').click()
      return true
    }, CALL)
    await waitFor('the completion form', (call) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(call))
      return Boolean(item?.querySelector('form'))
    }, CALL)
    await run((call) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(call))
      const form = item.querySelector('form')
      const outcome = form.querySelector('select')
      const pick = [...outcome.options].find(option => option.value)
      window.__salesE2E.set(outcome, pick.value)
      window.__salesE2E.set(form.querySelector('textarea'), 'They can start on the first of the month.')
      const schedule = [...form.querySelectorAll('input[type="checkbox"]')][0]
      window.__salesE2E.set(schedule, true)
      return true
    }, CALL)
    await waitFor('follow-up fields', () => Boolean(window.__salesE2E.field('Next description')))
    await fill('Next description', FOLLOW_UP)
    await run((call) => {
      const item = [...document.querySelectorAll('.record-item')].find(el => el.innerText.includes(call))
      item.querySelector('form button[type="submit"]').click()
      return true
    }, CALL)
    await seeText(FOLLOW_UP)
  })

  await step('outcome: Mark Won (confirming the open follow-up), then the serve handoff shows', ['opportunity'], async () => {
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
    await seeText(LINE, '#handoff')
    await noOverflow()
    // No picture here: the handoff list names Martial Arts (KNOWN_HANDOFF_LINE).
  })

  await step('lead stays converted and links to its records, with no Convert', [], async () => {
    await goto(leadPath)
    await seeText('Converted')
    const convert = await run(() => Boolean(window.__salesE2E.button('Convert Lead')))
    if (convert) {
      throw new Error('A converted lead still offers Convert Lead.')
    }
  })

  await step('sign out: Log out returns to /login and staff pages redirect again', [], async () => {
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
} catch (error) {
  failed = true
  if (results.every(result => result.ok)) {
    console.log(`FAIL ${error.message}`)
  }
} finally {
  try {
    socket?.close()
  } catch {
    // already closed
  }
  await closeBrowser()
}

console.log(`${results.filter(r => r.ok).length} steps passed, ${results.filter(r => !r.ok).length} failed, ${shots.length} pictures`)
process.exit(failed ? 1 : 0)
