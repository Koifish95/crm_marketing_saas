import net from 'node:net'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { salesProspectAlerts, salesProspectMessages, salesProspects, users } from '../../server/database/schema'
import { leadNotifyConfigFromEnv, type LeadNotifyConfig } from '../../server/services/lead-notify'
import { ownerAlertsNeedAddress } from '../../server/services/prospect-alerts'
import { readProspectDeskConfig, writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { createFixtureMailbox, imapLoginRefused, MailboxLoginError, readUnseenOutreach, SmtpSendError, type InboundMail, type ProspectMailbox } from '../../server/services/prospect-mailbox'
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
  const answer = (subject: string, text: string, messageId: string | null = '<r1@example>', uid?: string) =>
    mailbox.pushInbound({ uid, messageId, inReplyTo: mailbox.sent[0]!.messageId, subject, text })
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

describe('a restart around a reply', () => {
  const alerts = () => dbHandle.db.select().from(salesProspectAlerts)

  it('stores neither the reply nor the alert when the alert cannot be saved, then both on the next tick', async () => {
    const { id, mailbox, answer } = await emailed()
    answer('Re: hello', 'Call me')
    await dbHandle.client.execute('CREATE TRIGGER stop_alert BEFORE INSERT ON sales_prospect_alerts BEGIN SELECT RAISE(ABORT, \'stopped\'); END')
    await expect(tick(MON_1000 + MINUTE, mailbox)).rejects.toThrow()
    const stored = async () => ({
      message: (await dbHandle.db.select().from(salesProspectMessages).where(eq(salesProspectMessages.prospectId, id)))[0],
      prospect: (await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.id, id)))[0],
    })
    expect(await stored()).toMatchObject({ message: { replyAt: null, replyExcerpt: null }, prospect: { outreachStatus: 'active' } })
    expect(sent).toHaveLength(0)

    await dbHandle.client.execute('DROP TRIGGER stop_alert')
    await tick(MON_1000 + 2 * MINUTE, mailbox)
    await tick(MON_1000 + 20 * MINUTE, mailbox)
    expect(await stored()).toMatchObject({ message: { replyExcerpt: 'Call me' }, prospect: { outreachStatus: 'needs_you' } })
    expect(sent.map(mail => mail.subject)).toEqual(['Reply Plumbing replied'])
  })

  /** Saves each mail, then stops before it is marked read. */
  const stopsBeforeRead = (mailbox: ProspectMailbox): ProspectMailbox => ({
    ...mailbox,
    poll: handle => mailbox.poll(async (message) => {
      await handle(message)
      throw new Error('stopped')
    }),
  })

  it.each([['its own id', '<ooo@example>'], ['no id', null]])('delays the next email by 7 days once when an out-of-office with %s is read again', async (_name, messageId) => {
    const { id, mailbox, answer } = await emailed()
    const nextTouch = async () => (await dbHandle.db.select().from(salesProspects).where(eq(salesProspects.id, id)))[0]!.nextTouchAt!.getTime()
    const before = await nextTouch()
    answer('Automatic reply', 'I am out of office until Monday', messageId)
    for (const minute of [1, 2, 3]) {
      await expect(tick(MON_1000 + minute * MINUTE, stopsBeforeRead(mailbox))).rejects.toThrow('stopped')
    }
    await tick(MON_1000 + 4 * MINUTE, mailbox)
    expect(await nextTouch()).toBe(before + 7 * DAY)
    // A different out-of-office still counts.
    answer('Automatic reply', 'I am out of office until Friday', '<ooo2@example>')
    await tick(MON_1000 + 5 * MINUTE, mailbox)
    expect(await nextTouch()).toBe(before + 14 * DAY)
  })

  it('keeps two mails apart when they say the same and have no id of their own', async () => {
    const { mailbox, answer } = await emailed()
    answer('Re: hello', 'Call me', null, '7')
    await expect(tick(MON_1000 + MINUTE, stopsBeforeRead(mailbox))).rejects.toThrow('stopped')
    // The first one again, then a second mail with the same words.
    await tick(MON_1000 + 2 * MINUTE, mailbox)
    expect(sent).toHaveLength(1)
    answer('Re: hello', 'Call me', null, '8')
    await tick(MON_1000 + 20 * MINUTE, mailbox)
    expect(sent).toHaveLength(2)
  })

  it('does not count a bounce again when it is read again the next day', async () => {
    const { id, mailbox, answer } = await emailed()
    answer('Mail delivery failed', 'Address not found', '<bounce@example>')
    await expect(tick(MON_1000 + MINUTE, stopsBeforeRead(mailbox))).rejects.toThrow('stopped')
    await tick(MON_1000 + DAY, mailbox)
    const [message] = await dbHandle.db.select().from(salesProspectMessages).where(eq(salesProspectMessages.prospectId, id))
    expect(message!.bouncedAt!.getTime()).toBe(MON_1000 + MINUTE)
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(false)
  })

  it('emails once when the app stops after saving the reply but before marking it read', async () => {
    const { mailbox, answer } = await emailed()
    answer('Re: hello', 'Call me')
    await expect(tick(MON_1000 + MINUTE, stopsBeforeRead(mailbox))).rejects.toThrow('stopped')
    expect(await alerts()).toHaveLength(1)
    await tick(MON_1000 + 10 * MINUTE, mailbox)
    expect(await alerts()).toHaveLength(1)
    expect(sent).toHaveLength(1)
  })

  it('marks mail read on the server only after it is saved', async () => {
    const log: string[] = []
    const server = net.createServer((socket) => {
      socket.write('* OK fake IMAP\r\n')
      socket.on('error', () => {})
      socket.on('data', (chunk) => {
        for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
          const tag = line.split(' ')[0]!
          if (tag === 'A3') socket.write('* SEARCH 7\r\n')
          if (tag === 'A4') socket.write('* 1 FETCH (BODY[] {99}\r\nMessage-ID: <r1@example>\r\nIn-Reply-To: <p1.s1.ab@prospects.nuxxion.local>\r\nSubject: Re: hello\r\n\r\nCall me\r\n)\r\n')
          if (tag === 'A5') log.push(line)
          socket.write(`${tag} OK done\r\n`)
        }
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as net.AddressInfo
    const read = async (handle: (message: InboundMail) => Promise<void>) => {
      const socket = net.connect({ host: '127.0.0.1', port })
      await new Promise<void>(resolve => socket.once('connect', () => resolve()))
      await readUnseenOutreach(socket, { mailboxUsername: 'a@b.c', mailboxPassword: 'x' }, handle)
    }
    try {
      await expect(read(() => Promise.reject(new Error('not saved')))).rejects.toThrow('not saved')
      expect(log).toEqual([])
      await read(async (message) => {
        await new Promise(resolve => setTimeout(resolve, 20))
        log.push(`saved ${message.uid} ${message.messageId}`)
      })
      expect(log).toEqual(['saved 7 <r1@example>', 'A5 UID STORE 7 +FLAGS (\\Seen)'])
    } finally {
      server.close()
    }
  })
})

describe('pause email', () => {
  it('emails once when the bounce line is reached, and not as a reply', async () => {
    const { mailbox, answer } = await emailed()
    answer('Mail delivery failed', 'Address not found', '<bounce@example>')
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

  /** Runs `save` while the desk is waiting for the mail server, which then refuses the login. */
  const refusedAfter = (stage: string, save: () => Promise<unknown>): ProspectMailbox => ({
    ...createFixtureMailbox(),
    ...(stage === 'reading'
      ? { poll: async () => {
          await save()
          throw new MailboxLoginError()
        } }
      : { send: async () => {
          await save()
          throw new SmtpSendError('not_sent', 'auth', 'SMTP login failed. 535')
        } }),
  })

  it.each(['reading', 'sending'])('keeps settings saved while a login is being refused, when %s', async (stage) => {
    await add('Waiting Plumbing', true)
    await tick(MON_1000, refusedAfter(stage, () => writeProspectDeskConfig(dbHandle.db, { postalAddress: '2 New St, Ogden, UT 84401' }, null))).catch(() => {})
    expect(await readProspectDeskConfig(dbHandle.db)).toMatchObject({ senderPaused: true, postalAddress: '2 New St, Ogden, UT 84401' })
    expect(sent.map(mail => mail.subject)).toEqual(['Prospect sending is paused'])
  })

  it.each(['reading', 'sending'])('does not pause for an old password when a new one was just saved, when %s', async (stage) => {
    await add('Waiting Plumbing', true)
    await tick(MON_1000, refusedAfter(stage, () => writeProspectDeskConfig(dbHandle.db, { mailboxPassword: 'the-new-one' }, null))).catch(() => {})
    expect(await readProspectDeskConfig(dbHandle.db)).toMatchObject({ senderPaused: false, mailboxPassword: 'the-new-one' })
    expect(sent).toHaveLength(0)
  })

  it.each(['the bounce line', 'a login refused while reading', 'a login refused while sending'])('saves neither the pause nor its email when the alert cannot be saved, then both on the next tick: %s', async (cause) => {
    const { mailbox: working, answer } = await emailed()
    await add('Waiting Plumbing', true)
    let mailbox: ProspectMailbox = working
    if (cause === 'the bounce line') {
      answer('Mail delivery failed', 'Address not found', '<bounce@example>')
    } else if (cause === 'a login refused while reading') {
      mailbox = { ...working, poll: () => Promise.reject(new MailboxLoginError()) }
    } else {
      mailbox = { ...working, send: () => Promise.reject(new SmtpSendError('not_sent', 'auth', 'SMTP login failed. 535')) }
    }
    // Past the gap between two sends, so only the pause can stop one.
    const later = MON_1000 + 60 * MINUTE
    await dbHandle.client.execute('CREATE TRIGGER stop_alert BEFORE INSERT ON sales_prospect_alerts BEGIN SELECT RAISE(ABORT, \'stopped\'); END')
    await tick(later, mailbox).catch(() => {})
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(false)
    expect(working.sent).toHaveLength(1)
    expect(sent).toHaveLength(0)

    await dbHandle.client.execute('DROP TRIGGER stop_alert')
    await tick(later + MINUTE, mailbox).catch(() => {})
    await tick(later + 20 * MINUTE, mailbox).catch(() => {})
    expect((await readProspectDeskConfig(dbHandle.db)).senderPaused).toBe(true)
    expect(working.sent).toHaveLength(1)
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
    answer('Mail delivery failed', 'Address not found', '<bounce@example>')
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
    answer('Mail delivery failed', 'Address not found', '<bounce@example>')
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
