import { spawnSync } from 'node:child_process'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { restoreSnapshotToEnvironment, snapshotRegisteredEnvironment } from '../../server/services/fleet-backup-snapshot'

vi.mock('node:child_process', async importOriginal => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  spawnSync: vi.fn(),
}))

const target = {
  containerName: 'lab-acme-prod-app',
  sqliteVolume: 'lab-acme-prod-sqlite',
  assetsVolume: 'lab-acme-prod-assets',
  registeredNames: ['lab-acme-prod-app'],
}

describe('backup and restore of an app whose state Docker does not tell', () => {
  beforeEach(() => {
    vi.mocked(spawnSync).mockReset().mockReturnValue({ status: null, stdout: '', stderr: '' } as never)
  })

  it('copies nothing, because the app may be writing to its database', () => {
    expect(() => snapshotRegisteredEnvironment(target)).toThrow(/did not say whether the app is running/)
    expect(() => restoreSnapshotToEnvironment({ ...target, sqliteDir: 'sqlite', uploadsDir: 'uploads' })).toThrow(/no data was copied/)
    expect(vi.mocked(spawnSync).mock.calls.map(([, args]) => args![0])).toEqual(['inspect', 'inspect'])
  })

  it('waits for the answer instead of guessing after a time limit', () => {
    expect(() => snapshotRegisteredEnvironment(target)).toThrow()
    expect((vi.mocked(spawnSync).mock.calls[0]![2] as { timeout?: number }).timeout).toBeUndefined()
  })
})
