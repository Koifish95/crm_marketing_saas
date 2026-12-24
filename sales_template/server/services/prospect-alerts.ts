/**
 * Emails to the owner about the prospect desk: a batch is waiting, a prospect replied, sending paused.
 *
 * An alert is first stored under a unique key, then sent. The key stops a repeat (after a restart, or
 * when two ticks overlap); a failed send is tried again until the alert expires. Prospects are never
 * emailed from here: the recipients come only from the environment (see lead-notify.ts).
 *
 * Every alert carries a link, so without a valid NUXT_PUBLIC_ORIGIN alerts are stored but held: they go
 * out once the address is set, if they have not expired. Settings, Prospect desk says so meanwhile.
 */
import { createHash, randomUUID } from 'node:crypto'
import { and, asc, eq, gt, isNull, lte, notInArray, or } from 'drizzle-orm'
import { readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import type { Database } from '../database'
import { salesProspectAlerts, salesProspects } from '../database/schema'
import { denverWeekdayAndHour, PROSPECT_DESK_SETTING_KEY } from '../../shared/utils/prospect-desk'
import { addCalendarDays, denverDayStartUtc, denverYmd } from '../../shared/utils/time'
import {
  buildBatchWaitingAlert,
  buildReplyAlert,
  buildSendingPausedAlert,
  fillAlertLinks,
  leadNotifyConfigFromEnv,
  sendNotifyEmail,
  type LeadNotifyConfig,
} from './lead-notify'
import { readProspectDeskConfig } from './prospect-desk-settings'

export const BATCH_ALERT_LAST_DATE_KEY = 'sales.prospect_batch_alert_last_date'
const BATCH_ALERT_HOUR = 8
const RETRY_AFTER_MS = 5 * 60_000
// Resend remembers an idempotency key for 24 hours, so a retry stays safe only inside that.
const EXPIRES_AFTER_MS = 23 * 60 * 60_000

export type ProspectAlertOptions = {
  /** Null sends nothing. Undefined reads the environment. */
  notifyConfig?: LeadNotifyConfig | null
  fetchImpl?: typeof fetch
}

/** True when alerts could be emailed except that the app's web address, needed for their links, is not set. */
export function ownerAlertsNeedAddress(env: NodeJS.ProcessEnv = process.env) {
  const notify = leadNotifyConfigFromEnv(env)
  return Boolean(notify && !notify.origin)
}

export type ProspectAlerts = ReturnType<typeof createProspectAlerts>

/** The alerts for one desk tick. Only `reply` can throw; any other failed alert never stops the desk. */
export function createProspectAlerts(db: Database, nowMs: number, options: ProspectAlertOptions = {}) {
  const notify = options.notifyConfig === undefined ? leadNotifyConfigFromEnv() : options.notifyConfig

  async function guarded(work: (notify: LeadNotifyConfig) => Promise<void>) {
    if (!notify) {
      return
    }
    try {
      await work(notify)
    } catch (error) {
      console.error('[prospect-alerts]', error instanceof Error ? error.message : error)
    }
  }

  /** The insert, not yet run: await it, or put it in a batch. */
  function queue(alertKey: string, email: { subject: string, text: string }, expiresAtMs = nowMs + EXPIRES_AFTER_MS) {
    return db.insert(salesProspectAlerts).values({
      alertKey,
      sendToken: randomUUID(),
      subject: email.subject,
      body: email.text,
      createdAt: new Date(nowMs),
      expiresAt: new Date(expiresAtMs),
    }).onConflictDoNothing()
  }

  async function queueBatch(config: LeadNotifyConfig, ownerAlerts: boolean) {
    const { weekday, hour } = denverWeekdayAndHour(nowMs)
    const today = denverYmd(nowMs)
    if (weekday === 'Sat' || weekday === 'Sun' || hour < BATCH_ALERT_HOUR) {
      return
    }
    if ((await readAppSetting(db, BATCH_ALERT_LAST_DATE_KEY))?.value === today) {
      return
    }
    if (ownerAlerts) {
      const waiting = await db.select({ name: salesProspects.name }).from(salesProspects)
        .where(and(
          eq(salesProspects.outreachStatus, 'awaiting_approval'),
          notInArray(salesProspects.status, ['promoted', 'do_not_contact']),
        ))
        .orderBy(asc(salesProspects.updatedAt), asc(salesProspects.id))
      if (waiting.length) {
        await queue(
          `batch:${today}`,
          buildBatchWaitingAlert(waiting.map(row => row.name), config),
          denverDayStartUtc(addCalendarDays(today, 1)),
        )
      }
    }
    // Recorded even when nothing was waiting: a business found later today waits for the next weekday.
    await upsertAppSetting(db, BATCH_ALERT_LAST_DATE_KEY, today, null)
  }

  async function sendQueued(config: LeadNotifyConfig) {
    const { origin } = config
    if (!origin) {
      return
    }
    const due = and(
      isNull(salesProspectAlerts.sentAt),
      gt(salesProspectAlerts.expiresAt, new Date(nowMs)),
      or(isNull(salesProspectAlerts.lastAttemptAt), lte(salesProspectAlerts.lastAttemptAt, new Date(nowMs - RETRY_AFTER_MS))),
    )
    const rows = await db.select().from(salesProspectAlerts).where(due).orderBy(asc(salesProspectAlerts.id))
    for (const row of rows) {
      // Claimed in one statement, so an overlapping tick skips it. The filled text is kept: a retry
      // under the same idempotency key must be the same email.
      const body = fillAlertLinks(row.body, origin)
      const claimed = await db.update(salesProspectAlerts).set({ body, lastAttemptAt: new Date(nowMs) })
        .where(and(eq(salesProspectAlerts.id, row.id), due))
        .returning({ id: salesProspectAlerts.id })
      if (!claimed.length) {
        continue
      }
      const result = await sendNotifyEmail(
        { from: config.from, to: config.to, subject: row.subject, text: body },
        `prospect alert ${row.id}`,
        config,
        { fetchImpl: options.fetchImpl, idempotencyKey: row.sendToken },
      )
      if (result.sent) {
        await db.update(salesProspectAlerts).set({ sentAt: new Date(nowMs) }).where(eq(salesProspectAlerts.id, row.id))
      }
    }
  }

  return {
    /**
     * The alert for a real reply, for the caller to save in the same batch as the reply, so a stored reply
     * always has its alert. Empty when alerts are off. Throws if the desk cannot be read: the reply then
     * stays unread and is tried again. `messageId` is the reply's own id; without one its text identifies it.
     */
    async reply(input: { prospectId: number, outreachMessageId: number, messageId: string | null, subject: string, text: string, excerpt: string }) {
      if (!notify || !(await readProspectDeskConfig(db)).ownerAlerts) {
        return []
      }
      const [prospect] = await db.select({ name: salesProspects.name }).from(salesProspects)
        .where(eq(salesProspects.id, input.prospectId)).limit(1)
      const identity = createHash('sha256').update(input.messageId || `${input.subject}\n${input.text}`).digest('hex')
      return [queue(
        `reply:${input.outreachMessageId}:${identity}`,
        buildReplyAlert({ id: input.prospectId, name: prospect?.name, excerpt: input.excerpt }),
      )]
    },

    /** Call just before the pause is saved. Keyed by the running settings it ends, so each pause alerts once. */
    paused(reason: string) {
      return guarded(async (config) => {
        const row = await readAppSetting(db, PROSPECT_DESK_SETTING_KEY)
        const desk = await readProspectDeskConfig(db)
        if (!desk.ownerAlerts || desk.senderPaused) {
          return
        }
        await queue(`pause:${row?.updatedAt?.getTime() ?? 0}`, buildSendingPausedAlert(reason, config))
      })
    },

    /** Queues today's batch email when it is due, then sends whatever is queued. */
    run() {
      return guarded(async (config) => {
        const desk = await readProspectDeskConfig(db)
        if (!desk.enabled) {
          return
        }
        await queueBatch(config, desk.ownerAlerts)
        if (desk.ownerAlerts) {
          await sendQueued(config)
        }
      })
    },
  }
}
