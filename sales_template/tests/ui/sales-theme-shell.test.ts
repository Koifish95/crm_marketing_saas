import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listNavItems } from '@crm/core/shared/utils/nav'
import '@crm/core/shared/utils/core-shell'
import '../../lib/register-sales-shell'
import { prospectDeskNavEnabled } from '../../lib/prospect-desk-nav'
import {
  SALES_THEME_STORAGE_KEY,
  normalizeSalesTheme,
  readStoredSalesTheme,
  salesThemeBootScript,
  writeStoredSalesTheme,
} from '../../app/utils/sales-theme'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const css = read('app/assets/css/main.css')
const layout = read('app/layouts/internal.vue')
const authLayout = read('app/layouts/auth.vue')
const defaultLayout = read('app/layouts/default.vue')
const appVue = read('app/app.vue')
const drawer = read('app/components/SalesDrawer.vue')
const themeSwitch = read('app/components/SalesThemeSwitch.vue')

type FakeRoot = { attrs: Record<string, string>, style: { colorScheme: string } }

function runBoot(storage: unknown): FakeRoot {
  const root: FakeRoot = { attrs: {}, style: { colorScheme: '' } }
  const documentElement = {
    setAttribute: (name: string, value: string) => {
      root.attrs[name] = value
    },
    style: root.style,
  }
  const window = {} as Record<string, unknown>
  Object.defineProperty(window, 'localStorage', {
    get() {
      if (storage === 'throws') {
        throw new Error('SecurityError')
      }
      return storage
    },
  })
  new Function('window', 'document', salesThemeBootScript)(window, { documentElement })
  return root
}

function block(selector: string) {
  const start = css.indexOf(`${selector} {`)
  expect(start, `missing CSS block ${selector}`).toBeGreaterThan(-1)
  const body = css.slice(start, css.indexOf('\n}', start))
  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]!.trim()]),
  )
}

function luminance(hex: string) {
  const n = hex.replace('#', '')
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(n.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

const pine = { ...block('@theme'), ...block(':root') }
const charcoal = { ...pine, ...block('html[data-sales-theme="charcoal"]') }

describe('Sales theme choice (UI-1)', () => {
  it('boot script applies a stored Charcoal choice before paint', () => {
    const root = runBoot({ getItem: (key: string) => (key === SALES_THEME_STORAGE_KEY ? 'charcoal' : null) })
    expect(root.attrs['data-sales-theme']).toBe('charcoal')
    expect(root.style.colorScheme).toBe('dark')
  })

  it('boot script falls back to Pine with no choice, junk, missing or throwing storage', () => {
    for (const storage of [
      { getItem: () => null },
      { getItem: () => 'neon' },
      undefined,
      'throws',
      {
        getItem: () => {
          throw new Error('blocked')
        },
      },
    ]) {
      const root = runBoot(storage)
      expect(root.attrs['data-sales-theme']).toBe('pine')
      expect(root.style.colorScheme).toBe('light')
    }
  })

  it('read and write helpers never throw and report when saving failed', () => {
    expect(normalizeSalesTheme('charcoal')).toBe('charcoal')
    expect(normalizeSalesTheme('')).toBe('pine')
    expect(readStoredSalesTheme(undefined)).toBe('pine')
    const blocked = () => {
      throw new Error('blocked')
    }
    expect(readStoredSalesTheme({ getItem: blocked })).toBe('pine')
    const saved: Record<string, string> = {}
    const save = (key: string, value: string) => {
      saved[key] = value
    }
    expect(writeStoredSalesTheme({ setItem: save }, 'charcoal')).toBe(true)
    expect(saved[SALES_THEME_STORAGE_KEY]).toBe('charcoal')
    expect(writeStoredSalesTheme({ setItem: blocked }, 'pine')).toBe(false)
    expect(writeStoredSalesTheme(undefined, 'pine')).toBe(false)
  })

  it('app.vue injects the boot script into the head and keeps data-app-env', () => {
    expect(appVue).toMatch(/innerHTML:\s*salesThemeBootScript/)
    expect(appVue).toMatch(/tagPosition:\s*'head'/)
    expect(appVue).toMatch(/'data-app-env':\s*appEnv/)
    // The server must not render data-sales-theme, or hydration would reset it.
    expect(appVue).not.toMatch(/'data-sales-theme'/)
  })

  it('exposes an accessible theme control in the staff shell and auth layout', () => {
    expect(themeSwitch).toMatch(/role="group"/)
    expect(themeSwitch).toMatch(/aria-label="Color theme"/)
    expect(themeSwitch).toMatch(/:aria-pressed="theme === option"/)
    expect(layout).toMatch(/<SalesThemeSwitch \/>/)
    expect(layout).toMatch(/<SalesThemeSwitch compact \/>/)
    expect(authLayout).toMatch(/<SalesThemeSwitch compact \/>/)
  })
})

describe('Sales theme tokens', () => {
  it('uses the named palette: porcelain, pine, near-black; charcoal, ivory, gold', () => {
    expect(pine['--color-canvas']).toBe('#faf9f6')
    expect(pine['--sales-accent']).toBe('#124b32')
    expect(pine['--color-ink']).toBe('#16181a')
    expect(charcoal['--color-canvas']).toBe('#14181e')
    expect(charcoal['--color-ink']).toBe('#f3eee2')
    expect(charcoal['--sales-accent']).toBe('#ffb526')
    expect(luminance(charcoal['--sales-on-accent']!)).toBeLessThan(0.05)
  })

  it('keeps the proposal document light in both themes with Pine values', () => {
    const light = block('.proposal-doc,\n.sales-light-surface')
    for (const key of ['--color-ink', '--color-muted', '--color-line', '--color-canvas', '--color-paper', '--color-navy-900']) {
      expect(light[key], key).toBe(pine[key])
    }
  })

  for (const [name, t] of [['Pine', pine], ['Charcoal', charcoal]] as const) {
    it(`${name} meets WCAG AA for text, controls and focus`, () => {
      const text: Array<[string, string]> = [
        ['--color-ink', '--color-canvas'],
        ['--color-ink', '--color-paper'],
        ['--color-muted', '--color-canvas'],
        ['--color-muted', '--color-paper'],
        ['--color-muted', '--sales-rail-bg'],
        ['--color-navy-900', '--color-paper'],
        ['--color-brand-700', '--color-paper'],
        ['--sales-on-accent', '--sales-accent'],
        ['--sales-on-accent', '--sales-accent-hover'],
        ['--sales-on-danger', '--sales-danger-solid'],
        ['--sales-rail-active-ink', '--sales-rail-active-bg'],
        ['--color-danger-700', '--color-danger-50'],
        ['--color-success-700', '--color-success-50'],
        ['--color-warning-800', '--color-warning-50'],
        ['--color-navy-800', '--color-brand-50'],
      ]
      for (const [fg, bg] of text) {
        expect(contrast(t[fg]!, t[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrast(t['--color-brand-500']!, t['--color-canvas']!), 'focus ring').toBeGreaterThanOrEqual(3)
      expect(contrast(t['--color-brand-500']!, t['--color-paper']!), 'focus ring').toBeGreaterThanOrEqual(3)
    })
  }

  it('keeps DEV and STAGE visibly different from PRODUCTION', () => {
    expect(block('html[data-app-env="dev"]')['--sales-env']).toMatch(/^#/)
    expect(block('html[data-app-env="stage"]')['--sales-env']).toMatch(/^#/)
    expect(pine['--sales-env']).toBe('transparent')
    expect(css).toMatch(/\.sales-rail \{[^}]*border-top: 3px solid var\(--sales-env\)/)
    expect(css).toMatch(/\.sales-mobile-header \{[^}]*inset 0 3px 0 var\(--sales-env\)/)
    for (const file of [layout, authLayout, defaultLayout]) {
      expect(file).toMatch(/<AppEnvBanner \/>/)
    }
  })
})

describe('Sales staff shell', () => {
  it('builds navigation from the shared registry with role and access rights', () => {
    expect(layout).toMatch(/listNavItems\(\{\s*role: currentUser\.value\?\.role,\s*accessRights: me\.value\?\.accessRights,\s*\}\)/)
    expect(layout).toMatch(/:aria-current="isActive\(link\.match\) \? 'page' : undefined"/)
    expect(layout).toMatch(/to="\/account"/)
    expect(layout).toMatch(/\/api\/auth\/logout/)
    expect(layout).toMatch(/<AppEnvSwitcher/)
  })

  it('keeps every role-gated link', () => {
    prospectDeskNavEnabled.value = true
    const ids = (role: string, accessRights: string[] = []) => listNavItems({ role, accessRights }).map(i => i.to)
    expect(ids('VIEWER')).toEqual(['/dashboard'])
    expect(ids('STAFF')).toEqual(['/dashboard'])
    expect(ids('STAFF', ['VIEW_SALES'])).toEqual([
      '/dashboard', '/leads', '/prospects', '/companies', '/opportunities', '/activities',
      '/contacts', '/campaigns', '/offers', '/proposals',
    ])
    expect(ids('ADMIN')).toEqual([
      '/dashboard', '/leads', '/prospects', '/companies', '/opportunities', '/activities',
      '/contacts', '/campaigns', '/offers', '/proposals',
      '/users', '/security', '/settings',
    ])
    prospectDeskNavEnabled.value = false
    expect(ids('ADMIN')).not.toContain('/prospects')
  })

  it('skip link target keeps the global focus-visible ring', () => {
    expect(layout).toMatch(/href="#main"/)
    expect(layout).toMatch(/<main\s+id="main"[\s\S]*?tabindex="-1"/)
    expect(css).toMatch(/:focus-visible \{\s*@apply outline-2 outline-offset-2 outline-brand-500;/)
    expect(css).not.toMatch(/main:focus[^{]*\{[^}]*outline:\s*(none|0)/)
  })

  it('mobile drawer: labelled toggle, Escape and backdrop close, focus returns, route change closes', () => {
    expect(layout).toMatch(/:aria-expanded="navOpen"/)
    expect(layout).toMatch(/aria-controls="staff-nav"/)
    expect(layout).toMatch(/id="staff-nav"/)
    expect(layout).toMatch(/event\.key === 'Escape'[\s\S]*closeNav\(\{ restoreFocus: true \}\)/)
    expect(layout).toMatch(/menuButton\.value\?\.focus\(\)/)
    expect(layout).toMatch(/closeButton\.value\?\.focus\(\)/)
    expect(layout).toMatch(/watch\(\(\) => route\.fullPath, \(\) => \{\s*closeNav\(\)/)
    expect(layout).toMatch(/class="sales-rail-backdrop"[\s\S]*@click="closeNav/)
    // Closed drawer is not reachable by Tab on small screens.
    expect(css).toMatch(/\.sales-rail \{[^}]*visibility: hidden/)
    expect(css).toMatch(/\.sales-rail\.is-open \{[^}]*visibility: visible/)
  })

  it('shared drawer uses a modal dialog, restores focus and closes on route change', () => {
    expect(drawer).toMatch(/showModal\(\)/)
    expect(drawer).toMatch(/@close="onClose"/)
    expect(drawer).toMatch(/target\.focus\(\)/)
    expect(drawer).toMatch(/:aria-labelledby="titleId"/)
    expect(drawer).toMatch(/watch\(\(\) => route\.fullPath, \(\) => \{\s*open\.value = false/)
  })
})
