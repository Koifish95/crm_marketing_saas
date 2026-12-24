import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { seedRegistry } from '../../server/database/seed'
import { setProductionEdgeDockerForTests } from '../../server/services/production-edge'
import { addProductInstance, createCustomerAccount } from '../../server/services/provision-registry'
import { provisionCustomerEnvironments } from '../../server/services/provision-runtime'
import { listRegisteredEnvironments } from '../../server/services/registry'

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawnSync: vi.fn() }
})

const roots: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  setProductionEdgeDockerForTests(null)
  for (const root of roots.splice(0)) {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      // Windows can hold the sqlite file briefly.
    }
  }
})

/** Git and Docker as a clean checkout with a built image. `onUp` sees each container start. */
function fakeCommands(onUp: () => void) {
  vi.mocked(spawnSync).mockImplementation(((command: string, args: string[]) => {
    const line = [command, ...args].join(' ')
    if (/ compose .* up /.test(`${line} `)) {
      onUp()
    }
    const stdout = line.startsWith('git rev-parse')
      ? 'abcdef123456\n'
      : line.includes('{{.Id}}')
        ? `sha256:${'a'.repeat(64)}\n`
        : line.includes('.Config.Env') ? 'RELEASE_ID=abcdef123456\n' : ''
    return { status: 0, stdout, stderr: '', pid: 1, output: [], signal: null }
  }) as unknown as typeof spawnSync)
}

describe('provisioning when the edge refuses the hostname', () => {
  it('starts the environment on its local address, with nothing left of the refused one', async () => {
    const root = mkdtempSync(join(tmpdir(), `provision-edge-${randomUUID()}-`))
    roots.push(root)
    const edgeDir = join(root, 'edge')
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    vi.stubEnv('HOSTING_NODE_NAME', 'vps-1')
    vi.stubEnv('HOSTING_NODE_KIND', 'vps')
    vi.stubEnv('EDGE_ROOT', edgeDir)
    vi.stubEnv('PUBLIC_BASE_DOMAIN', 'example.com')
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => ({ ok: false, output: 'nginx: configuration file test failed' }),
      nginxReload: () => ({ ok: true, output: '' }),
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, database: 'reachable' }), { status: 200 })))

    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, { displayName: 'Nova BJJ', slug: 'nova-bjj', adminEmail: 'admin@nova.local', filesRoot: root })
      const added = await addProductInstance(db, account.customerId, { productId: 'sales', filesRoot: root })
      const prodId = added.environments.find(env => env.type === 'PROD')!.id
      const read = async () => (await listRegisteredEnvironments(db)).find(row => row.id === prodId)!
      const before = await read()
      const origin = () => readFileSync(join(root, before.envFileLocal), 'utf8').match(/^NUXT_PUBLIC_ORIGIN=.*$/m)?.[0]
      const originBefore = origin()
      const startedWith: (string | undefined)[] = []
      fakeCommands(() => startedWith.push(origin()))

      const [result] = await provisionCustomerEnvironments(db, account.customerId, root, [prodId])

      expect(result).toMatchObject({ id: prodId, status: 'ready' })
      expect(startedWith).toEqual([originBefore])
      const after = await read()
      expect(after.publicHostname).toBeNull()
      expect(after.accessUrl).toBe(before.accessUrl)
      expect(readFileSync(join(root, before.envFileLocal), 'utf8')).not.toContain('nova-bjj.example.com')
      expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
    } finally {
      client.close()
    }
  })
})
