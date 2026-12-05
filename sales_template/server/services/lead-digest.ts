/**
 * The daily digest of suspicious website leads (WO-2026-12-04-top-tier-lead-screening).
 *
 * Once a day, at the configured local hour, one email lists the rule-screened suspicious
 * leads that have not been in a digest yet. A lead that arrives after today's digest waits
 * for tomorrow's. The last digest date is stored, so a restart never sends twice.
 */
import { and, eq, inArray, like } from 'drizzle-orm'
import { readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import type { Database } from '../database'
import { salesLeads, salesNotes } from '../database/schema'
import { parseScreeningReasons } from '../../shared/utils/screening'
import { utcNowMs } from '../../shared/utils/time'
import {
  type LeadNotifyConfig,
  buildSuspiciousDigestEmail,
  leadNotifyConfigFromEnv,
  sendNotifyEmail,
} from './lead-notify'
import {
  LEAD_DIGEST_LAST_SENT_KEY,
  type LeadScreeningSettings,
  pendingDigestLeads,
  readLeadScreeningSettings,
} from './lead-screening'

/** Local calendar date (YYYY-MM-DD) and hour in a time zone. */
export function localDateAndHour(nowMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs))
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

/** The local date to send for, or null when today's digest is not due (or already done). */
export function digestDueDate(nowMs: number, settings: LeadScreeningSettings, lastSentDate: string | null) {
  const { date, hour } = localDateAndHour(nowMs, settings.digestTimeZone)
  if (hour < settings.digestHour || lastSentDate === date) {
    return null
  }
  return date
}

async function inquiryMessages(db: Database, leadIds: number[]) {
  if (!leadIds.length) {
    return new Map<number, string>()
  }
  const rows = await db.select({ recordId: salesNotes.recordId, body: salesNotes.body })
    .from(salesNotes)
    .where(and(
      eq(salesNotes.recordKind, 'lead'),
      inArray(salesNotes.recordId, leadIds),
      like(salesNotes.body, 'Website inquiry:%'),
    ))
  return new Map(rows.map(row => [row.recordId, row.body.replace(/^Website inquiry:\s*/, '')]))
}

export type DigestRunResult
  = | { ran: false, reason: 'not_due' | 'not_configured' }
    | { ran: true, sent: number, failed?: string }

/** Runs the digest if it is due. Safe to call often. */
export async function runSuspiciousDigest(db: Database, options: {
  nowMs?: number
  config?: LeadNotifyConfig | null
  fetchImpl?: typeof fetch
} = {}): Promise<DigestRunResult> {
  const nowMs = options.nowMs ?? utcNowMs()
  const settings = await readLeadScreeningSettings(db)
  const last = (await readAppSetting(db, LEAD_DIGEST_LAST_SENT_KEY))?.value ?? null
  const dueDate = digestDueDate(nowMs, settings, last)
  if (!dueDate) {
    return { ran: false, reason: 'not_due' }
  }
  const config = options.config === undefined ? leadNotifyConfigFromEnv(process.env, settings.alertRecipients) : options.config
  if (!config) {
    return { ran: false, reason: 'not_configured' }
  }
  const leads = await pendingDigestLeads(db)
  if (leads.length) {
    const messages = await inquiryMessages(db, leads.map(lead => lead.id))
    const email = buildSuspiciousDigestEmail(leads.map(lead => ({
      id: lead.id,
      name: lead.displayName,
      email: lead.email,
      phone: lead.phone,
      message: messages.get(lead.id) ?? null,
      service: lead.jobService,
      address: lead.jobAddress,
      zip: lead.jobZip,
      timeline: lead.jobTimeline,
      reasons: parseScreeningReasons(lead.screeningReasons),
    })), config)
    const result = await sendNotifyEmail(email, `suspicious digest (${leads.length})`, config, { fetchImpl: options.fetchImpl })
    if (!result.sent) {
      // Not recorded, so the next tick tries again.
      return { ran: true, sent: 0, failed: result.reason }
    }
    const at = new Date(nowMs)
    const ids = leads.map(lead => lead.id)
    await db.update(salesLeads).set({ digestedAt: at }).where(inArray(salesLeads.id, ids))
    await db.insert(salesNotes).values(ids.map(id => ({
      recordKind: 'lead',
      recordId: id,
      body: 'Email notification: included in the daily Suspicious digest (accepted by the email provider, not a delivery confirmation).',
      authorUserId: null,
      createdAt: at,
    })))
  }
  await upsertAppSetting(db, LEAD_DIGEST_LAST_SENT_KEY, dueDate, null)
  return { ran: true, sent: leads.length }
}
