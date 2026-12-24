import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    // Many tests migrate real databases and take 3 to 4 seconds each; the 5-second default fails on a busy machine.
    testTimeout: 20_000,
  },
})
