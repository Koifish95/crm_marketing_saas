import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  renderNginxConf,
  setProductionEdgeDockerForTests,
  writeProductionEdge,
} from '../../server/services/production-edge'
import { generateProductionEdgeFilesFromRegistry, applyProductionEdge } from '../../server/services/production-edge-sync'
import {
  isMarketingSiteHostname,
  marketingSitePort,
  readMarketingSiteEdge,
} from '../../server/services/marketing-site-edge'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { seedRegistry } from '../../server/database/seed'
import { addProductInstance, createCustomerAccount } from '../../server/services/provision-registry'
import { assignPublicHostname, HostnameError } from '../../server/services/public-hostname'
import { listRegisteredEnvironments } from '../../server/services/registry'
import type { CertificateIssuer } from '../../server/services/edge-certificate'

const roots: string[] = []

afterEach(() => {
  delete process.env.HOSTING_NODE_NAME
  delete process.env.HOSTING_NODE_KIND
  delete process.env.EDGE_ROOT
  delete process.env.EDGE_PROXY_MODE
  delete process.env.MARKETING_SITE_HOSTNAMES
  delete process.env.MARKETING_SITE_PORT
  delete process.env.EDGE_AUTO_CERT
  setProductionEdgeDockerForTests(null)
  for (const root of roots.splice(0)) {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      // Windows can hold files briefly.
    }
  }
})

function tmpRoot() {
  const root = mkdtempSync(join(tmpdir(), `marketing-edge-${randomUUID()}-`))
  roots.push(root)
  return root
}

const customerRoutes = [
  { hostname: 'academy-a.example.com', hostPort: 52200, productId: 'martial-arts' },
  { hostname: 'sales-a.example.com', hostPort: 52220, productId: 'sales' },
]

const fakeIssuer: CertificateIssuer = (hostname, edgeDir) => {
  const dir = join(edgeDir, 'certs', hostname)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'fullchain.pem'), 'cert')
  writeFileSync(join(dir, 'privkey.pem'), 'key')
  return { ok: true, message: 'issued' }
}

describe('marketing site edge settings', () => {
  it('treats a blank hostname list as unset and defaults the port to 52050', () => {
    expect(readMarketingSiteEdge({})).toBeNull()
    expect(readMarketingSiteEdge({ MARKETING_SITE_HOSTNAMES: '  ' })).toBeNull()
    expect(marketingSitePort(undefined)).toBe(52050)
    expect(readMarketingSiteEdge({ MARKETING_SITE_HOSTNAMES: 'nuxxion.com, www.nuxxion.com' })).toEqual({
      hostnames: ['nuxxion.com', 'www.nuxxion.com'],
      canonical: 'nuxxion.com',
      port: 52050,
    })
  })

  it('refuses the Control Plane port and the customer port range', () => {
    expect(() => marketingSitePort('52100')).toThrow(/Control Plane port/)
    expect(() => marketingSitePort('52200')).toThrow(/customer range 52200/)
    expect(() => marketingSitePort('52299')).toThrow(/customer range 52200/)
  })
})

describe('marketing site nginx generation', () => {
  it('leaves the generated file identical when MARKETING_SITE_HOSTNAMES is blank', () => {
    const previous = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'nginx-customer-only.conf'),
      'utf8',
    )
    process.env.MARKETING_SITE_HOSTNAMES = ''
    process.env.MARKETING_SITE_PORT = '52050'
    const blank = renderNginxConf({
      routes: customerRoutes,
      proxyMode: 'host-network',
      hasCertificate: hostname => hostname === 'academy-a.example.com',
      marketingSite: readMarketingSiteEdge(),
    })
    expect(blank.replaceAll('\r\n', '\n')).toBe(previous.replaceAll('\r\n', '\n'))
    expect(blank).toContain('includeSubDomains')
    expect(blank).not.toContain('server_name nuxxion.com')
    expect(blank).not.toContain('proxy_pass http://127.0.0.1:52050')
  })

  it('proxies the canonical name and redirects every other listed name, keeping path and query', () => {
    const conf = renderNginxConf({
      routes: customerRoutes,
      proxyMode: 'host-network',
      hasCertificate: () => true,
      marketingSite: {
        hostnames: ['nuxxion.com', 'www.nuxxion.com'],
        canonical: 'nuxxion.com',
        port: 52050,
      },
    })
    expect(conf).toContain('server_name nuxxion.com')
    expect(conf).toContain('proxy_pass http://127.0.0.1:52050')
    expect(conf).toContain('server_name www.nuxxion.com')
    expect(conf).toContain('return 301 https://nuxxion.com$request_uri')
    expect(conf).toContain('add_header Strict-Transport-Security "max-age=31536000" always')
    expect(conf).toContain('add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always')
    const siteHsts = [...conf.matchAll(/server_name nuxxion.com[\s\S]*?add_header Strict-Transport-Security "([^"]+)"/g)]
    expect(siteHsts.some(match => match[1] === 'max-age=31536000')).toBe(true)
    expect(conf).toContain('server_name academy-a.example.com')
    expect(conf).toContain('proxy_pass http://127.0.0.1:52200')
  })

  it('keeps the site block after later regenerations that drop a customer hostname', () => {
    process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com,www.nuxxion.com'
    const edgeDir = join(tmpRoot(), 'edge')
    for (const hostname of ['keep.example.com', 'gone.example.com', 'renamed.example.com', 'nuxxion.com', 'www.nuxxion.com']) {
      fakeIssuer(hostname, edgeDir)
    }
    generateProductionEdgeFilesFromRegistry([
      { type: 'PROD', hostPort: 52200, publicHostname: 'keep.example.com', lifecycleStatus: 'ready' },
      { type: 'PROD', hostPort: 52210, publicHostname: 'gone.example.com', lifecycleStatus: 'ready' },
    ], { edgeDir, kind: 'vps' })
    const afterProvision = readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')
    expect(afterProvision).toContain('server_name nuxxion.com')
    expect(afterProvision).toContain('server_name gone.example.com')

    generateProductionEdgeFilesFromRegistry([
      { type: 'PROD', hostPort: 52200, publicHostname: 'renamed.example.com', lifecycleStatus: 'ready' },
      { type: 'PROD', hostPort: 52210, publicHostname: 'gone.example.com', lifecycleStatus: 'decommissioned' },
    ], { edgeDir, kind: 'vps' })
    const afterChange = readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')
    expect(afterChange).toContain('server_name nuxxion.com')
    expect(afterChange).toContain('return 301 https://nuxxion.com$request_uri')
    expect(afterChange).toContain('server_name renamed.example.com')
    expect(afterChange).not.toContain('gone.example.com')
    expect(afterChange).not.toContain('keep.example.com')
  })
})

describe('nginx.conf restore', () => {
  it('puts the previous nginx.conf back when nginx -t fails', () => {
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => ({ ok: false, output: 'nginx: [emerg] unexpected end of file' }),
      nginxReload: () => ({ ok: true, output: '' }),
    })
    expect(() => writeProductionEdge({
      edgeDir,
      kind: 'vps',
      routes: [{ hostname: 'academy-a.example.com', hostPort: 52200 }],
    })).toThrow(/unexpected end of file/)
    expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
  })

  it('restores nginx.conf through the registry regeneration path as well', () => {
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => ({ ok: false, output: 'nginx: configuration file test failed' }),
      nginxReload: () => ({ ok: true, output: '' }),
    })
    const result = generateProductionEdgeFilesFromRegistry([
      { type: 'PROD', hostPort: 52200, publicHostname: 'academy-a.example.com', lifecycleStatus: 'ready' },
    ], { edgeDir, kind: 'vps' })
    expect(result.written).toBe(false)
    expect(result.reloaded).toBe(false)
    expect(result.reason).toMatch(/configuration file test failed/)
    expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
  })

  it('puts the previous nginx.conf back when reload-time nginx -t fails', () => {
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    let tests = 0
    let reloads = 0
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => {
        tests += 1
        return tests === 1
          ? { ok: true, output: '' }
          : { ok: false, output: 'nginx: reload validation failed' }
      },
      nginxReload: () => {
        reloads += 1
        return { ok: true, output: '' }
      },
    })
    const result = generateProductionEdgeFilesFromRegistry([
      { type: 'PROD', hostPort: 52200, publicHostname: 'academy-a.example.com', lifecycleStatus: 'ready' },
    ], { edgeDir, kind: 'vps' })
    expect(tests).toBe(2)
    expect(reloads).toBe(0)
    expect(result.written).toBe(false)
    expect(result.reloaded).toBe(false)
    expect(result.reason).toMatch(/reload validation failed/)
    expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
  })

  it('puts the previous nginx.conf back when applyProductionEdge hits a reload-time nginx -t failure', () => {
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    let tests = 0
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => {
        tests += 1
        return tests === 1
          ? { ok: true, output: '' }
          : { ok: false, output: 'nginx: reload validation failed' }
      },
      nginxReload: () => ({ ok: true, output: '' }),
    })
    const result = applyProductionEdge([
      { type: 'PROD', hostPort: 52200, publicHostname: 'academy-a.example.com', lifecycleStatus: 'ready' },
    ], { edgeDir, kind: 'vps', certificate: false })
    expect(tests).toBe(2)
    expect(result.written).toBe(false)
    expect(result.reloaded).toBe(false)
    expect(result.relaunched).toBe(false)
    expect(result.hostnames).toEqual([])
    expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
  })
})

describe('marketing hostname assignment', () => {
  it('refuses to assign a marketing hostname to an environment', async () => {
    process.env.HOSTING_NODE_NAME = 'vps-1'
    process.env.HOSTING_NODE_KIND = 'vps'
    process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com,www.nuxxion.com'
    const root = tmpRoot()
    const edgeDir = join(root, 'edge')
    process.env.EDGE_ROOT = edgeDir
    mkdirSync(edgeDir, { recursive: true })
    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, {
        displayName: 'Nova BJJ',
        slug: 'nova-bjj',
        adminEmail: 'admin@nova.local',
        filesRoot: root,
      })
      const added = await addProductInstance(db, account.customerId, {
        productId: 'sales',
        filesRoot: root,
      })
      const prodId = added.environments.find(env => env.type === 'PROD')!.id
      await expect(assignPublicHostname(db, prodId, 'nuxxion.com', {
        filesRoot: root,
        edgeDir,
        relaunch: false,
        certificate: false,
      })).rejects.toBeInstanceOf(HostnameError)
      await expect(assignPublicHostname(db, prodId, 'nuxxion.com', {
        filesRoot: root,
        edgeDir,
        relaunch: false,
        certificate: false,
      })).rejects.toThrow(/reserved for the Nuxxion marketing site/)
      expect(isMarketingSiteHostname('www.nuxxion.com')).toBe(true)
    } finally {
      client.close()
    }
  })

  it('reports a restored nginx.conf as not written after hostname assignment', async () => {
    process.env.HOSTING_NODE_NAME = 'vps-1'
    process.env.HOSTING_NODE_KIND = 'vps'
    const root = tmpRoot()
    const edgeDir = join(root, 'edge')
    process.env.EDGE_ROOT = edgeDir
    mkdirSync(edgeDir, { recursive: true })
    writeFileSync(join(edgeDir, 'nginx.conf'), 'previous-good-config\n', 'utf8')
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => ({ ok: false, output: 'nginx: configuration file test failed' }),
      nginxReload: () => ({ ok: true, output: '' }),
    })
    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, {
        displayName: 'Nova BJJ',
        slug: 'nova-bjj',
        adminEmail: 'admin@nova.local',
        filesRoot: root,
      })
      const added = await addProductInstance(db, account.customerId, {
        productId: 'sales',
        filesRoot: root,
      })
      const prodId = added.environments.find(env => env.type === 'PROD')!.id
      const assigned = await assignPublicHostname(db, prodId, 'nova.example.com', {
        filesRoot: root,
        edgeDir,
        relaunch: true,
        certificate: false,
      })
      expect(assigned.edge.written).toBe(false)
      expect(assigned.edge.reloaded).toBe(false)
      expect(assigned.edge.reason).toMatch(/configuration file test failed/)
      expect(assigned.relaunch).toBeNull()
      expect(assigned.certificate.status).toBe('skipped')
      expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toBe('previous-good-config\n')
    } finally {
      client.close()
    }
  })

  it.each([
    ['at the first check', 1, false],
    ['after the certificate was issued', 3, true],
  ])('undoes a hostname the edge refuses during provisioning %s', async (_when, failingTest, certificate) => {
    process.env.HOSTING_NODE_NAME = 'vps-1'
    process.env.HOSTING_NODE_KIND = 'vps'
    const root = tmpRoot()
    const edgeDir = join(root, 'edge')
    process.env.EDGE_ROOT = edgeDir
    mkdirSync(edgeDir, { recursive: true })
    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, {
        displayName: 'Nova BJJ',
        slug: 'nova-bjj',
        adminEmail: 'admin@nova.local',
        filesRoot: root,
      })
      const added = await addProductInstance(db, account.customerId, {
        productId: 'sales',
        filesRoot: root,
      })
      const prodId = added.environments.find(env => env.type === 'PROD')!.id
      await assignPublicHostname(db, prodId, 'nova.example.com', { filesRoot: root, edgeDir, relaunch: false, certificate: false })
      const state = async () => {
        const rows = (await listRegisteredEnvironments(db)).filter(row => row.customer.id === account.customerId)
        return {
          rows: rows.map(row => [row.type, row.publicHostname, row.accessUrl]),
          files: rows.map(row => readFileSync(join(root, row.envFileLocal), 'utf8')),
          nginx: readFileSync(join(edgeDir, 'nginx.conf'), 'utf8'),
        }
      }
      const before = await state()
      // Each edge write checks nginx twice: before it is kept and before the reload.
      let tests = 0
      setProductionEdgeDockerForTests({
        containerRunning: () => true,
        nginxTest: () => {
          tests += 1
          return tests === failingTest ? { ok: false, output: 'nginx: configuration file test failed' } : { ok: true, output: '' }
        },
        nginxReload: () => ({ ok: true, output: '' }),
      })
      const assigned = await assignPublicHostname(db, prodId, 'nova-new.example.com', {
        filesRoot: root,
        edgeDir,
        relaunch: true,
        certificate,
        issuer: fakeIssuer,
        undoIfRefused: true,
      })
      expect(assigned.edge).toMatchObject({ written: false, reloaded: false })
      expect(assigned.edge.reason).toMatch(/configuration file test failed/)
      expect(assigned.relaunch).toBeNull()
      expect(assigned.certificate.status).toBe(certificate ? 'issued' : 'skipped')
      expect(await state()).toEqual(before)
    } finally {
      client.close()
    }
  })

  it('saves nothing when the marketing site already claims the name of another environment', async () => {
    process.env.HOSTING_NODE_NAME = 'vps-1'
    process.env.HOSTING_NODE_KIND = 'vps'
    const root = tmpRoot()
    const edgeDir = join(root, 'edge')
    process.env.EDGE_ROOT = edgeDir
    mkdirSync(edgeDir, { recursive: true })
    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, {
        displayName: 'Nova BJJ',
        slug: 'nova-bjj',
        adminEmail: 'admin@nova.local',
        filesRoot: root,
      })
      const added = await addProductInstance(db, account.customerId, {
        productId: 'sales',
        filesRoot: root,
      })
      const prodId = added.environments.find(env => env.type === 'PROD')!.id
      const devId = added.environments.find(env => env.type === 'DEV')!.id
      const options = { filesRoot: root, edgeDir, relaunch: false, certificate: false }
      await assignPublicHostname(db, prodId, 'nuxxion.com', options)
      process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com'
      const state = async () => {
        const rows = (await listRegisteredEnvironments(db)).filter(row => row.customer.id === account.customerId)
        return {
          rows: rows.map(row => [row.type, row.publicHostname, row.accessUrl]),
          files: rows.map(row => readFileSync(join(root, row.envFileLocal), 'utf8')),
          nginx: readFileSync(join(edgeDir, 'nginx.conf'), 'utf8'),
        }
      }
      const before = await state()
      await expect(assignPublicHostname(db, devId, 'nova-dev.example.com', options)).rejects.toThrow(/nuxxion\.com/)
      expect(await state()).toEqual(before)
    } finally {
      client.close()
    }
  })

  it('keeps the site after a hostname change and decommission', async () => {
    process.env.HOSTING_NODE_NAME = 'vps-1'
    process.env.HOSTING_NODE_KIND = 'vps'
    process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com,www.nuxxion.com'
    const root = tmpRoot()
    const edgeDir = join(root, 'edge')
    process.env.EDGE_ROOT = edgeDir
    mkdirSync(edgeDir, { recursive: true })
    const url = `file:${join(root, 'control-plane.sqlite').replaceAll('\\', '/')}`
    await migrateDatabase(url)
    await seedRegistry(url)
    const { client, db } = createDb(url)
    try {
      const account = await createCustomerAccount(db, {
        displayName: 'Nova BJJ',
        slug: 'nova-bjj',
        adminEmail: 'admin@nova.local',
        filesRoot: root,
      })
      const added = await addProductInstance(db, account.customerId, {
        productId: 'sales',
        filesRoot: root,
      })
      const prod = (await listRegisteredEnvironments(db)).find(row => row.id === added.environments.find(env => env.type === 'PROD')?.id)
      expect(prod).toBeTruthy()
      await assignPublicHostname(db, prod!.id, 'nova.example.com', {
        filesRoot: root,
        edgeDir,
        relaunch: false,
        certificate: false,
      })
      expect(readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')).toContain('server_name nuxxion.com')
      await assignPublicHostname(db, prod!.id, 'nova-sales.example.com', {
        filesRoot: root,
        edgeDir,
        relaunch: false,
        certificate: false,
      })
      const afterRename = readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')
      expect(afterRename).toContain('server_name nuxxion.com')
      expect(afterRename).toContain('nova-sales.example.com')
      expect(afterRename).not.toContain('nova.example.com')
      const remaining = (await listRegisteredEnvironments(db)).map(row => (
        row.id === prod!.id ? { ...row, lifecycleStatus: 'decommissioned' } : row
      ))
      generateProductionEdgeFilesFromRegistry(remaining, { edgeDir, kind: 'vps' })
      const afterDecommission = readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')
      expect(afterDecommission).toContain('server_name nuxxion.com')
      expect(afterDecommission).not.toContain('nova-sales.example.com')
    } finally {
      client.close()
    }
  })
})

describe('production edge apply', () => {
  it('issues missing certificates and relaunches no environment', () => {
    process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com,www.nuxxion.com'
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    setProductionEdgeDockerForTests({
      containerRunning: () => true,
      nginxTest: () => ({ ok: true, output: '' }),
      nginxReload: () => ({ ok: true, output: '' }),
    })
    const result = applyProductionEdge([
      { type: 'PROD', hostPort: 52200, publicHostname: 'academy-a.example.com', lifecycleStatus: 'ready' },
    ], { edgeDir, kind: 'vps', certificate: true, issuer: fakeIssuer })
    expect(result.written).toBe(true)
    expect(result.reloaded).toBe(true)
    expect(result.relaunched).toBe(false)
    expect(result.hostnames.map(item => item.hostname)).toEqual([
      'academy-a.example.com',
      'nuxxion.com',
      'www.nuxxion.com',
    ])
    expect(result.hostnames.every(item => item.certificate.status === 'issued')).toBe(true)
    const nginx = readFileSync(join(edgeDir, 'nginx.conf'), 'utf8')
    expect(nginx).toContain('proxy_pass http://127.0.0.1:52050')
    expect(nginx).toContain('return 301 https://nuxxion.com$request_uri')
    expect(existsSync(join(edgeDir, 'certs', 'nuxxion.com', 'fullchain.pem'))).toBe(true)
  })

  it('tells an installed certificate from a missing one when it may not issue any', () => {
    process.env.MARKETING_SITE_HOSTNAMES = 'nuxxion.com,www.nuxxion.com'
    const edgeDir = join(tmpRoot(), 'edge')
    mkdirSync(edgeDir, { recursive: true })
    fakeIssuer('nuxxion.com', edgeDir)
    const result = applyProductionEdge([], { edgeDir, kind: 'vps', certificate: false })
    expect(result.hostnames.map(item => [item.hostname, item.certificate.status])).toEqual([
      ['nuxxion.com', 'present'],
      ['www.nuxxion.com', 'skipped'],
    ])
    expect(result.hostnames[1]!.certificate.message).toMatch(/EDGE_AUTO_CERT is off/)
  })
})
