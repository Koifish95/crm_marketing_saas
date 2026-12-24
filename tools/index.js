import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Node 22 treats `node --test tools/` as a request to load this directory as a
// test file. Import every helper test so that command still runs the suite.
process.env.TOOLS_TEST_DIRECTORY_ENTRY = '1'

const dir = dirname(fileURLToPath(import.meta.url))
const files = readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).sort()
for (const name of files) {
  await import(pathToFileURL(join(dir, name)).href)
}
