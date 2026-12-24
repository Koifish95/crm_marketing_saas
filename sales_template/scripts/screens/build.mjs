/** Builds Sales into the folder given as argument, apart from `.nuxt` and `.output`. Used by test-screens.ts. */
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { buildNuxt, loadNuxt } from 'nuxt/kit'

// The runner is gone: stop too.
process.on('disconnect', () => process.exit(1))

const buildDir = resolve(process.argv[2])
const nuxt = await loadNuxt({
  cwd: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
  // The run gets its settings from the runner only, never from a developer's .env.
  dotenv: false,
  overrides: {
    buildDir,
    telemetry: false,
    // Nobody debugs or ships this build, so skip source maps and copying dependencies.
    sourcemap: false,
    nitro: { output: { dir: join(buildDir, 'output') }, externals: { trace: false } },
  },
})
await buildNuxt(nuxt)
await nuxt.close()
process.exit(0)
