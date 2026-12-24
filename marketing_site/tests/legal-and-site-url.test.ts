import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  canonicalHref,
  legalLinksVisible,
  legalRobotsContent,
  legalTextApproved,
  pages,
  publishedPages,
  robotsTxt,
  sitemapXml,
} from '../shared/site'

const root = fileURLToPath(new URL('..', import.meta.url))
const filledSiteUrl = 'https://nuxxion.example'

function walk(dir: string): string[] {
  const entries = readdirSync(dir)
  const files: string[] = []
  for (const name of entries) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      files.push(...walk(path))
    } else if (/\.(ts|vue)$/.test(name)) {
      files.push(path)
    }
  }
  return files
}

describe('legal switch', () => {
  it('is off by default', () => {
    expect(legalTextApproved).toBe(false)
    expect(legalLinksVisible()).toBe(false)
    expect(legalRobotsContent()).toBe('noindex')
    expect(publishedPages().map(page => page.path)).not.toContain('/privacy')
    expect(publishedPages().map(page => page.path)).not.toContain('/terms')
  })

  it('hides legal pages from the sitemap and marks them noindex while off', () => {
    expect(legalLinksVisible(false)).toBe(false)
    expect(legalRobotsContent(false)).toBe('noindex')
    const xml = sitemapXml(filledSiteUrl, false)
    expect(xml).not.toContain('/privacy')
    expect(xml).not.toContain('/terms')
    expect(xml).toContain(`${filledSiteUrl}/demo`)
  })

  it('lists legal pages in the sitemap and allows indexing while on', () => {
    expect(legalLinksVisible(true)).toBe(true)
    expect(legalRobotsContent(true)).toBeUndefined()
    expect(publishedPages(true).map(page => page.path)).toEqual(pages.map(page => page.path))
    const xml = sitemapXml(filledSiteUrl, true)
    expect(xml).toContain(`${filledSiteUrl}/privacy`)
    expect(xml).toContain(`${filledSiteUrl}/terms`)
  })

  it('keeps Terms and Privacy page wording unchanged and applies noindex from the switch', () => {
    const terms = readFileSync(join(root, 'app/pages/terms.vue'), 'utf8')
    const privacy = readFileSync(join(root, 'app/pages/privacy.vue'), 'utf8')
    expect(terms).toContain('This website describes {{ productName }}. Reading it, or sending a demo request, does not create a contract and does not start a subscription.')
    expect(terms).toContain('A hosted academy environment is provided only under a separate agreement with {{ companyName }}. That agreement is not published here.')
    expect(privacy).toContain('The demo form asks for your name, academy, email, and phone.')
    expect(terms).toContain('legalRobotsContent()')
    expect(privacy).toContain('legalRobotsContent()')
    expect(readFileSync(join(root, 'app/components/AppFooter.vue'), 'utf8')).toContain('legalLinksVisible()')
  })
})

describe('configured site address', () => {
  it('uses the filled-in site address for robots, sitemap, canonical, and Open Graph, with no localhost', () => {
    expect(robotsTxt(filledSiteUrl)).toContain(`Sitemap: ${filledSiteUrl}/sitemap.xml`)
    expect(robotsTxt(filledSiteUrl)).not.toMatch(/localhost/i)
    expect(sitemapXml(filledSiteUrl, false)).not.toMatch(/localhost/i)
    expect(sitemapXml(filledSiteUrl, true)).not.toMatch(/localhost/i)
    for (const page of pages) {
      const href = canonicalHref(filledSiteUrl, page.path)
      expect(href).toBe(`${filledSiteUrl}${page.path}`)
      expect(href).not.toMatch(/localhost/i)
    }
  })

  it('fails if a published page would hardcode a localhost address', () => {
    const published = [
      ...walk(join(root, 'app')),
      ...walk(join(root, 'server')),
      ...walk(join(root, 'shared')),
    ]
    for (const file of published) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/localhost/i)
    }
    const nuxtConfig = readFileSync(join(root, 'nuxt.config.ts'), 'utf8')
    expect(nuxtConfig).toContain('process.env.NUXT_PUBLIC_SITE_URL')
    expect(readFileSync(join(root, 'app/composables/usePageMeta.ts'), 'utf8')).toContain('canonicalHref')
    expect(readFileSync(join(root, 'server/routes/robots.txt.ts'), 'utf8')).toContain('robotsTxt')
    expect(readFileSync(join(root, 'server/routes/sitemap.xml.ts'), 'utf8')).toContain('sitemapXml')
  })
})
