import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const pageSource = readFileSync(join(process.cwd(), 'app/pages/opportunities/index.vue'), 'utf8').replace(/\r\n/g, '\n')
const styleMatch = pageSource.match(/<style>([\s\S]*?)<\/style>/)
if (!styleMatch) {
  throw new Error('Opportunities page is missing its local style block.')
}
const pageCss = styleMatch[1]!

// The page's own description, so the layout is always measured with the text people see.
const descriptionMatch = pageSource.match(/<p class="opp-desk-lead[^"]*">([^<{]+)<\/p>/)
if (!descriptionMatch) {
  throw new Error('Opportunities page is missing its plain-text header description.')
}
const DESCRIPTION = descriptionMatch[1]!.trim()

const FIXTURE = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root { --color-muted: #5c6570; --color-ink: #1a1a1a; --color-line: #ddd; --color-paper: #fff; --color-canvas: #f6f4ef; --color-brand-700: #1d4ed8; --sales-rail-active-bg: #e4ede6; --sales-rail-active-ink: #124b32; --sales-shadow: none; --sales-banner-h: 0px; --sales-rail-w: 14rem; }
    html, body { margin: 0; font-family: 'Segoe UI', 'Liberation Sans', Arial, sans-serif; }
    .font-display { font-family: Georgia, serif; }
    .text-2xl { font-size: 1.5rem; line-height: 2rem; }
    .text-sm { font-size: 0.875rem; line-height: 1.25rem; }
    .text-xs { font-size: 0.75rem; }
    .mt-1 { margin-top: 0.25rem; }
    .max-w-2xl { max-width: 42rem; }
    .min-w-0 { min-width: 0; }
    .font-semibold { font-weight: 600; }
    .tracking-tight { letter-spacing: -0.025em; }
    .text-ink { color: var(--color-ink); }
    .text-muted { color: var(--color-muted); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
    .control { display: block; width: 100%; height: 2.5rem; box-sizing: border-box; }
    .pl-9 { padding-left: 2.25rem; }
    button { height: 2.5rem; padding: 0 0.75rem; }
    ${pageCss}
  </style>
</head>
<body>
  <section class="opp-desk" id="desk">
    <div class="opp-desk-list">
      <header class="opp-desk-head">
        <div class="opp-desk-copy min-w-0">
          <h1 class="font-display text-2xl font-semibold tracking-tight text-ink">Opportunities</h1>
          <p class="opp-desk-lead mt-1 max-w-2xl text-sm text-muted">${DESCRIPTION}</p>
        </div>
        <div class="opp-desk-tools">
          <div class="opp-desk-search">
            <input class="control pl-9" placeholder="Search by name">
          </div>
          <button type="button">New opportunity</button>
        </div>
      </header>
    </div>
  </section>
</body>
</html>
`

/** Chrome, Edge or Chromium: an explicit path first, then the usual Windows, Linux and macOS installs. */
function findBrowser() {
  const explicit = process.env.SALES_BROWSER_PATH || process.env.CHROME_PATH || process.env.CHROME_BIN
  const candidates = [
    ...(explicit ? [explicit] : []),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ]
  return candidates.find(path => existsSync(path)) ?? null
}

/**
 * Waits for Chrome to print its DevTools address and returns the port it chose.
 * A cold start on a CI runner can take several seconds. If Chrome exits or never
 * listens, the error carries the end of its output so CI shows why.
 */
function waitForDebugger(child: ChildProcess, timeoutMs = 25000) {
  return new Promise<number>((resolve, reject) => {
    let output = ''
    const tail = () => output.trim().split('\n').slice(-15).join('\n')
    const finish = (error: Error | null, port?: number) => {
      clearTimeout(timer)
      child.stderr?.off('data', onData)
      child.off('exit', onExit)
      child.off('error', onError)
      if (error) {
        reject(error)
      } else {
        resolve(port!)
      }
    }
    const onData = (chunk: Buffer) => {
      output += chunk.toString()
      const match = output.match(/DevTools listening on ws:\/\/[^:/\s]+:(\d+)\//)
      if (match) {
        finish(null, Number(match[1]))
      }
    }
    const onExit = (code: number | null, signal: string | null) => {
      finish(new Error(`Headless browser exited before its debugging port came up (code ${code}, signal ${signal}).\n${tail()}`))
    }
    const onError = (error: Error) => {
      finish(new Error(`Headless browser could not start: ${error.message}`))
    }
    const timer = setTimeout(() => {
      finish(new Error(`Headless browser debugging port did not come up within ${timeoutMs} ms.\n${tail()}`))
    }, timeoutMs)
    child.stderr?.on('data', onData)
    child.once('exit', onExit)
    child.once('error', onError)
  })
}

class Cdp {
  private nextId = 1
  private pending = new Map<number, { resolve: (value: unknown) => void, reject: (error: Error) => void }>()
  constructor(private socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number, result?: unknown, error?: { message: string } }
      if (!message.id) {
        return
      }
      const waiter = this.pending.get(message.id)
      if (!waiter) {
        return
      }
      this.pending.delete(message.id)
      if (message.error) {
        waiter.reject(new Error(message.error.message))
      } else {
        waiter.resolve(message.result)
      }
    })
  }

  send(method: string, params: Record<string, unknown> = {}) {
    const id = this.nextId
    this.nextId += 1
    this.socket.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
    })
  }
}

async function connect(url: string) {
  const socket = new WebSocket(url)
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve())
    socket.addEventListener('error', () => reject(new Error('Could not open the browser debugging socket.')))
  })
  return new Cdp(socket)
}

type Layout = {
  copyBottom: number
  searchTop: number
  copyWidth: number
  listWidth: number
  descriptionLines: number
  searchWidth: number
  toolsWrap: string
  viewport: number
}

async function measure(cdp: Cdp, viewport: number, listWidth: number, inspector: boolean): Promise<Layout> {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await new Promise(resolve => setTimeout(resolve, 50))
  const expression = `(() => {
    const desk = document.getElementById('desk')
    desk.classList.toggle('has-inspector', ${inspector})
    const list = document.querySelector('.opp-desk-list')
    list.style.width = '${listWidth}px'
    const copy = document.querySelector('.opp-desk-copy').getBoundingClientRect()
    const search = document.querySelector('.opp-desk-search').getBoundingClientRect()
    const lead = document.querySelector('.opp-desk-lead')
    const range = document.createRange()
    range.selectNodeContents(lead)
    const tops = new Set([...range.getClientRects()].map(rect => Math.round(rect.top)))
    const tools = getComputedStyle(document.querySelector('.opp-desk-tools'))
    return {
      copyBottom: copy.bottom,
      searchTop: search.top,
      copyWidth: copy.width,
      listWidth: list.getBoundingClientRect().width,
      descriptionLines: tops.size,
      searchWidth: search.width,
      toolsWrap: tools.flexWrap,
      viewport: window.innerWidth,
    }
  })()`
  const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true }) as {
    result: { value: Layout }
  }
  return result.result.value
}

const browserPath = findBrowser()
// CI (GitHub sets CI=true) or SALES_BROWSER_TESTS=1 expects this test to run, so a
// missing browser fails clearly there instead of skipping silently.
const browserExpected = Boolean(process.env.CI) || process.env.SALES_BROWSER_TESTS === '1'

describe.runIf(!browserPath && browserExpected)('opportunities desk: header layout browser', () => {
  it('finds Chrome, Edge or Chromium', () => {
    throw new Error('No Chrome, Edge or Chromium found for the header layout test. Install one or set SALES_BROWSER_PATH.')
  })
})

let browser: ChildProcess | undefined
let profileDir = ''
let pageCdp: Cdp | undefined
let fixtureUrl = ''

describe.skipIf(!browserPath)('opportunities desk: header layout in a browser', () => {
  beforeAll(async () => {
    profileDir = mkdtempSync(join(tmpdir(), 'opp-head-'))
    const htmlPath = join(profileDir, 'header.html')
    writeFileSync(htmlPath, FIXTURE)
    fixtureUrl = pathToFileURL(htmlPath).href
    browser = spawn(browserPath!, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      // Linux CI runners may not allow Chrome's user-namespace sandbox. The page is a local fixture.
      // Small /dev/shm on CI containers can crash Chrome at start.
      ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
      // Port 0 lets Chrome pick a free port, so parallel runs never collide.
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      fixtureUrl,
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    const debugPort = await waitForDebugger(browser)
    // Keep draining Chrome's log so a full pipe never blocks it.
    browser.stderr?.resume()
    let page: { webSocketDebuggerUrl: string } | undefined
    for (let attempt = 0; attempt < 20 && !page; attempt += 1) {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json() as Array<{ type?: string, url?: string, webSocketDebuggerUrl: string }>
      page = targets.find(target => target.type === 'page' && target.webSocketDebuggerUrl)
      if (!page) {
        await new Promise(resolve => setTimeout(resolve, 150))
      }
    }
    if (!page) {
      throw new Error('Could not attach to the header fixture page.')
    }
    pageCdp = await connect(page.webSocketDebuggerUrl)
    await pageCdp.send('Runtime.enable')
    await pageCdp.send('Page.enable')
    await pageCdp.send('Page.navigate', { url: fixtureUrl })
    await new Promise(resolve => setTimeout(resolve, 300))
  }, 45000)

  afterAll(async () => {
    if (browser?.pid) {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        browser.kill()
      }
    }
    await new Promise(resolve => setTimeout(resolve, 300))
    if (profileDir) {
      try {
        rmSync(profileDir, { recursive: true, force: true })
      } catch {
        // Chrome can keep the profile locked briefly after exit.
      }
    }
  })

  it.each([
    { viewport: 1280, listWidth: 1008, inspector: false },
    { viewport: 1280, listWidth: 549, inspector: true },
    { viewport: 1440, listWidth: 1168, inspector: false },
    { viewport: 1440, listWidth: 654, inspector: true },
    { viewport: 1600, listWidth: 1328, inspector: false },
    { viewport: 1600, listWidth: 804, inspector: true },
  ])('at $viewport px with inspector $inspector the description stays above search and within two lines', async ({ viewport, listWidth, inspector }) => {
    const layout = await measure(pageCdp!, viewport, listWidth, inspector)
    expect(layout.viewport).toBe(viewport)
    expect(layout.copyBottom).toBeLessThanOrEqual(layout.searchTop + 1)
    expect(layout.copyWidth).toBeGreaterThan(layout.listWidth * 0.9)
    expect(layout.descriptionLines).toBeGreaterThan(0)
    expect(layout.descriptionLines).toBeLessThanOrEqual(2)
  })

  it('keeps the phone header stacked with a wrapping search row', async () => {
    const layout = await measure(pageCdp!, 390, 358, false)
    expect(layout.viewport).toBe(390)
    expect(layout.copyBottom).toBeLessThanOrEqual(layout.searchTop + 1)
    expect(layout.toolsWrap).toBe('wrap')
    expect(layout.searchWidth).toBeGreaterThan(200)
  })
})
