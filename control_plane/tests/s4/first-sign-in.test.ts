import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { eq } from 'drizzle-orm'
import * as h3 from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SHARED_BOOTSTRAP_PASSWORD_REFUSED } from '../../../packages/crm-core/lib/bootstrap-password'
import { isPermanentPasswordCompliant } from '../../../packages/crm-core/lib/password-policy'
import { createDb, setUseDbForTests } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { seedRegistry } from '../../server/database/seed'
import { environmentBackups, environments, operatorEvents } from '../../server/database/schema'
import { relaunchRegisteredEnvironment } from '../../server/services/docker-relaunch'
import { markFirstSignInHandedOver, readFirstPassword } from '../../server/services/first-sign-in'
import { restoreRegisteredEnvironment, upgradeRegisteredEnvironment } from '../../server/services/fleet-backup'
import { writeFleetBackupZip } from '../../server/services/fleet-backup-zip'
import { toEnvironmentView } from '../../server/services/observe'
import { patchEnvFileContents, readEnvValue } from '../../server/services/provision-env'
import { addExtraNonProdEnvironment, addProductInstance, createCustomerAccount } from '../../server/services/provision-registry'
import { provisionCustomerEnvironments, setLifecycleStatus } from '../../server/services/provision-runtime'
import { assignPublicHostname } from '../../server/services/public-hostname'
import { getRegisteredEnvironment, listRegisteredEnvironments } from '../../server/services/registry'

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawnSync: vi.fn() }
})

const OLD_IMAGE = `sha256:${'a'.repeat(64)}`
const NEW_IMAGE = `sha256:${'b'.repeat(64)}`
const SIGN_IN_KEYS = [
  'NUXT_AUTH_USERNAME',
  'NUXT_AUTH_EMAIL',
  'NUXT_AUTH_PASSWORD',
  'NUXT_AUTH_MUST_CHANGE_PASSWORD',
  'NUXT_AUTH_RESET_PASSWORD',
  'NUXT_SESSION_PASSWORD',
]

const cleanups: (() => void)[] = []

function docker(respond: (args: readonly string[]) => { status?: number, stdout?: string, stderr?: string } = () => ({})) {
  vi.mocked(spawnSync).mockImplementation(((_command: string, args: readonly string[]) => ({
    status: 0, stdout: '', stderr: '', ...respond(args),
  })) as never)
}

beforeEach(() => docker())

afterEach(() => {
  setUseDbForTests(undefined)
  vi.unstubAllGlobals()
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      cleanup()
    } catch {
      // sqlite unlock can lag on Windows
    }
  }
})

async function openFleet() {
  const root = join(tmpdir(), `first-sign-in-${randomUUID()}`)
  mkdirSync(root, { recursive: true })
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
  await migrateDatabase(url)
  await seedRegistry(url)
  const { client, db } = createDb(url)
  cleanups.push(() => client.close())
  const customer = await createCustomerAccount(db, {
    displayName: 'Nova',
    slug: 'nova',
    adminEmail: 'admin@nova.local',
    filesRoot: root,
  })
  async function add(productId: 'sales' | 'martial-arts') {
    const added = await addProductInstance(db, customer.customerId, { productId, filesRoot: root })
    for (const env of added.environments) {
      await pinEnvPath(env)
    }
    return added
  }
  // Fleet services resolve relative env paths against the process cwd; pin them to this test's folder.
  async function pinEnvPath(env: { id: string, envFileLocal: string }) {
    const path = join(root, env.envFileLocal)
    await db.update(environments).set({ envFileLocal: path, envFileExample: path }).where(eq(environments.id, env.id))
  }
  async function envFile(id: string) {
    const row = await getRegisteredEnvironment(db, id)
    return { path: row!.envFileLocal, contents: readFileSync(row!.envFileLocal, 'utf8') }
  }
  return { root, db, customer, add, pinEnvPath, envFile }
}

describe('first password of a new environment', () => {
  it('is different for every PROD, DEV, and extra environment, and is only in the settings file', async () => {
    const fleet = await openFleet()
    const sales = await fleet.add('sales')
    const martialArts = await fleet.add('martial-arts')
    const extra = await addExtraNonProdEnvironment(fleet.db, sales.productInstanceId, {
      type: 'STAGE', displayName: 'STAGE', filesRoot: fleet.root,
    })
    await fleet.pinEnvPath(extra)
    const created = [...sales.environments, ...martialArts.environments, extra]
    const passwords: string[] = []
    for (const env of created) {
      const { contents } = await fleet.envFile(env.id)
      passwords.push(readEnvValue(contents, 'NUXT_AUTH_PASSWORD'))
      expect(readEnvValue(contents, 'NUXT_AUTH_USERNAME')).toBe('admin')
      expect(readEnvValue(contents, 'NUXT_AUTH_MUST_CHANGE_PASSWORD')).toBe('true')
      await setLifecycleStatus(fleet.db, env.id, 'ready')
      expect(await readFirstPassword(fleet.db, env.id)).toEqual({ password: passwords.at(-1) })
    }
    expect(new Set(passwords).size).toBe(5)
    expect(passwords.every(isPermanentPasswordCompliant)).toBe(true)

    await markFirstSignInHandedOver(fleet.db, extra.id)
    const rows = await listRegisteredEnvironments(fleet.db)
    const everythingElse = JSON.stringify([
      sales, martialArts, extra,
      await fleet.db.select().from(environments),
      await fleet.db.select().from(operatorEvents),
      rows.map(row => toEnvironmentView(row, 'running', true)),
    ])
    for (const password of passwords) {
      expect(everythingElse).not.toContain(password)
    }
  })

  it('survives a failed provisioning and its retry, and is removed from the stored error', async () => {
    const fleet = await openFleet()
    const sales = await fleet.add('sales')
    const env = sales.environments[0]!
    const password = readEnvValue((await fleet.envFile(env.id)).contents, 'NUXT_AUTH_PASSWORD')
    const sha = 'c'.repeat(12)
    docker((args) => {
      if (args[0] === 'compose') {
        return { status: 1, stderr: `bad line NUXT_AUTH_PASSWORD=\\"${password}\\" and NUXT_AUTH_PASSWORD="${password}"` }
      }
      if (args.includes('rev-parse')) {
        return { stdout: sha }
      }
      if (args[0] === 'image') {
        return { stdout: args.some(arg => arg.includes('.Config.Env')) ? `RELEASE_ID=${sha}` : OLD_IMAGE }
      }
      return {}
    })
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const [result] = await provisionCustomerEnvironments(fleet.db, fleet.customer.customerId, fleet.root, [env.id])
      expect(result?.status).toBe('failed')
      const row = await getRegisteredEnvironment(fleet.db, env.id)
      expect(row?.provisionError).toContain('bad line')
      expect(row?.provisionError).not.toContain(password)
      expect(readEnvValue((await fleet.envFile(env.id)).contents, 'NUXT_AUTH_PASSWORD')).toBe(password)
    }
  })

  it('is marked as handed over in the Control Plane only, and can still be read', async () => {
    const fleet = await openFleet()
    const env = (await fleet.add('sales')).environments[0]!
    await setLifecycleStatus(fleet.db, env.id, 'ready')
    const before = await fleet.envFile(env.id)
    vi.mocked(spawnSync).mockClear()
    const { handedOverAt } = await markFirstSignInHandedOver(fleet.db, env.id)
    expect(await markFirstSignInHandedOver(fleet.db, env.id)).toEqual({ handedOverAt })
    expect((await getRegisteredEnvironment(fleet.db, env.id))?.firstSignInHandedOverAt).toBe(handedOverAt)
    expect((await fleet.envFile(env.id)).contents).toBe(before.contents)
    expect(spawnSync).not.toHaveBeenCalled()
    expect((await readFirstPassword(fleet.db, env.id)).password).toBe(readEnvValue(before.contents, 'NUXT_AUTH_PASSWORD'))
  })
})

describe('first password over HTTP', () => {
  it('answers the operator machine only, like the rest of the Control Plane', async () => {
    const fleet = await openFleet()
    const env = (await fleet.add('sales')).environments[0]!
    await setLifecycleStatus(fleet.db, env.id, 'ready')
    const password = readEnvValue((await fleet.envFile(env.id)).contents, 'NUXT_AUTH_PASSWORD')
    setUseDbForTests(fleet.db)
    for (const name of ['defineEventHandler', 'createError', 'getHeader', 'getRouterParam', 'setResponseHeader'] as const) {
      vi.stubGlobal(name, h3[name])
    }
    const guard = (await import('../../server/middleware/01.loopback')).default
    const show = (await import('../../server/api/environments/[id]/first-sign-in/show.post')).default
    const app = h3.createApp()
    app.use(guard)
    app.use(h3.createRouter().post('/api/environments/:id/first-sign-in/show', show))
    const handler = h3.toNodeListener(app)
    let peer = '127.0.0.1'
    const server = createServer((req, res) => {
      Object.defineProperty(req.socket, 'remoteAddress', { value: peer, configurable: true })
      handler(req, res)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(() => server.close())
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/environments/${env.id}/first-sign-in/show`

    const local = await fetch(url, { method: 'POST' })
    expect(local.status).toBe(200)
    expect(local.headers.get('cache-control')).toBe('no-store')
    expect(await local.json()).toEqual({ password })

    peer = '192.168.0.13'
    const remote = await fetch(url, { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1' } })
    expect(remote.status).toBe(403)
    expect(await remote.text()).not.toContain(password)
  })
})

describe('environment made before this change', () => {
  it('shows no password, whatever its settings file holds', async () => {
    const fleet = await openFleet()
    const lab = (await listRegisteredEnvironments(fleet.db)).find(row => row.slug === 'lab-acme-prod')!
    expect(lab.firstSignIn).toBe('shared')
    const env = (await fleet.add('sales')).environments[0]!
    await setLifecycleStatus(fleet.db, env.id, 'ready')
    await fleet.db.update(environments).set({ firstSignIn: 'shared' }).where(eq(environments.id, env.id))
    await expect(readFirstPassword(fleet.db, env.id)).rejects.toThrow(/earlier shared first sign-in/)
  })

  it('that never finished setting up fails with what to do, and is provisioned once it has an own password', async () => {
    const fleet = await openFleet()
    const prod = (await fleet.add('sales')).environments.find(env => env.type === 'PROD')!
    const { path, contents } = await fleet.envFile(prod.id)
    writeFileSync(path, patchEnvFileContents(contents, { NUXT_AUTH_PASSWORD: 'setup' }))
    await fleet.db.update(environments).set({ firstSignIn: 'shared', lifecycleStatus: 'failed' }).where(eq(environments.id, prod.id))
    const password = async () => readEnvValue((await fleet.envFile(prod.id)).contents, 'NUXT_AUTH_PASSWORD')
    const sha = 'c'.repeat(12)
    docker((args) => {
      if (args.includes('rev-parse')) {
        return { stdout: sha }
      }
      if (args[0] === 'image') {
        return { stdout: args.some(arg => arg.includes('.Config.Env')) ? `RELEASE_ID=${sha}` : OLD_IMAGE }
      }
      return args[0] === 'logs' ? { stderr: `[sales] startup initialization failed\n${SHARED_BOOTSTRAP_PASSWORD_REFUSED}\n` } : {}
    })
    // The container is up only when its startup had an own password to seed.
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (await password() === 'setup') {
        throw new Error('connection refused')
      }
      return Response.json({ ok: true, database: 'reachable' })
    }))
    const retry = () => provisionCustomerEnvironments(fleet.db, fleet.customer.customerId, fleet.root, [prod.id])

    expect((await retry())[0]?.status).toBe('failed')
    const error = (await getRegisteredEnvironment(fleet.db, prod.id))?.provisionError
    expect(error).toContain('Set NUXT_AUTH_PASSWORD in the settings file of this environment to an own first password')
    expect(error).toContain(path)
    expect(await password()).toBe('setup')

    writeFileSync(path, patchEnvFileContents((await fleet.envFile(prod.id)).contents, { NUXT_AUTH_PASSWORD: 'OwnFirstPass1!' }))
    expect((await retry())[0]?.status).toBe('ready')
    expect(await password()).toBe('OwnFirstPass1!')
  })

  it('keeps its sign-in settings through an address change, relaunch, upgrade, and restore', async () => {
    const fleet = await openFleet()
    const added = await fleet.add('sales')
    const dev = added.environments.find(env => env.type === 'DEV')!
    const prod = added.environments.find(env => env.type === 'PROD')!
    const oldRef = `crm-sales@${OLD_IMAGE}`
    const newRef = `crm-sales@${NEW_IMAGE}`
    for (const env of [dev, prod]) {
      const { path, contents } = await fleet.envFile(env.id)
      const isDev = env.id === dev.id
      writeFileSync(path, patchEnvFileContents(contents, {
        NUXT_AUTH_PASSWORD: 'setup',
        RELEASE_ID: isDev ? 'old@aaaaaaaaaaaa' : 'new@bbbbbbbbbbbb',
        EXPECTED_IMAGE: isDev ? oldRef : newRef,
      }))
      await fleet.db.update(environments)
        .set({ firstSignIn: 'shared', lifecycleStatus: 'ready', expectedImage: isDev ? oldRef : newRef })
        .where(eq(environments.id, env.id))
    }
    const signIn = async () => {
      const { contents } = await fleet.envFile(dev.id)
      return Object.fromEntries(SIGN_IN_KEYS.map(key => [key, readEnvValue(contents, key)]))
    }
    const before = await signIn()
    expect(before.NUXT_AUTH_PASSWORD).toBe('setup')

    let running = OLD_IMAGE
    docker((args) => {
      if (args[0] === 'compose' && args.includes('--force-recreate')) {
        running = readEnvValue(readFileSync(args[args.indexOf('--env-file') + 1]!, 'utf8'), 'EXPECTED_IMAGE').split('@')[1]!
      }
      if (args.includes('{{.State.Running}}')) {
        return { stdout: 'true' }
      }
      return args.includes('{{.Image}}') ? { stdout: running } : {}
    })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, database: 'reachable' })))

    await assignPublicHostname(fleet.db, dev.id, 'dev-nova.example.com', {
      filesRoot: fleet.root, edgeDir: join(fleet.root, 'edge'), relaunch: false, certificate: false,
    })
    expect(readEnvValue((await fleet.envFile(dev.id)).contents, 'NUXT_PUBLIC_ORIGIN')).toBe('https://dev-nova.example.com')
    expect(await signIn()).toEqual(before)

    const row = (await getRegisteredEnvironment(fleet.db, dev.id))!
    relaunchRegisteredEnvironment(row)
    expect(await signIn()).toEqual(before)

    const zipPath = join(fleet.root, 'data', 'backups', 'dev.zip')
    const sqlitePath = join(fleet.root, 'app.sqlite')
    writeFileSync(sqlitePath, 'sqlite')
    const createdAt = new Date().toISOString()
    const { bytes } = await writeFleetBackupZip({
      zipPath, sqlitePath, sqliteFilename: 'app.sqlite', uploadsDir: join(fleet.root, 'uploads'), createdAt,
      customerId: row.customer.id, customerSlug: row.customer.slug, customerDisplayName: row.customer.displayName,
      environmentId: row.id, environmentSlug: row.slug, environmentDisplayName: row.displayName,
      environmentType: row.type, containerName: row.containerName, timeZone: row.customer.timezone,
    })
    await fleet.db.insert(environmentBackups).values({
      id: 'backup', environmentId: row.id, customerId: row.customer.id, createdAt, bytes, zipPath, sqliteFilename: 'app.sqlite',
    })

    const upgraded = await upgradeRegisteredEnvironment(fleet.db, dev.id, newRef)
    expect(upgraded.expectedImage).toBe(newRef)
    expect(readEnvValue((await fleet.envFile(dev.id)).contents, 'EXPECTED_IMAGE')).toBe(newRef)
    expect(await signIn()).toEqual(before)

    const beforeRestore = (await fleet.envFile(dev.id)).contents
    const restored = await restoreRegisteredEnvironment(fleet.db, dev.id, true, 'backup', fleet.root)
    expect(restored.kind).toBe('rollback')
    expect((await fleet.envFile(dev.id)).contents).toBe(beforeRestore)
    expect((await getRegisteredEnvironment(fleet.db, dev.id))?.firstSignIn).toBe('shared')
  })
})
