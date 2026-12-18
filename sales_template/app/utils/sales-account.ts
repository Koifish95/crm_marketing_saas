// Helpers for the sign-in, account, users and security pages (UI-2 / UI-10).
// Pure functions so tests can run them without a browser.

export type SalesRole = 'ADMIN' | 'STAFF' | 'VIEWER'

export const SALES_ROLES: readonly { value: SalesRole, label: string, summary: string }[] = [
  { value: 'ADMIN', label: 'Admin', summary: 'Everything, including users, security and settings' },
  { value: 'STAFF', label: 'Staff', summary: 'Sales records, as their access rights allow' },
  { value: 'VIEWER', label: 'Viewer', summary: 'Dashboard only' },
]

export function salesRoleLabel(value: string | null | undefined) {
  return SALES_ROLES.find(item => item.value === value)?.label ?? (value || '—')
}

export function salesRoleTone(value: string | null | undefined): 'brand' | 'neutral' | 'muted' {
  if (value === 'ADMIN') {
    return 'brand'
  }
  return value === 'STAFF' ? 'neutral' : 'muted'
}

type CountablePerson = { role: string, active: boolean, mustChangePassword?: boolean }

export function summarizePeople(people: readonly CountablePerson[]) {
  const roles: Record<SalesRole, number> = { ADMIN: 0, STAFF: 0, VIEWER: 0 }
  let locked = 0
  let mustChange = 0
  for (const person of people) {
    if (person.role in roles) {
      roles[person.role as SalesRole] += 1
    }
    if (!person.active) {
      locked += 1
    }
    if (person.mustChangePassword) {
      mustChange += 1
    }
  }
  return { total: people.length, roles, locked, mustChange }
}

/**
 * The client-side check before POST /api/auth/password. The server still
 * enforces the password policy; this only catches what it cannot see.
 */
export function passwordChangeProblem(input: { currentPassword: string, newPassword: string, confirmPassword: string }) {
  if (!input.currentPassword || !input.newPassword || !input.confirmPassword) {
    return 'Fill in all three password fields.'
  }
  if (input.newPassword !== input.confirmPassword) {
    return 'New password and confirmation do not match.'
  }
  return ''
}

export function signInProblem(identifier: string, password: string) {
  if (!identifier.trim() || !password) {
    return 'Enter your username or email and your password.'
  }
  return ''
}

const SECURITY_ACTIONS: Record<string, string> = {
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILURE: 'Sign-in failed',
  LOGOUT: 'Signed out',
  USER_CREATED: 'User created',
  ROLE_CHANGED: 'Role changed',
  USER_ACTIVATED: 'Account unlocked',
  USER_DEACTIVATED: 'Account locked',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_RESET: 'Password set by admin',
  PASSWORD_CHANGE_REQUIRED: 'Password change required',
  PUBLIC_INTAKE_REJECTED: 'Public intake rejected',
  PUBLIC_INTAKE_THROTTLED: 'Public intake throttled',
}

/** Readable label; unknown actions fall back to the raw code so nothing is hidden. */
export function securityActionLabel(action: string) {
  return SECURITY_ACTIONS[action] ?? action
}

export const SECURITY_RESULTS = [
  { value: 'SUCCESS', label: 'Success', tone: 'success' },
  { value: 'FAILURE', label: 'Failure', tone: 'danger' },
  { value: 'DENIED', label: 'Denied', tone: 'warning' },
] as const

export function securityResultTone(result: string): 'success' | 'danger' | 'warning' | 'neutral' {
  return SECURITY_RESULTS.find(item => item.value === result)?.tone ?? 'neutral'
}

export function securityResultLabel(result: string) {
  return SECURITY_RESULTS.find(item => item.value === result)?.label ?? result
}

export function formatAccountWhen(value: string | Date | null | undefined, fallback = 'Never') {
  if (!value) {
    return fallback
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? fallback : date.toLocaleString()
}
