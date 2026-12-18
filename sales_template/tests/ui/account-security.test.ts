import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SALES_ROLES,
  formatAccountWhen,
  passwordChangeProblem,
  salesRoleLabel,
  salesRoleTone,
  securityActionLabel,
  securityResultLabel,
  securityResultTone,
  signInProblem,
  summarizePeople,
} from '../../app/utils/sales-account'

const root = process.cwd()
const read = (path: string) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n')

type Session = { loggedIn: boolean, user: { role: string, mustChangePassword?: boolean } | null }
type Middleware = (to: { path: string, fullPath: string }) => unknown

async function loadMiddleware(name: string, session: Session): Promise<Middleware> {
  vi.resetModules()
  vi.stubGlobal('defineNuxtRouteMiddleware', (fn: Middleware) => fn)
  vi.stubGlobal('navigateTo', (target: unknown) => ({ navigatedTo: target }))
  vi.stubGlobal('useUserSession', () => ({
    loggedIn: { value: session.loggedIn },
    user: { value: session.user },
  }))
  const mod = await import(`../../app/middleware/${name}.ts`)
  return mod.default as Middleware
}

const to = (path: string) => ({ path, fullPath: path })

describe('Sign-in and account redirects (UI-2)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('auth sends a signed-out person to login and keeps where they were going', async () => {
    const auth = await loadMiddleware('auth', { loggedIn: false, user: null })
    expect(auth({ path: '/account', fullPath: '/account?x=1' })).toEqual({
      navigatedTo: { path: '/login', query: { redirect: '/account?x=1' } },
    })
  })

  it('auth forces a required password change, except on the password page', async () => {
    const auth = await loadMiddleware('auth', { loggedIn: true, user: { role: 'STAFF', mustChangePassword: true } })
    expect(auth(to('/account'))).toEqual({ navigatedTo: '/account/password' })
    expect(auth(to('/account/password'))).toBeUndefined()
  })

  it('auth lets any signed-in role open the account page', async () => {
    for (const role of ['ADMIN', 'STAFF', 'VIEWER']) {
      const auth = await loadMiddleware('auth', { loggedIn: true, user: { role } })
      expect(auth(to('/account'))).toBeUndefined()
    }
  })

  it('guest sends signed-in people away from login', async () => {
    const plain = await loadMiddleware('guest', { loggedIn: true, user: { role: 'STAFF' } })
    expect(plain(to('/login'))).toEqual({ navigatedTo: '/dashboard' })
    const forced = await loadMiddleware('guest', { loggedIn: true, user: { role: 'STAFF', mustChangePassword: true } })
    expect(forced(to('/login'))).toEqual({ navigatedTo: '/account/password' })
    const out = await loadMiddleware('guest', { loggedIn: false, user: null })
    expect(out(to('/login'))).toBeUndefined()
  })

  it('admin keeps users and security for admins only', async () => {
    for (const role of ['STAFF', 'VIEWER']) {
      const admin = await loadMiddleware('admin', { loggedIn: true, user: { role } })
      expect(admin(to('/users'))).toEqual({ navigatedTo: '/dashboard' })
    }
    const admin = await loadMiddleware('admin', { loggedIn: true, user: { role: 'ADMIN' } })
    expect(admin(to('/security'))).toBeUndefined()
  })
})

describe('Account route', () => {
  it('the shell Account link resolves to a page that links to the password change', () => {
    expect(read('app/layouts/internal.vue')).toContain('to="/account"')
    expect(existsSync(join(root, 'app/pages/account/index.vue'))).toBe(true)
    const page = read('app/pages/account/index.vue')
    expect(page).toContain('to="/account/password"')
    expect(page).toContain('middleware: \'auth\'')
    expect(page).not.toMatch(/middleware:.*admin/)
  })

  it('pages guard their roles as before', () => {
    expect(read('app/pages/users.vue')).toContain('middleware: [\'auth\', \'admin\']')
    expect(read('app/pages/security.vue')).toContain('middleware: [\'auth\', \'admin\']')
    expect(read('app/pages/login.vue')).toContain('middleware: \'guest\'')
    expect(read('app/pages/account/password.vue')).toContain('middleware: \'auth\'')
  })
})

describe('Sign-in and password checks', () => {
  it('asks for both sign-in fields before calling the server', () => {
    expect(signInProblem('', 'x')).not.toBe('')
    expect(signInProblem('   ', 'x')).not.toBe('')
    expect(signInProblem('scott', '')).not.toBe('')
    expect(signInProblem('scott', 'secret')).toBe('')
  })

  it('catches empty fields and a mismatched confirmation', () => {
    expect(passwordChangeProblem({ currentPassword: '', newPassword: 'A!aaaaaa', confirmPassword: 'A!aaaaaa' }))
      .toBe('Fill in all three password fields.')
    expect(passwordChangeProblem({ currentPassword: 'old', newPassword: 'A!aaaaaa', confirmPassword: 'A!aaaaab' }))
      .toBe('New password and confirmation do not match.')
    expect(passwordChangeProblem({ currentPassword: 'old', newPassword: 'A!aaaaaa', confirmPassword: 'A!aaaaaa' }))
      .toBe('')
  })
})

describe('Role management summary', () => {
  it('counts roles, locked accounts and pending password changes', () => {
    const summary = summarizePeople([
      { role: 'ADMIN', active: true },
      { role: 'STAFF', active: true, mustChangePassword: true },
      { role: 'STAFF', active: false },
      { role: 'VIEWER', active: true },
      { role: 'UNKNOWN', active: true },
    ])
    expect(summary).toEqual({ total: 5, roles: { ADMIN: 1, STAFF: 2, VIEWER: 1 }, locked: 1, mustChange: 1 })
    expect(summarizePeople([])).toEqual({ total: 0, roles: { ADMIN: 0, STAFF: 0, VIEWER: 0 }, locked: 0, mustChange: 0 })
  })

  it('keeps the three roles and readable labels', () => {
    expect(SALES_ROLES.map(item => item.value)).toEqual(['ADMIN', 'STAFF', 'VIEWER'])
    expect(salesRoleLabel('ADMIN')).toBe('Admin')
    expect(salesRoleLabel('OTHER')).toBe('OTHER')
    expect(salesRoleLabel(null)).toBe('—')
    expect(salesRoleTone('ADMIN')).toBe('brand')
    expect(salesRoleTone('VIEWER')).toBe('muted')
  })
})

describe('Security activity labels', () => {
  it('labels known actions and shows unknown codes as they are', () => {
    expect(securityActionLabel('LOGIN_FAILURE')).toBe('Sign-in failed')
    expect(securityActionLabel('PASSWORD_RESET')).toBe('Password set by admin')
    expect(securityActionLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW')
  })

  it('maps results to a label and tone', () => {
    expect([securityResultLabel('SUCCESS'), securityResultTone('SUCCESS')]).toEqual(['Success', 'success'])
    expect([securityResultLabel('FAILURE'), securityResultTone('FAILURE')]).toEqual(['Failure', 'danger'])
    expect([securityResultLabel('DENIED'), securityResultTone('DENIED')]).toEqual(['Denied', 'warning'])
    expect([securityResultLabel('ODD'), securityResultTone('ODD')]).toEqual(['ODD', 'neutral'])
  })

  it('formats missing or broken dates without throwing', () => {
    expect(formatAccountWhen(null)).toBe('Never')
    expect(formatAccountWhen('not a date', '—')).toBe('—')
    expect(formatAccountWhen('2026-12-18T10:00:00Z')).not.toBe('Never')
  })

  it('does not show IP addresses or user agents', () => {
    const page = read('app/pages/security.vue')
    expect(page).not.toMatch(/event\.(ip|userAgent)/)
  })
})
