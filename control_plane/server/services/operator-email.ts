import { createHash } from 'node:crypto'
import { NOTIFY_FROM_NAME, RESEND_API_KEY_NAME } from './transactional-email'

/**
 * Email to the platform operator, through the sender the Control Plane already has (Resend).
 * Off unless a recipient and a sender are set. Never throws and never logs the key.
 */
export const OPERATOR_ALERT_EMAIL_NAME = 'OPERATOR_ALERT_EMAIL'
const DEFAULT_FROM = 'Nuxxion <notifications@nuxxion.com>'
const RESEND_EMAILS_URL = 'https://api.resend.com/emails'
const TIMEOUT_MS = 10_000
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

export type OperatorEmailConfig = { apiKey: string, from: string, to: string }
export type OperatorEmail = { subject: string, text: string }
export type OperatorEmailResult = { sent: boolean, reason?: string }
export type SendOperatorEmail = (email: OperatorEmail, config: OperatorEmailConfig) => Promise<OperatorEmailResult>

export function operatorEmailConfig(env: NodeJS.Dict<string | undefined> = process.env):
  { config: OperatorEmailConfig, offReason: null } | { config: null, offReason: string } {
  const to = env[OPERATOR_ALERT_EMAIL_NAME]?.trim()
  const apiKey = env[RESEND_API_KEY_NAME]?.trim()
  if (!to) {
    return { config: null, offReason: `${OPERATOR_ALERT_EMAIL_NAME} is not set.` }
  }
  if (!EMAIL.test(to)) {
    return { config: null, offReason: `${OPERATOR_ALERT_EMAIL_NAME} is not one valid email address.` }
  }
  if (!apiKey) {
    return { config: null, offReason: `the email sender is not set up (${RESEND_API_KEY_NAME}).` }
  }
  return { config: { apiKey, to, from: env[NOTIFY_FROM_NAME]?.trim() || DEFAULT_FROM }, offReason: null }
}

export async function sendOperatorEmail(
  email: OperatorEmail,
  config: OperatorEmailConfig,
  options: { fetchImpl?: typeof fetch, timeoutMs?: number, idempotent?: boolean } = {},
): Promise<OperatorEmailResult> {
  const body = JSON.stringify({ from: config.from, to: [config.to], subject: email.subject, text: email.text })
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  let reason: string
  try {
    const response = await (options.fetchImpl ?? fetch)(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        'authorization': `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
        // A retry of the same alert after a lost answer or a crash is then delivered once.
        ...(options.idempotent === false ? {} : { 'idempotency-key': createHash('sha256').update(body).digest('hex') }),
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.ok) {
      return { sent: true }
    }
    reason = `the email service answered ${response.status}`
  } catch (error) {
    reason = error instanceof Error && error.name === 'TimeoutError'
      ? `no answer from the email service in ${Math.round(timeoutMs / 1000)} seconds`
      : 'the email service could not be reached'
  }
  console.error(`[operator-alerts] email not sent: ${reason}`)
  return { sent: false, reason }
}

export function sendOperatorTestEmail(config: OperatorEmailConfig, options: { fetchImpl?: typeof fetch } = {}) {
  return sendOperatorEmail({
    subject: 'Test: Control Plane alerts work',
    text: [
      'This is a test from the Nuxxion Control Plane. Nothing is wrong.',
      '',
      'Outages, failed backups, certificate problems and low disk space are emailed to this address.',
    ].join('\n'),
  }, config, { ...options, idempotent: false })
}
