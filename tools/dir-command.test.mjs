import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

test('node --test tools/ runs the helper tests on this Node version', { timeout: 60_000 }, (t) => {
  if (process.env.TOOLS_TEST_DIRECTORY_ENTRY === '1') {
    t.skip('already running through the tools directory entry')
    return
  }
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, [
    '--test',
    '--test-name-pattern',
    'parseListenPorts keeps loopback customer ports only',
    'tools/',
  ], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 55_000,
    env,
  })
  const output = `${result.stdout}\n${result.stderr}`
  assert.equal(result.status, 0, output)
  assert.equal(output.includes('Cannot find module'), false, output)
  assert.match(output, /parseListenPorts keeps loopback customer ports only/)
})
