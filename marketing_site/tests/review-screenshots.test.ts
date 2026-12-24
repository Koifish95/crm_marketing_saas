import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// Issue #64 allows at most four committed review screenshots.
const dir = fileURLToPath(new URL('../../agent-screenshots/issue-64/', import.meta.url))

it('keeps the issue #64 review screenshots within the four-image maximum', () => {
  const images = readdirSync(dir).filter(name => name.endsWith('.png'))
  expect(images.length).toBeGreaterThan(0)
  expect(images.length).toBeLessThanOrEqual(4)
})
