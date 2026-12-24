import { createHash, randomBytes } from 'node:crypto'
import { asc, eq } from 'drizzle-orm'
import { DomainError } from '@crm/core/server/services/errors'
import type { Database } from '../database'
import { salesProspectInbound, salesProspectMessages, salesProspects } from '../database/schema'
import {
  classifyProspectReply,
  mailboxMissing,
  mailboxReady,
  nextSequenceStep,
  publicProspectDeskConfig,
  qualificationFailure,
  renderProspectTouch,
  reviewProspect,
  REJECTION_REASONS,
  senderBlock,
  senderBlockReason,
  senderCanRun,
  sendWindowNotice,
  sendingIsHeld,
  touchDueAt,
  type DeskView,
  type ProspectDeskConfig,
  type SendingHold,
} from '../../shared/utils/prospect-desk'
import { BUSINESS_TIMEZONE, denverYmd, utcNowMs } from '../../shared/utils/time'
import { pauseProspectDeskUpdate, readProspectDeskConfig, saveProspectDeskInternal } from './prospect-desk-settings'
import { createProspectAlerts, type ProspectAlertOptions, type ProspectAlerts } from './prospect-alerts'
import { createSmtpImapMailbox, MailboxLoginError, SmtpSendError, type InboundMail, type ProspectMailbox, type SendOutcome } from './prospect-mailbox'
import { markProspectDoNotContact, requalifyStoredProspects } from './prospects'

type ProspectRow = typeof salesProspects.$inferSelect
type MessageRow = typeof salesProspectMessages.$inferSelect

function nowDate(nowMs: number) {
  return new Date(nowMs)
}

function messageIdFor(prospectId: number, step: number) {
  return `<p${prospectId}.s${step}.${randomBytes(6).toString('hex')}@prospects.nuxxion.local>`
}

function excerpt(value: string) {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.slice(0, 500)
}

export async function pauseProspect(db: Database, id: number) {
  const [prospect] = await db.select().from(salesProspects).where(eq(salesProspects.id, id)).limit(1)
  if (!prospect) {
    throw new DomainError('Prospect not found.', 404)
  }
  if (prospect.status === 'promoted' || prospect.status === 'do_not_contact') {
    throw new DomainError('This business is no longer in the sending queue.')
  }
  await db.update(salesProspects).set({
    outreachStatus: 'paused',
    nextTouchAt: null,
    updatedAt: nowDate(utcNowMs()),
  }).where(eq(salesProspects.id, id))
}

export async function resumeProspectSending(db: Database, actorUserId: number | null) {
  const config = await readProspectDeskConfig(db)
  return saveProspectDeskInternal(db, {
    ...config,
    senderPaused: false,
    senderPausedReason: null,
  }, actorUserId)
}

// The only way sending starts: a separate confirm after the settings are saved or the pause is lifted.
export async function startProspectSending(db: Database, actorUserId: number | null) {
  const config = await readProspectDeskConfig(db)
  if (!senderCanRun(config)) {
    throw new DomainError(senderBlockReason(config, utcNowMs(), 0, null) ?? 'Sending is not ready.')
  }
  await saveProspectDeskInternal(db, { ...config, sendingStarted: true }, actorUserId)
  return prospectSendingHold(db)
}

export async function prospectSendingHold(db: Database): Promise<SendingHold> {
  const config = await readProspectDeskConfig(db)
  return sendingHoldFor(config, await db.select().from(salesProspects), await db.select().from(salesProspectMessages))
}

// Counts with the sender's own check, so the confirm never leaves out a business that would be emailed.
function sendingHoldFor(config: ProspectDeskConfig, prospects: ProspectRow[], messages: MessageRow[]): SendingHold {
  let approved = 0
  let inSequence = 0
  for (const row of prospects) {
    const step = sendableStep(config, row, messages, Number.POSITIVE_INFINITY)
    if (step === 1) {
      // The tick rechecks unsent ready rows against the email rules before it sends.
      approved += row.outreachStatus === 'ready' && qualificationFailure(row) ? 0 : 1
    } else if (step) {
      inSequence += 1
    }
  }
  return { held: sendingIsHeld(config), approved, inSequence }
}

export async function recordProspectOpen(db: Database, token: string) {
  const config = await readProspectDeskConfig(db)
  if (!config.publicBaseUrl) {
    return false
  }
  const [message] = await db.select().from(salesProspectMessages)
    .where(eq(salesProspectMessages.openToken, token))
    .limit(1)
  if (!message || message.openedAt) {
    return Boolean(message)
  }
  await db.update(salesProspectMessages).set({
    openedAt: nowDate(utcNowMs()),
  }).where(eq(salesProspectMessages.id, message.id))
  return true
}

const LOGIN_FAILED_REASON = 'The mailbox login failed, so sending is paused. Check the mailbox password in Settings, then resume.'

export async function runProspectTick(db: Database, options: {
  nowMs?: number
  mailbox?: ProspectMailbox
} & ProspectAlertOptions = {}) {
  const nowMs = options.nowMs ?? utcNowMs()
  const alerts = createProspectAlerts(db, nowMs, options)
  try {
    return await deskTick(db, nowMs, alerts, options.mailbox)
  } finally {
    // Also when the mailbox could not be read: the owner still hears about the batch or the pause.
    await alerts.run()
  }
}

async function pauseSending(db: Database, config: ProspectDeskConfig, reason: string, alerts: ProspectAlerts) {
  const alert = await alerts.paused(reason)
  const { next, update } = pauseProspectDeskUpdate(db, config, reason)
  // One transaction: if the alert cannot be saved, neither is the pause. This tick then stops, and the next one tries both again.
  await db.batch([update, ...alert])
  return next
}

/** Pauses after the mail server refused the login in `tried`. One saved since then has not failed yet: the next tick tries it. */
async function pauseForLogin(db: Database, tried: ProspectDeskConfig, alerts: ProspectAlerts) {
  const latest = await readProspectDeskConfig(db)
  const sameLogin = latest.mailboxUsername === tried.mailboxUsername && latest.mailboxPassword === tried.mailboxPassword
  if (sameLogin && !latest.senderPaused) {
    await pauseSending(db, latest, LOGIN_FAILED_REASON, alerts)
  }
}

async function deskTick(db: Database, nowMs: number, alerts: ProspectAlerts, givenMailbox?: ProspectMailbox) {
  const config = await readProspectDeskConfig(db)
  if (!config.enabled) {
    return { sent: 0, polled: 0, blockReason: 'Prospects are turned off.' }
  }
  const mailbox = givenMailbox ?? (mailboxReady(config) ? createSmtpImapMailbox(config) : null)
  let polled = 0
  try {
    await mailbox?.poll(async (item) => {
      polled += await applyInbound(db, item, nowMs, alerts) ? 1 : 0
    })
  } catch (error) {
    // Reading replies logs in before sending does, so a wrong password shows up here first.
    if (error instanceof MailboxLoginError) {
      await pauseForLogin(db, config, alerts)
    }
    throw error
  }
  const refreshed = await readProspectDeskConfig(db)
  const messages = await db.select().from(salesProspectMessages)
  const sentToday = messages.filter(row => row.sentAt && denverYmd(row.sentAt.getTime()) === denverYmd(nowMs)).length
  const bouncedToday = messages.filter(row => row.bouncedAt && denverYmd(row.bouncedAt.getTime()) === denverYmd(nowMs)).length
  let activeConfig = refreshed
  if (!refreshed.senderPaused && bouncedToday >= refreshed.bouncePauseLine) {
    activeConfig = await pauseSending(db, refreshed, `${bouncedToday} ${bouncedToday === 1 ? 'bounce' : 'bounces'} today reached the pause line.`, alerts)
  }
  const lastSentAtMs = messages.reduce((latest, row) => {
    const ms = row.sentAt?.getTime() ?? 0
    return ms > latest ? ms : latest
  }, 0) || null
  const blockReason = senderBlockReason(activeConfig, nowMs, sentToday, lastSentAtMs)
  if (blockReason || !mailbox) {
    return { sent: 0, polled, blockReason: blockReason || 'Connect the mailbox and add the postal address before anything sends.' }
  }
  // Approved rows stored before the current email rules must not send on the strength of an old check.
  await requalifyStoredProspects(db)
  const prospect = await nextSendable(db, activeConfig, nowMs)
  if (!prospect) {
    return { sent: 0, polled, blockReason: null }
  }
  try {
    await sendTouch(db, mailbox, activeConfig, prospect, nowMs, alerts)
  } catch (error) {
    return {
      sent: 0,
      polled,
      blockReason: error instanceof Error ? error.message : 'The message was not accepted.',
    }
  }
  return { sent: 1, polled, blockReason: null }
}

async function nextSendable(db: Database, config: ProspectDeskConfig, nowMs: number) {
  const rows = await db.select().from(salesProspects).orderBy(asc(salesProspects.id))
  const messages = await db.select().from(salesProspectMessages)
  for (const row of rows) {
    const step = sendableStep(config, row, messages, nowMs)
    if (step) {
      return { row, step }
    }
  }
  return null
}

// The touch the sender would mail this business at nowMs, or null. Infinity asks which touch goes next, whenever it is due.
function sendableStep(config: ProspectDeskConfig, row: ProspectRow, messages: MessageRow[], nowMs: number) {
  if (row.status === 'promoted' || row.status === 'do_not_contact' || !row.email) {
    return null
  }
  if (row.outreachStatus !== 'ready' && row.outreachStatus !== 'active' && row.outreachStatus !== 'queued') {
    return null
  }
  const own = messages.filter(message => message.prospectId === row.id)
  if (own.some(message => message.replyAt || message.bouncedAt)) {
    return null
  }
  const step = nextSequenceStep({
    sentSteps: own.filter(message => message.sentAt).map(message => message.step),
    sequenceStartedAtMs: row.sequenceStartedAt?.getTime() ?? null,
    nowMs,
    secondTouchDays: config.secondTouchDays,
    thirdTouchDays: config.thirdTouchDays,
  })
  if (!step || !renderTouch(config, row, step)) {
    return null
  }
  if (step > 1 && row.nextTouchAt && row.nextTouchAt.getTime() > nowMs) {
    return null
  }
  return step
}

// Null when the touch must not go out as it would read.
function renderTouch(config: ProspectDeskConfig, row: typeof salesProspects.$inferSelect, step: number) {
  const touch = renderProspectTouch(config, row, step)
  return touch && !touch.problem ? touch : null
}

async function sendTouch(
  db: Database,
  mailbox: ProspectMailbox,
  config: ProspectDeskConfig,
  target: { row: typeof salesProspects.$inferSelect, step: number },
  nowMs: number,
  alerts: ProspectAlerts,
) {
  const template = config.templates[target.step - 1]
  if (!template || !target.row.email) {
    return
  }
  const rendered = renderTouch(config, target.row, target.step)
  if (!rendered) {
    return
  }
  const { subject, text } = rendered
  const providerMessageId = messageIdFor(target.row.id, target.step)
  const openToken = randomBytes(12).toString('hex')
  const html = config.publicBaseUrl
    ? `<p>${text.replaceAll('\n', '<br>')}</p><img src="${config.publicBaseUrl}/api/public/outreach/${openToken}" alt="" width="1" height="1">`
    : null
  const createdAt = nowDate(nowMs)
  await db.insert(salesProspectMessages).values({
    prospectId: target.row.id,
    step: target.step,
    subject,
    body: text,
    delivery: 'queued',
    providerMessageId,
    openToken,
    createdAt,
  })
  try {
    await mailbox.send({
      messageId: providerMessageId,
      fromName: config.fromName,
      fromAddress: config.mailboxUsername,
      to: target.row.email,
      subject,
      text,
      html,
    })
  } catch (error) {
    // Only a refusal from the recipient's side is a bounce. Anything we cannot classify is treated as uncertain:
    // never counted as a bounce, never resent blindly.
    const outcome: SendOutcome = error instanceof SmtpSendError ? error.outcome : 'uncertain'
    if (outcome === 'rejected') {
      await db.update(salesProspectMessages).set({
        delivery: 'bounced',
        bouncedAt: createdAt,
      }).where(eq(salesProspectMessages.providerMessageId, providerMessageId))
      await db.update(salesProspects).set({
        outreachStatus: 'bounced',
        nextTouchAt: null,
        updatedAt: createdAt,
      }).where(eq(salesProspects.id, target.row.id))
    } else if (outcome === 'not_sent') {
      // Nothing left the desk: drop the attempt so a later tick sends this touch.
      await db.delete(salesProspectMessages).where(eq(salesProspectMessages.providerMessageId, providerMessageId))
      if (error instanceof SmtpSendError && error.stage === 'auth') {
        // Retrying a wrong password every tick can get the mailbox locked.
        await pauseForLogin(db, config, alerts)
      }
    } else {
      await db.update(salesProspectMessages).set({
        delivery: 'uncertain',
      }).where(eq(salesProspectMessages.providerMessageId, providerMessageId))
      await db.update(salesProspects).set({
        outreachStatus: 'needs_you',
        nextTouchAt: null,
        updatedAt: createdAt,
      }).where(eq(salesProspects.id, target.row.id))
    }
    throw error
  }
  const sequenceStartedAt = target.row.sequenceStartedAt ?? createdAt
  await db.update(salesProspectMessages).set({
    delivery: 'sent',
    sentAt: createdAt,
  }).where(eq(salesProspectMessages.providerMessageId, providerMessageId))
  await db.update(salesProspects).set({
    outreachStatus: target.step === 3 ? 'stopped' : 'active',
    sequenceStartedAt,
    nextTouchAt: nextTouchFor(config, sequenceStartedAt.getTime(), target.step),
    updatedAt: createdAt,
  }).where(eq(salesProspects.id, target.row.id))
}

function nextTouchFor(config: ProspectDeskConfig, sequenceStartedAtMs: number, stepJustSent: number) {
  if (stepJustSent === 1) {
    return new Date(touchDueAt(sequenceStartedAtMs, config.secondTouchDays))
  }
  if (stepJustSent === 2) {
    return new Date(touchDueAt(sequenceStartedAtMs, config.thirdTouchDays))
  }
  return null
}

/**
 * Saves one inbound mail. It can come again if the app stops before the mail is marked read, so each one is
 * recorded with its changes and applied only once. False when it is not ours or was already applied.
 */
async function applyInbound(db: Database, item: InboundMail, nowMs: number, alerts: ProspectAlerts) {
  const messages = await db.select().from(salesProspectMessages)
  // A reply names our Message-ID in its headers; a bounce often only quotes it in the body.
  const headerIds = `${item.inReplyTo ?? ''} ${item.subject}`
  const quoted = new Set(item.outreachIds ?? [])
  const named = (id: string) => quoted.has(id) || item.text.includes(id)
  const match = messages.find(message => message.providerMessageId && headerIds.includes(message.providerMessageId))
    ?? messages.find(message => message.providerMessageId && named(message.providerMessageId))
  if (!match) {
    return false
  }
  // The mail's own id. Without one, its number in the mailbox tells two mails with the same words apart.
  const identity = createHash('sha256').update(item.messageId || `${item.uid ?? ''}\n${item.subject}\n${item.text}`).digest('hex')
  const inboundKey = `${match.id}:${identity}`
  const [applied] = await db.select({ id: salesProspectInbound.id }).from(salesProspectInbound)
    .where(eq(salesProspectInbound.inboundKey, inboundKey)).limit(1)
  if (applied) {
    return false
  }
  const kind = classifyProspectReply(item.subject, item.text)
  const stamp = nowDate(nowMs)
  // Saved in the same transaction as the changes. The unique key undoes the lot if an overlapping tick got there first.
  const record = db.insert(salesProspectInbound).values({ inboundKey, createdAt: stamp })
  if (kind === 'bounce') {
    await db.batch([
      record,
      db.update(salesProspectMessages).set({
        delivery: 'bounced',
        bouncedAt: stamp,
        replyExcerpt: excerpt(item.text),
      }).where(eq(salesProspectMessages.id, match.id)),
      db.update(salesProspects).set({
        outreachStatus: 'bounced',
        nextTouchAt: null,
        updatedAt: stamp,
      }).where(eq(salesProspects.id, match.prospectId)),
    ])
  } else if (kind === 'unsubscribe') {
    await db.update(salesProspectMessages).set({
      replyExcerpt: excerpt(item.text),
      replyAt: stamp,
    }).where(eq(salesProspectMessages.id, match.id))
    await markProspectDoNotContact(db, match.prospectId)
    // Last: stopping before this only repeats the same opt-out.
    await record
  } else if (kind === 'out_of_office') {
    const [prospect] = await db.select().from(salesProspects).where(eq(salesProspects.id, match.prospectId)).limit(1)
    const base = prospect?.nextTouchAt?.getTime() ?? nowMs
    await db.batch([
      record,
      db.update(salesProspects).set({
        nextTouchAt: new Date(base + 7 * 86_400_000),
        updatedAt: stamp,
      }).where(eq(salesProspects.id, match.prospectId)),
    ])
  } else {
    const alert = await alerts.reply({
      prospectId: match.prospectId,
      inboundKey,
      excerpt: excerpt(item.text),
    })
    // One transaction: a reply is never stored without its alert.
    await db.batch([
      record,
      db.update(salesProspectMessages).set({
        replyExcerpt: excerpt(item.text),
        replyAt: stamp,
      }).where(eq(salesProspectMessages.id, match.id)),
      db.update(salesProspects).set({
        outreachStatus: 'needs_you',
        nextTouchAt: null,
        updatedAt: stamp,
      }).where(eq(salesProspects.id, match.prospectId)),
      ...alert,
    ])
  }
  return true
}

export async function prospectDeskSummary(db: Database, nowMs = utcNowMs(), timeZone = process.env.NUXT_PUBLIC_TIMEZONE || BUSINESS_TIMEZONE) {
  const config = await readProspectDeskConfig(db)
  const prospects = await db.select().from(salesProspects)
  const messages = await db.select().from(salesProspectMessages)
  const today = denverYmd(nowMs)
  const sentToday = messages.filter(row => row.sentAt && denverYmd(row.sentAt.getTime()) === today).length
  const needsYouRows = prospects.filter(row => row.outreachStatus === 'needs_you' || row.outreachStatus === 'bounced')
  const sending = sendingHoldFor(config, prospects, messages)
  const block = senderBlock(config, nowMs, sentToday, null)
  const capReached = sentToday >= config.dailyCap
  // The restart line is only for a desk that is sending, with approved mail waiting,
  // and with the weekday window as the only hold. Cap, pause, setup, and hold still win.
  const notice = block?.code === 'outside_window' && config.sendingStarted && !capReached
    ? sendWindowNotice(config, nowMs, sending.approved, timeZone)
    : null
  return {
    config: publicProspectDeskConfig(config),
    stored: prospects.length,
    rejected: prospects.filter(row => row.outreachStatus === 'rejected').length,
    rejectedByReason: Object.fromEntries(REJECTION_REASONS.map(reason => [
      reason,
      prospects.filter(row => row.outreachStatus === 'rejected' && row.rejectionReason === reason).length,
    ])),
    states: [...new Set(prospects.map(row => row.outreachStatus))].sort(),
    awaitingApproval: prospects.filter(row => row.outreachStatus === 'awaiting_approval' && row.status !== 'do_not_contact' && row.status !== 'promoted').length,
    ready: prospects.filter(row => row.outreachStatus === 'ready' && row.status !== 'do_not_contact' && row.status !== 'promoted').length,
    sendingToday: sentToday,
    sendingCap: config.dailyCap,
    needsYou: needsYouRows.length + (config.senderPaused ? 1 : 0),
    senderPaused: config.senderPaused,
    senderPausedReason: config.senderPausedReason,
    mailboxReady: mailboxReady(config),
    sending,
    mailboxMissing: mailboxMissing(config),
    capReached,
    blockReason: block?.reason ?? null,
    blockCode: block?.code ?? null,
    sendWindowNotice: notice,
  }
}

export function firstEmailPreview(config: ProspectDeskConfig, row: { name: string, city: string | null }) {
  const touch = renderProspectTouch(config, row, 1)!
  return { subject: touch.subject, body: touch.text }
}

export async function listDeskProspects(db: Database, view: DeskView, filters: { state?: string, reason?: string } = {}) {
  const config = await readProspectDeskConfig(db)
  const prospects = await db.select().from(salesProspects).orderBy(asc(salesProspects.updatedAt))
  const messages = await db.select().from(salesProspectMessages).orderBy(asc(salesProspectMessages.step))
  return prospects.filter((row) => {
    if (view === 'all') {
      return (!filters.state || row.outreachStatus === filters.state)
        && (!filters.reason || row.rejectionReason === filters.reason)
    }
    if (view === 'awaiting_approval') {
      return row.outreachStatus === 'awaiting_approval' && row.status !== 'do_not_contact' && row.status !== 'promoted'
    }
    if (view === 'ready') {
      return row.outreachStatus === 'ready' && row.status !== 'do_not_contact' && row.status !== 'promoted'
    }
    if (view === 'sending') {
      return row.outreachStatus === 'active' || row.outreachStatus === 'queued'
    }
    return row.outreachStatus === 'needs_you' || row.outreachStatus === 'bounced'
  }).map((row) => {
    const own = messages.filter(message => message.prospectId === row.id)
    const latest = own.at(-1)
    const why = row.outreachStatus === 'bounced'
      ? 'Bounced'
      : latest?.delivery === 'uncertain'
        ? 'The mail server never confirmed the last message. Check your Sent folder before contacting them again.'
        : (latest?.replyExcerpt || 'Reply needs a look')
    return {
      id: row.id,
      name: row.name,
      city: row.city,
      state: row.state,
      email: row.email,
      emailSourceUrl: row.emailSourceUrl,
      rejectionReason: row.rejectionReason,
      website: row.website,
      outreachStatus: row.outreachStatus,
      status: row.status,
      why: view === 'needs_you' ? why : null,
      step: latest?.step ?? null,
      subject: latest?.subject ?? null,
      review: view === 'awaiting_approval' ? reviewProspect(config, row) : null,
    }
  })
}
