/**
 * Emails the environment's admin when a lead arrives from the website.
 *
 * Transactional only: one email per new lead, sent through the Resend API from the
 * Nuxxion notifications sender. It is off unless RESEND_API_KEY and a recipient are set,
 * it never throws, and it never logs the key. Prospect outreach does not use this sender; the
 * prospect desk's alerts to the owner (prospect-alerts.ts) do.
 */

import { isNonProductionAppEnv, readAppEnv } from '@crm/core/shared/utils/app-env'

const RESEND_EMAILS_URL = 'https://api.resend.com/emails'
export const DEFAULT_NOTIFY_FROM = 'Nuxxion <notifications@nuxxion.com>'
const TIMEOUT_MS = 10_000
const MAX_FIELD = 4_000

export interface LeadNotifyConfig {
  apiKey: string
  from: string
  to: string[]
  origin: string | null
  appName: string
}

export interface NewLeadSummary {
  id: number
  name?: string | null
  email?: string | null
  phone?: string | null
  message?: string | null
  source?: string | null
  service?: string | null
  address?: string | null
  zip?: string | null
  timeline?: string | null
}

/** "Label: value" lines for the job details that were sent. */
function jobLines(job: { service?: string | null, address?: string | null, zip?: string | null, timeline?: string | null }) {
  return [
    ['Service', job.service],
    ['Address', job.address],
    ['ZIP', job.zip],
    ['Timeline', job.timeline],
  ].flatMap(([label, value]) => (oneLine(value) ? [`${label}: ${oneLine(value)}`] : []))
}

export interface LeadNotifyResult {
  sent: boolean
  reason?: string
}

export const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

export function isEmail(value: string) {
  return EMAIL.test(value)
}

/** Replaces control characters with a space; LF survives only when keepNewlines is set. */
function stripControls(value: string, keepNewlines: boolean) {
  let out = ''
  for (const ch of value) {
    const code = ch.charCodeAt(0)
    if (code < 32 || code === 127) {
      out += keepNewlines && code === 10 ? '\n' : ' '
    } else {
      out += ch
    }
  }
  return out.replace(/ {2,}/g, ' ')
}

/** Control characters (including CR and LF) are removed from single-line values. */
function oneLine(value: string | null | undefined, max = 200) {
  return stripControls(String(value ?? ''), false).trim().slice(0, max)
}

function multiLine(value: string | null | undefined) {
  return stripControls(String(value ?? '').replace(/\r\n?/g, '\n'), true).trim().slice(0, MAX_FIELD)
}

/** True unless APP_ENV says production. An unreadable APP_ENV counts as non-production. */
function nonProduction(env: NodeJS.ProcessEnv) {
  try {
    return isNonProductionAppEnv(readAppEnv(env))
  } catch {
    return true
  }
}

/**
 * Null when the sender or the recipient is missing: then nothing is sent.
 * Production falls back to the admin email (NUXT_AUTH_EMAIL). A DEV or STAGE environment
 * never does: its admin is often the real customer, and test leads must not reach them.
 * Outside production, only an explicit LEAD_NOTIFY_TO receives email.
 */
export type NotifyRecipientSource = 'settings' | 'env' | 'admin' | 'none'

/**
 * Who lead emails go to, in order: the list saved on the Lead screening settings page;
 * then LEAD_NOTIFY_TO; then, in production only, the admin email (NUXT_AUTH_EMAIL).
 */
export function notifyRecipients(saved: string[] = [], env: NodeJS.ProcessEnv = process.env): { to: string[], source: NotifyRecipientSource } {
  const fromSettings = saved.map(address => address.trim()).filter(isEmail)
  if (fromSettings.length) {
    return { to: fromSettings, source: 'settings' }
  }
  const fromEnv = (env.LEAD_NOTIFY_TO ?? '').split(',').map(address => address.trim()).filter(isEmail)
  if (fromEnv.length) {
    return { to: fromEnv, source: 'env' }
  }
  const admin = nonProduction(env) ? '' : (env.NUXT_AUTH_EMAIL?.trim() ?? '')
  return isEmail(admin) ? { to: [admin], source: 'admin' } : { to: [], source: 'none' }
}

export function emailSenderConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.RESEND_API_KEY?.trim())
}

/** Null when the sender or every recipient is missing: then nothing is sent. */
export function leadNotifyConfigFromEnv(env: NodeJS.ProcessEnv = process.env, saved: string[] = []): LeadNotifyConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim()
  const { to } = notifyRecipients(saved, env)
  if (!apiKey || !to.length) {
    return null
  }
  const origin = env.NUXT_PUBLIC_ORIGIN?.trim().replace(/\/+$/, '') || null
  return {
    apiKey,
    from: env.NOTIFY_FROM?.trim() || DEFAULT_NOTIFY_FROM,
    to,
    origin: origin && /^https?:\/\//.test(origin) && URL.canParse(origin) ? origin : null,
    appName: oneLine(env.NUXT_PUBLIC_BRAND_NAME || env.NUXT_PUBLIC_APP_NAME || 'Nuxxion Sales', 120),
  }
}

export function buildLeadEmail(lead: NewLeadSummary, config: LeadNotifyConfig) {
  const name = oneLine(lead.name) || 'Someone'
  const email = oneLine(lead.email)
  const lines = [
    `A new lead came in for ${config.appName}.`,
    '',
    `Name: ${name}`,
    `Email: ${email || '(none)'}`,
    `Phone: ${oneLine(lead.phone) || '(none)'}`,
    `Source: ${oneLine(lead.source) || 'website'}`,
    ...jobLines(lead),
  ]
  const message = multiLine(lead.message)
  if (message) {
    lines.push('', 'Message:', message)
  }
  if (config.origin) {
    lines.push('', `Open the lead: ${config.origin}/leads/${lead.id}`)
  }
  lines.push('', 'You get this email because you are the admin of this Nuxxion Sales account.')
  return {
    from: config.from,
    to: config.to,
    subject: `New lead: ${name}`,
    text: lines.join('\n'),
    ...(email && isEmail(email) ? { reply_to: email } : {}),
  }
}

function redact(text: string, apiKey: string) {
  return apiKey ? text.split(apiKey).join('[redacted]') : text
}

export interface NotifyEmail {
  from: string
  to: string[]
  subject: string
  text: string
  reply_to?: string
}

/** Sends one transactional email through Resend. Never throws; never logs the key. */
export async function sendNotifyEmail(
  payload: NotifyEmail,
  label: string,
  config: LeadNotifyConfig,
  options: { fetchImpl?: typeof fetch, timeoutMs?: number, idempotencyKey?: string } = {},
): Promise<LeadNotifyResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TIMEOUT_MS)
  try {
    const response = await (options.fetchImpl ?? fetch)(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
        ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!response.ok) {
      const detail = redact((await response.text().catch(() => '')).slice(0, 300), config.apiKey)
      console.error(`[lead-notify] ${label} not sent: Resend returned ${response.status} ${detail}`)
      return { sent: false, reason: `status_${response.status}` }
    }
    console.info(`[lead-notify] ${label} emailed to the admin`)
    return { sent: true }
  } catch (error) {
    const reason = controller.signal.aborted ? 'timeout' : 'error'
    const detail = error instanceof Error ? redact(error.message, config.apiKey) : 'unknown error'
    console.error(`[lead-notify] ${label} not sent (${reason}): ${detail}`)
    return { sent: false, reason }
  } finally {
    clearTimeout(timer)
  }
}

/** Sends the new-lead email. Never throws; the result says whether Resend accepted it. */
export async function notifyNewLead(
  lead: NewLeadSummary,
  options: { config?: LeadNotifyConfig | null, fetchImpl?: typeof fetch, timeoutMs?: number } = {},
): Promise<LeadNotifyResult> {
  const config = options.config === undefined ? leadNotifyConfigFromEnv() : options.config
  if (!config) {
    return { sent: false, reason: 'not_configured' }
  }
  return sendNotifyEmail(buildLeadEmail(lead, config), `lead ${lead.id}`, config, options)
}

export interface DigestLead {
  id: number
  name?: string | null
  email?: string | null
  phone?: string | null
  message?: string | null
  service?: string | null
  address?: string | null
  zip?: string | null
  timeline?: string | null
  reasons: string[]
}

/** One email listing the suspicious leads since the last digest. */
export function buildSuspiciousDigestEmail(leads: DigestLead[], config: LeadNotifyConfig): NotifyEmail {
  const count = leads.length
  const lines = [
    `${count} website ${count === 1 ? 'lead was' : 'leads were'} marked Suspicious for ${config.appName}.`,
    'They might be real, so have a quick look. Anything clearly real can be moved to Real on the lead page.',
  ]
  for (const lead of leads) {
    lines.push(
      '',
      '----------------------------------------',
      `Name: ${oneLine(lead.name) || 'Someone'}`,
      `Email: ${oneLine(lead.email) || '(none)'}`,
      `Phone: ${oneLine(lead.phone) || '(none)'}`,
      ...jobLines(lead),
      `Why suspicious: ${oneLine(lead.reasons.join('; '), 500) || '(not recorded)'}`,
    )
    const message = multiLine(lead.message).slice(0, 1_000)
    if (message) {
      lines.push('Message:', message)
    }
    if (config.origin) {
      lines.push(`Open the lead: ${config.origin}/leads/${lead.id}`)
    }
  }
  lines.push('', 'Spam is not emailed. It stays in Nuxxion under Leads, filter Spam.')
  lines.push('You get this email because you are the admin of this Nuxxion Sales account.')
  return {
    from: config.from,
    to: config.to,
    subject: `${count} suspicious ${count === 1 ? 'lead' : 'leads'} to review`,
    text: lines.join('\n'),
  }
}

const ALERT_NAMES_SHOWN = 5

const ALERT_FOOTER = [
  '',
  'You get this email because you are the admin of this Nuxxion Sales account.',
  'Turn these alerts off in Settings, Prospect desk.',
]

// Stands for the app's web address until the alert is sent. A control character, so names and
// reply text (which have those removed) can never contain it.
const ORIGIN_SLOT = '\u0001'

function alertLink(label: string, path: string) {
  return `${label}: ${ORIGIN_SLOT}${path}`
}

/** Puts the app's web address into an alert's links. */
export function fillAlertLinks(text: string, origin: string) {
  return text.split(ORIGIN_SLOT).join(origin)
}

/** Owner alert: businesses are waiting for approval on the prospect desk. */
export function buildBatchWaitingAlert(names: string[], config: LeadNotifyConfig) {
  const count = names.length
  const more = count - ALERT_NAMES_SHOWN
  const subject = `${count} ${count === 1 ? 'business is' : 'businesses are'} awaiting your OK`
  return {
    subject,
    text: [
      `${subject} in ${config.appName}. Nothing is sent to them until you approve.`,
      '',
      ...names.slice(0, ALERT_NAMES_SHOWN).map(name => `- ${oneLine(name)}`),
      ...(more > 0 ? [`- and ${more} more`] : []),
      '',
      alertLink('Review the batch', '/prospects?view=awaiting_approval'),
      ...ALERT_FOOTER,
    ].join('\n'),
  }
}

/** Owner alert: a prospect sent a real reply. */
export function buildReplyAlert(prospect: { id: number, name?: string | null, excerpt: string }) {
  const name = oneLine(prospect.name) || 'A prospect'
  return {
    subject: `${name} replied`,
    text: [
      `${name} replied to your outreach email. No more automatic emails go to them.`,
      '',
      'Their reply:',
      multiLine(prospect.excerpt) || '(no text)',
      '',
      alertLink('Open the prospect', `/prospects/${prospect.id}`),
      'Answer from your outreach mailbox. A reply to this alert does not reach them.',
      ...ALERT_FOOTER,
    ].join('\n'),
  }
}

/** Owner alert: the desk paused sending by itself. */
export function buildSendingPausedAlert(reason: string, config: LeadNotifyConfig) {
  return {
    subject: 'Prospect sending is paused',
    text: [
      `Prospect sending is paused in ${config.appName}.`,
      '',
      `Reason: ${oneLine(reason, 300)}`,
      '',
      alertLink('Resume sending', '/prospects'),
      alertLink('Prospect desk settings', '/settings/prospects'),
      ...ALERT_FOOTER,
    ].join('\n'),
  }
}

/** A short email that proves delivery to the current recipients. */
export function buildTestEmail(config: LeadNotifyConfig): NotifyEmail {
  return {
    from: config.from,
    to: config.to,
    subject: `Test: lead emails for ${config.appName} are working`,
    text: [
      `This is a test from ${config.appName}.`,
      '',
      'New Real leads and the daily Suspicious digest are sent to:',
      ...config.to.map(address => `- ${address}`),
      '',
      'If this landed in spam, mark it "Not spam" and add the sender to your contacts.',
    ].join('\n'),
  }
}
