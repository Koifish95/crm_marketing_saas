import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { salesProspectAlerts, salesProspects, users } from '../../server/database/schema'
import { leadNotifyConfigFromEnv, type LeadNotifyConfig } from '../../server/services/lead-notify'
import { ownerAlertsNeedAddress } from '../../server/services/prospect-alerts'
import { readProspectDeskConfig, writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { createFixtureMailbox, imapLoginRefused, MailboxLoginError, SmtpSendError, type ProspectMailbox } from '../../server/services/prospect-mailbox'
import { resumeProspectSending, runProspectTick, startProspectSending } from '../../server/services/prospect-outreach'
import { approveProspect, createManualProspect, skipProspect } from '../../server/services/prospects'
import { openTestDatabase } from '../helpers/db'

type Sent = { to: string[], subject: string, text: string, key: string | null }

const MINUTE = 60_000
const DAY = 86_400_000
// Monday 2026-10-05, Denver is UTC-6.
const MON_0759 = Date.parse('2026-10-05T13:59:00.000Z')
const MON_0800 = Date.parse('2026-10-05T14:00:00.000Z')
const MON_1000 = Date.parse('2026-10-05T16:00:00.000Z')
const SAT_1000 = Date.parse('2026-10-10T16:00:00.000Z')

const notifyConfig: LeadNotifyConfig = { apiKey: 'test-key', from: 'Nuxxion <n@example.com>', to: ['owner@example.com'], origin: 'https://crm.example.com', appName: 'Test Sales' }

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>>
let sent: Sent[]
let respond: () => Response

const fetchImpl = (async (_url: string, init: { body: string, headers: Record<string, string> }) => {
  const response = respond()
  sent.push({ ...JSON.parse(init.body) as Sent, key: init.headers['idempotency-key'] ?? null })
  return response
}) as unknown as typeof fetch

beforeEach(async () => {
  dbHandle = await openTestDatabase()
  sent = []
  respond = () => new Response('{}', { status: 200 })
  await saveDesk({})
  await startProspectSending(dbHandle.db, null)
})

afterEach(async () => {
  await dbHandle.close()
})

function saveDesk(overrides: Record<string, unknown>) {
  return writeProspectDeskConfig(dbHandle.db, {
    enabled: true,
    postalAddress: '1 Main St, Columbus, OH 43085',
    smtpHost: 'smtp.example.com',
    imapHost: 'imap.example.com',
    mailboxUsername: 'scott@example.com',
    mailboxPassword: 'secret-value',
    bouncePauseLine: 1,
    ...overrides,
  }, null)
}

function tick(nowMs: number, mailbox: ProspectMailbox = createFixtureMailbox(), config: LeadNotifyConfig | null = notifyConfig) {
  return runProspectTick(dbHandle.db, { nowMs, mailbox, notifyConfig: config, fetchImpl })
}

async function add(name: string, approve = false) {
  const host = `${name.toLowerCase().replaceAll(' ', '-')}.example`
  const { prospect } = await createManualProspect(dbHandle.db, {
    name, website: `https://${host}`, city: 'Columbus', state: 'OH', email: `info@${host}`, source: 'openstreetmap', externalId: `node/${name}`,
  })
  if (approve) {
    const [admin] = await dbHandle.db.select().from(users).limit(1)
    await approveProspect(dbHandle.db, prospect.id, admin!.id)
  }
  return prospect.id
}

/** One approved business that has received touch 1. */
async function emailed(name = 'Reply Plumbing') {
  const id = await add(name, true)
  const mailbox = createFixtureMailbox()
  expect((await tick(MON_1000, mailbox)).sent).toBe(1)
  const answer = (subject: string, text: string, messageId: string | null = '<r1@example>') =>
    mailbox.pushInbound({ messageId, inReplyTo: mailbox.sent[0]!.messageId, subject, text })
  return { id, mailbox, answer }
}

describe('daily batch email', () => {
  it('sends one email at 8:00 Denver with the count, first names and the review link', async () => {
    for (let i = 1; i <= 7; i += 1) {
      await add(`Business ${i}`)
    }
    await tick(MON_0759)
    expect(sent).toHaveLength(0)
    await tick(MON_0800)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: ['owner@example.com'], subject: '7 businesses are awaiting your OK' })
    expect(sent[0]!.text).toContain('- Business 1\n')
    expect(sent[0]!.text).toContain('- Business 5\n- and 2 more')
    expect(sent[0]!.text).not.toContain('Business 6')
    expect(sent[0]!.text).toContain('https://crm.example.com/prospects?view=awaiting_approval')
    // Everything that matters is in the database, so later ticks and restarts stay quiet.
    await tick(MON_0800 + MINUTE)
    await tick(MON_1000)
    expect(sent).toHaveLength(1)
    await tick(MON_0800 + DAY)
    expect(sent).toHaveLength(2)
  })

  it('does not repeat when the tick is stopped before the day is recorded, or when two overlap', async () => {
    await add('Only Roofing')
    await Promise.all([tick(MON_0800), tick(MON_0800)])
    await dbHandle.client.execute('DELETE FROM app_settings WHERE key = \'sales.prospect_batch_alert_last_date\'')
    await tick(MON_0800 + 10 * MINUTE)
    expect(sent.map(mail => mail.subject)).toEqual(['1 business is awaiting your OK'])
  })

  it('sends nothing when none are waiting, not even for one added later that day', async () => {
    await skipProspect(dbHandle.db, await add('Skipped Roofing'))
    await tick(MON_0800)
    await add('Late Roofing')
    await tick(MON_1000)
    expect(sent).toHaveLength(0)
  })

  it('sends nothing at the weekend or while the desk is off', async () => {
    await add('Weekend Roofing')
    await tick(SAT_1000)
    await saveDesk({ enabled: false })
    await tick(MON_0800)
    expect(sent).toHaveLength(0)
  })

  it('tries a failed send again with the same key, and never the next day', async () => {
    await add('Retry Roofing')
    respond = () => new Response('down', { status: 500 })
    await tick(MON_0800)
    await tick(MON_0800 + MINUTE)
    expect(sent).toHaveLength(1)
    respond = () => new Response('{}', { status: 200 })
    await tick(MON_0800 + 5 * MINUTE)
    expect(sent).toHaveLength(2)
    expect(sent[0]!.key).toBeTruthy()
    expect(sent[1]!.key).toBe(sent[0]!.key)
    await tick(MON_0800 + 20 * MINUTE)
    expect(sent).toHaveLength(2)

    respond = () => new Response('down', { status: 500 })
    await tick(MON_0800 + DAY)
    respond = () => new Response('{}', { status: 200 })
    await tick(MON_0800 + 2 * DAY)
    expect(sent).toHaveLength(4)
    expect(new Set(sent.map(mail => mail.key)).size).toBe(3)
  })

  it('still goes out when the mailbox cannot be read', async () => {
    await add('Offline Roofing')
    const mailbox = { ...createFixtureMailbox(), poll: () => Promise.reject(new Error('Mail server timed out.')) }
    await expect(tick(MON_0800, mailbox)).rejects.toThrow('timed out')
    expect(sent).toHaveLength(1)
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(false)
  })
})

describe('reply email', () => {
  it('emails the admin right away with the name, excerpt and link, once per reply', async () => {
    const { id, mailbox, answer } = await emailed()
    answer('Re: Quote requests', 'Can you   show me how it works?')
    await tick(MON_1000 + MINUTE, mailbox)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: ['owner@example.com'], subject: 'Reply Plumbing replied' })
    expect(sent[0]!.text).toContain('Can you show me how it works?')
    expect(sent[0]!.text).toContain(`https://crm.example.com/prospects/${id}\n`)
    // The same mail read twice (it could not be marked read) is still one reply.
    answer('Re: Quote requests', 'Can you   show me how it works?')
    await tick(MON_1000 + 10 * MINUTE, mailbox)
    expect(sent).toHaveLength(1)
    answer('Re: Quote requests', 'Any news?', '<r2@example>')
    await tick(MON_1000 + 20 * MINUTE, mailbox)
    expect(sent).toHaveLength(2)
    expect(sent[1]!.text).toContain('Any news?')
  })

  it.each([
    ['an unsubscribe', 'Re: hello', 'stop'],
    ['an out-of-office', 'Automatic reply', 'I am out of office until Monday'],
  ])('does not email for %s', async (_name, subject, text) => {
    const { mailbox, answer } = await emailed()
    answer(subject, text)
    await tick(MON_1000 + MINUTE, mailbox)
    expect(sent).toHaveLength(0)
  })
})

describe('pause email', () => {
  it('emails once when the bounce line is reached, and not as a reply', async () => {
    const { mailbox, answer } = await emailed()
    answer('Mail delivery failed', 'Address not found')
    await tick(MON_1000 + MINUTE, mailbox)
    await tick(MON_1000 + 10 * MINUTE, mailbox)
    expect(sent.map(mail => mail.subject)).toEqual(['Prospect sending is paused'])
    expect(sent[0]!.text).toContain('Reason: 1 bounce today reached the pause line.')
    expect(sent[0]!.text).toContain('Resume sending: https://crm.example.com/prospects\n')
  })

  it('emails once per pause when the login fails while sending', async () => {
    await add('Login Plumbing', true)
    const mailbox = { ...createFixtureMailbox(), send: () => Promise.reject(new SmtpSendError('not_sent', 'auth', 'SMTP login failed. 535')) }
    await tick(MON_1000, mailbox)
    await tick(MON_1000 + 10 * MINUTE, mailbox)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.text).toContain('Reason: The mailbox login failed')
    await resumeProspectSending(dbHandle.db, null)
    await startProspectSending(dbHandle.db, null)
    await tick(MON_1000 + 20 * MINUTE, mailbox)
    expect(sent).toHaveLength(2)
  })

  it('pauses and emails once when the login fails while reading replies', async () => {
    const mailbox = { ...createFixtureMailbox(), poll: () => Promise.reject(new MailboxLoginError()) }
    await expect(tick(MON_1000, mailbox)).rejects.toThrow('IMAP login failed')
    await expect(tick(MON_1000 + 10 * MINUTE, mailbox)).rejects.toThrow('IMAP login failed')
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(true)
    expect(sent.map(mail => mail.subject)).toEqual(['Prospect sending is paused'])
  })

  it('tells a refused login from a busy server', () => {
    expect(imapLoginRefused('A1 NO [AUTHENTICATIONFAILED] Invalid credentials')).toBe(true)
    expect(imapLoginRefused('A1 NO LOGIN failed')).toBe(true)
    expect(imapLoginRefused('A1 NO [UNAVAILABLE] Temporary problem')).toBe(false)
    expect(imapLoginRefused('A1 BAD syntax')).toBe(false)
  })
})

describe('links', () => {
  const noAddress = { ...notifyConfig, origin: null }

  it('holds all three alerts without a web address, then sends each once with its link', async () => {
    const { id, mailbox, answer } = await emailed()
    await add('Held Roofing')
    const tuesday = MON_0800 + DAY
    answer('Re: hello', 'Call me')
    await tick(tuesday, mailbox, noAddress)
    answer('Mail delivery failed', 'Address not found')
    await tick(tuesday + MINUTE, mailbox, noAddress)
    expect(sent).toHaveLength(0)
    expect((await dbHandle.db.select().from(salesProspectAlerts)).map(row => row.sentAt)).toEqual([null, null, null])

    await tick(tuesday + 2 * MINUTE, mailbox)
    await tick(tuesday + 20 * MINUTE, mailbox)
    expect(sent).toHaveLength(3)
    const text = (subject: string) => sent.find(mail => mail.subject === subject)?.text
    expect(text('1 business is awaiting your OK')).toContain('Review the batch: https://crm.example.com/prospects?view=awaiting_approval\n')
    expect(text('Reply Plumbing replied')).toContain(`Open the prospect: https://crm.example.com/prospects/${id}\n`)
    expect(text('Prospect sending is paused')).toContain('Resume sending: https://crm.example.com/prospects\n')
  })

  it('does not send a held batch email the next day', async () => {
    await add('Stale Roofing')
    await tick(MON_0800, createFixtureMailbox(), noAddress)
    await tick(MON_0759 + DAY)
    expect(sent).toHaveLength(0)
  })

  it('keeps the same text and key when a retry follows a change of address', async () => {
    await add('Moved Roofing')
    respond = () => new Response('down', { status: 500 })
    await tick(MON_0800)
    await tick(MON_0800 + 5 * MINUTE, createFixtureMailbox(), { ...notifyConfig, origin: 'https://new.example.com' })
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0])
  })

  it('reports a missing or invalid address only when email is otherwise set up', () => {
    const env = { APP_ENV: 'production', RESEND_API_KEY: 'k', NUXT_AUTH_EMAIL: 'admin@example.com' }
    for (const NUXT_PUBLIC_ORIGIN of [undefined, '', 'crm.example.com', 'https://', 'https://bad host']) {
      expect(ownerAlertsNeedAddress({ ...env, NUXT_PUBLIC_ORIGIN })).toBe(true)
    }
    expect(ownerAlertsNeedAddress({ ...env, NUXT_PUBLIC_ORIGIN: 'https://crm.example.com/' })).toBe(false)
    expect(ownerAlertsNeedAddress({ APP_ENV: 'production' })).toBe(false)
  })
})

describe('the off switch and recipients', () => {
  it('is on by default, and off sends none of the three', async () => {
    expect((await readProspectDeskConfig(dbHandle.db)).ownerAlerts).toBe(true)
    expect((await saveDesk({ ownerAlerts: false })).ownerAlerts).toBe(false)
    await add('Waiting Plumbing')
    const { id, mailbox, answer } = await emailed()
    answer('Re: hello', 'Call me')
    await tick(MON_1000 + MINUTE, mailbox)
    const [row] = await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.id, id))
    expect(row?.outreachStatus).toBe('needs_you')
    answer('Mail delivery failed', 'Address not found')
    await tick(MON_1000 + 2 * MINUTE, mailbox)
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(true)
    // Turning it back on does not send what was missed.
    await saveDesk({ ownerAlerts: true })
    await tick(MON_1000 + 10 * MINUTE, mailbox)
    expect(sent).toHaveLength(0)
    expect(await dbHandle.db.select().from(salesProspectAlerts)).toHaveLength(0)
  })

  it('uses the admin only in production; elsewhere only LEAD_NOTIFY_TO', async () => {
    const env = { RESEND_API_KEY: 'k', NUXT_AUTH_EMAIL: 'admin@example.com' }
    expect(leadNotifyConfigFromEnv({ ...env, APP_ENV: 'production' })?.to).toEqual(['admin@example.com'])
    expect(leadNotifyConfigFromEnv({ ...env, APP_ENV: 'dev' })).toBeNull()
    expect(leadNotifyConfigFromEnv({ ...env, APP_ENV: 'dev', LEAD_NOTIFY_TO: 'me@example.com' })?.to).toEqual(['me@example.com'])
    await add('Unsent Plumbing')
    await tick(MON_0800, createFixtureMailbox(), null)
    expect(sent).toHaveLength(0)
  })
})
