import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { restrictSettingsFile, statePathFor, windowsSddlAllowsOthers } from './outside-check.mjs'
import { makeCerts, opensslBin, resolveOpenssl } from './outside-check-certs.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const SCRIPT = join(here, 'outside-check.mjs')
const KEY = 're_test_key_never_print'

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()))
}

let certs
let certDir

before(() => {
  certDir = mkdtempSync(join(tmpdir(), 'outside-check-certs-'))
  certs = makeCerts(certDir)
})

after(() => {
  // Temp certs stay in the OS temp dir; nothing in the repo.
})

async function withStandins(fn) {
  const mail = []
  let mailStatus = 200
  let mailTruncate = false
  const sites = {
    a: { up: true, delayMs: 0, truncate: false, dripMs: 0 },
    b: { up: true, delayMs: 0, truncate: false, dripMs: 0 },
  }
  let internetUp = true

  const appHandler = (name) => (req, res) => {
    const send = () => {
      if (!sites[name].up) {
        res.writeHead(503, { 'content-type': 'text/plain' })
        res.end('down')
        return
      }
      if (sites[name].truncate) {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': '40' })
        res.write('{"ok":')
        setTimeout(() => req.socket.destroy(), 20)
        return
      }
      if (sites[name].dripMs) {
        res.writeHead(200, { 'content-type': 'application/json' })
        const timer = setInterval(() => res.write(' '), 1500)
        setTimeout(() => {
          clearInterval(timer)
          res.end(JSON.stringify({ ok: true, app: name }))
        }, sites[name].dripMs)
        return
      }
      if (req.url === '/api/health') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, app: name }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('site')
    }
    if (sites[name].delayMs) setTimeout(send, sites[name].delayMs)
    else send()
  }

  const siteA = https.createServer({ key: certs.key, cert: certs.cert }, appHandler('a'))
  const siteB = https.createServer({ key: certs.key, cert: certs.cert }, appHandler('b'))
  const expired = https.createServer({ key: certs.expiredKey, cert: certs.expiredCert }, (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  const net1 = https.createServer({ key: certs.key, cert: certs.cert }, (req, res) => {
    if (!internetUp) {
      req.socket.destroy()
      return
    }
    res.writeHead(200)
    res.end('net1')
  })
  const net2 = https.createServer({ key: certs.key, cert: certs.cert }, (req, res) => {
    if (!internetUp) {
      req.socket.destroy()
      return
    }
    res.writeHead(200)
    res.end('net2')
  })
  const mailServer = http.createServer((req, res) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => {
      mail.push({
        statusWanted: mailStatus,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      const payload = mailStatus < 300 ? '{"id":"test"}' : '{"error":"no"}'
      res.writeHead(mailStatus, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) })
      if (mailTruncate) {
        res.write('{"id":')
        setTimeout(() => req.socket.destroy(), 20)
        return
      }
      res.end(payload)
    })
  })

  const ports = {
    a: await listen(siteA),
    b: await listen(siteB),
    expired: await listen(expired),
    net1: await listen(net1),
    net2: await listen(net2),
    mail: await listen(mailServer),
  }

  const work = mkdtempSync(join(tmpdir(), 'outside-check-run-'))
  const settingsPath = join(work, 'outside-check.json')

  function writeSettings(addresses) {
    writeFileSync(settingsPath, `${JSON.stringify({
      addresses,
      to: 'operator@example.com',
      from: 'Nuxxion Alerts <alerts@example.com>',
      apiKey: KEY,
    }, null, 2)}\n`)
    restrictSettingsFile(settingsPath)
    if (process.platform !== 'win32') chmodSync(settingsPath, 0o600)
  }

  function env(extra = {}) {
    return {
      ...process.env,
      NODE_EXTRA_CA_CERTS: join(certDir, 'ca.pem'),
      OUTSIDE_CHECK_MAIL_URL: `http://127.0.0.1:${ports.mail}/emails`,
      OUTSIDE_CHECK_INTERNET_CHECKS: `https://127.0.0.1:${ports.net1},https://127.0.0.1:${ports.net2}`,
      ...extra,
    }
  }

  // spawnSync would block this process's event loop, so the local HTTPS stand-ins could not answer.
  function run(args = [], extraEnv = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [SCRIPT, '--settings', settingsPath, ...args], {
        env: env(extraEnv),
      })
      let stdout = ''
      let stderr = ''
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error(`outside-check timed out\n${stdout}\n${stderr}`))
      }, 25_000)
      child.stdout.on('data', chunk => { stdout += chunk })
      child.stderr.on('data', chunk => { stderr += chunk })
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('close', (status) => {
        clearTimeout(timer)
        resolve({ status, stdout, stderr })
      })
    })
  }

  try {
    await fn({
      mail,
      sites,
      ports,
      settingsPath,
      work,
      writeSettings,
      run,
      setMailStatus(status) { mailStatus = status },
      setMailTruncate(cut) { mailTruncate = cut },
      setInternet(up) { internetUp = up },
      parsedMail() {
        return mail.map(item => JSON.parse(item.body))
      },
    })
  } finally {
    await Promise.all([siteA, siteB, expired, net1, net2, mailServer].map(closeServer))
  }
}

function combined(result) {
  return `${result.stdout}\n${result.stderr}`
}

function assertNoKey(result) {
  assert.equal(combined(result).includes(KEY), false)
}

test('makeCerts creates an expired stand-in without OpenSSL 3.2 x509 date flags', () => {
  const real = resolveOpenssl(opensslBin())
  const shimDir = mkdtempSync(join(tmpdir(), 'outside-check-openssl-shim-'))
  if (process.platform === 'win32') {
    writeFileSync(join(shimDir, 'openssl.cmd'), `@echo off
for %%A in (%*) do (
  if /I "%%~A"=="-not_before" (
    echo x509: Use -help for summary. 1>&2
    exit /b 1
  )
  if /I "%%~A"=="-not_after" (
    echo x509: Use -help for summary. 1>&2
    exit /b 1
  )
)
"${real}" %*
`)
  } else {
    const shim = join(shimDir, 'openssl')
    writeFileSync(shim, `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-not_before" ] || [ "$arg" = "-not_after" ]; then
    echo "x509: Use -help for summary." >&2
    exit 1
  fi
done
exec "${real}" "$@"
`)
    chmodSync(shim, 0o755)
  }

  const shim = process.platform === 'win32' ? join(shimDir, 'openssl.cmd') : join(shimDir, 'openssl')
  const child = join(shimDir, 'make-certs.mjs')
  writeFileSync(child, `import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { X509Certificate } from 'node:crypto'
import { makeCerts } from ${JSON.stringify(pathToFileURL(join(here, 'outside-check-certs.mjs')).href)}

const dir = mkdtempSync(join(tmpdir(), 'outside-check-openssl30-'))
const certs = makeCerts(dir)
const expired = new X509Certificate(certs.expiredCert)
const current = new X509Certificate(certs.cert)
if (Date.parse(expired.validTo) >= Date.now()) {
  throw new Error('expired stand-in is still valid: ' + expired.validTo)
}
if (Date.parse(current.validTo) <= Date.now()) {
  throw new Error('current stand-in is already expired: ' + current.validTo)
}
`)

  const env = { ...process.env, OUTSIDE_CHECK_TEST_OPENSSL: shim }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, [child], {
    encoding: 'utf8',
    env,
    timeout: 30_000,
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test('one failure does not send mail', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    const result = await ctx.run()
    assert.equal(result.status, 0, combined(result))
    assert.equal(ctx.mail.length, 0)
    assertNoKey(result)
  })
})

test('two failures in a row send one email naming what does not answer and since when', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    assert.equal((await ctx.run()).status, 0)
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
    const payload = ctx.parsedMail()[0]
    assert.match(payload.subject, /whole server looks down|does not answer/)
    assert.match(payload.text, /does not answer/)
    assert.match(payload.text, /since /)
    assert.match(payload.text, /\/api\/health/)
    assert.equal(payload.to[0], 'operator@example.com')
    const third = await ctx.run()
    assert.equal(third.status, 0, combined(third))
    assert.equal(ctx.mail.length, 1)
    assertNoKey(second)
  })
})

test('recovery sends one email when the address answers again', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run()
    await ctx.run()
    assert.equal(ctx.mail.length, 1)
    ctx.sites.a.up = true
    const recovered = await ctx.run()
    assert.equal(recovered.status, 0, combined(recovered))
    assert.equal(ctx.mail.length, 2)
    assert.match(ctx.parsedMail()[1].subject, /answers again/)
    await ctx.run()
    assert.equal(ctx.mail.length, 2)
  })
})

test('when every address fails the email says the whole server looks down', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([
      { url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' },
      { url: `https://127.0.0.1:${ctx.ports.b}`, kind: 'site' },
    ])
    ctx.sites.a.up = false
    ctx.sites.b.up = false
    await ctx.run()
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
    assert.match(ctx.parsedMail()[0].text, /whole server looks down/)
    assert.match(ctx.parsedMail()[0].subject, /whole server looks down/)
  })
})

test('own connection down records it and sends nothing', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    ctx.setInternet(false)
    const first = await ctx.run()
    const second = await ctx.run()
    assert.equal(first.status, 0, combined(first))
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 0)
    assert.match(combined(first), /Own internet connection failed/)
    const state = JSON.parse(readFileSync(statePathFor(ctx.settingsPath), 'utf8'))
    assert.equal(state.ownConnection.ok, false)
    assert.ok(state.ownConnection.at)
  })
})

test('an expired certificate counts as a failure', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.expired}`, kind: 'app' }])
    const first = await ctx.run()
    assert.equal(first.status, 0, combined(first))
    assert.match(combined(first), /down/)
    assert.equal(ctx.mail.length, 0)
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
    assert.match(ctx.parsedMail()[0].text, /does not answer/)
  })
})

test('a damaged state file is treated as a first run', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    writeFileSync(statePathFor(ctx.settingsPath), '{not json')
    const result = await ctx.run()
    assert.equal(result.status, 0, combined(result))
    assert.equal(ctx.mail.length, 0)
    const state = JSON.parse(readFileSync(statePathFor(ctx.settingsPath), 'utf8'))
    const entry = state.addresses[`https://127.0.0.1:${ctx.ports.a}`]
    assert.equal(entry.consecutiveFailures, 1)
  })
})

test('a failed send is reported and retried on the next run', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run()
    ctx.setMailStatus(500)
    const failed = await ctx.run()
    assert.equal(failed.status, 1, combined(failed))
    assert.match(combined(failed), /not accepted/)
    assert.equal(ctx.mail.length, 1)
    ctx.setMailStatus(200)
    const retry = await ctx.run()
    assert.equal(retry.status, 0, combined(retry))
    assert.equal(ctx.mail.length, 2)
    assert.match(ctx.parsedMail()[1].text, /does not answer/)
    assertNoKey(failed)
  })
})

test('a reminder is sent after 24 hours still down', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run([], { OUTSIDE_CHECK_NOW: '2026-12-24T12:00:00.000Z' })
    await ctx.run([], { OUTSIDE_CHECK_NOW: '2026-12-24T12:05:00.000Z' })
    assert.equal(ctx.mail.length, 1)
    await ctx.run([], { OUTSIDE_CHECK_NOW: '2026-12-25T12:05:00.000Z' })
    assert.equal(ctx.mail.length, 2)
    assert.match(ctx.parsedMail()[1].subject, /reminder/)
  })
})

test('--dry-run prints what it would send and does not mail', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run()
    const dry = await ctx.run(['--dry-run'])
    assert.equal(dry.status, 0, combined(dry))
    assert.match(combined(dry), /Would send:/)
    assert.equal(ctx.mail.length, 0)
    assertNoKey(dry)
  })
})

test('--test sends one test email and says whether it was accepted', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    const ok = await ctx.run(['--test'])
    assert.equal(ok.status, 0, combined(ok))
    assert.match(combined(ok), /Test email accepted/)
    assert.equal(ctx.mail.length, 1)
    ctx.setMailStatus(500)
    const bad = await ctx.run(['--test'])
    assert.equal(bad.status, 1, combined(bad))
    assert.match(combined(bad), /not accepted/)
    assertNoKey(ok)
    assertNoKey(bad)
  })
})

test('two runs at the same time do not send twice', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run()
    ctx.sites.a.delayMs = 400
    const [one, two] = await Promise.all([ctx.run(), ctx.run()])
    assert.equal(one.status, 0, combined(one))
    assert.equal(two.status, 0, combined(two))
    assert.equal(ctx.mail.length, 1)
    const texts = `${combined(one)}\n${combined(two)}`
    assert.match(texts, /Another outside check is already running/)
  })
})

test('settings other users can read are refused where the system can tell', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    if (process.platform === 'win32') {
      spawnSync('icacls', [ctx.settingsPath, '/grant', 'Everyone:(R)'], { encoding: 'utf8' })
    } else {
      chmodSync(ctx.settingsPath, 0o644)
    }
    const result = await ctx.run()
    assert.equal(result.status, 1)
    assert.match(combined(result), /other users/)
    assert.equal(ctx.mail.length, 0)
    assertNoKey(result)
  })
})

test('Windows settings another named account can read are refused', async (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows ACL check')
    return
  }
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    const granted = spawnSync('icacls', [ctx.settingsPath, '/grant', 'Guest:(R)'], { encoding: 'utf8' })
    assert.equal(granted.status, 0, granted.stderr || granted.stdout)
    const result = await ctx.run()
    assert.equal(result.status, 1, combined(result))
    assert.match(combined(result), /other users/)
    assert.equal(ctx.mail.length, 0)
    assertNoKey(result)
  })
})

test('Windows settings BUILTIN Users can read are refused', async (t) => {
  if (process.platform !== 'win32') {
    t.skip('Windows ACL check')
    return
  }
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    const granted = spawnSync('icacls', [ctx.settingsPath, '/grant', '*S-1-5-32-545:(R)'], { encoding: 'utf8' })
    assert.equal(granted.status, 0, granted.stderr || granted.stdout)
    const result = await ctx.run()
    assert.equal(result.status, 1, combined(result))
    assert.match(combined(result), /other users/)
    assert.equal(ctx.mail.length, 0)
    assertNoKey(result)
  })
})

test('a truncated HTTPS body counts as a failure and does not hang', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.truncate = true
    const first = await ctx.run()
    assert.equal(first.status, 0, combined(first))
    assert.match(combined(first), /down/)
    assert.equal(ctx.mail.length, 0)
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
    assert.match(ctx.parsedMail()[0].text, /does not answer/)
  })
})

test('an answer that takes longer than 10 seconds fails even if the socket stays busy', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.dripMs = 12_000
    const started = Date.now()
    const first = await ctx.run()
    assert.ok(Date.now() - started < 16_000, combined(first))
    assert.equal(first.status, 0, combined(first))
    assert.match(combined(first), /down/)
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
  })
})

test('a truncated mail reply after acceptance still records the alert', async () => {
  await withStandins(async (ctx) => {
    ctx.writeSettings([{ url: `https://127.0.0.1:${ctx.ports.a}`, kind: 'app' }])
    ctx.sites.a.up = false
    await ctx.run()
    ctx.setMailTruncate(true)
    const second = await ctx.run()
    assert.equal(second.status, 0, combined(second))
    assert.equal(ctx.mail.length, 1)
    ctx.setMailTruncate(false)
    const third = await ctx.run()
    assert.equal(third.status, 0, combined(third))
    assert.equal(ctx.mail.length, 1)
    assertNoKey(second)
  })
})

test('Windows SDDL treats well-known groups, named accounts, and unreadable ACLs as other readers', () => {
  const me = 'S-1-5-21-1-2-3-1001'
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;0x12019f;;;${me})\n`, me), false)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FA;;;SY)(A;;0x12019f;;;${me})\n`, me), false)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FR;;;WD)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FR;;;BU)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FR;;;AU)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FR;;;LG)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FA;;;BA)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;FR;;;S-1-5-21-9-9-9-1002)(A;;0x12019f;;;${me})\n`, me), true)
  assert.equal(windowsSddlAllowsOthers('file.json\nD:NO_ACCESS_CONTROL\n', me), true)
  assert.equal(windowsSddlAllowsOthers('', me), true)
  assert.equal(windowsSddlAllowsOthers(`file.json\nD:PAI(A;;0x12019f;;;${me})\n`, ''), true)
})
