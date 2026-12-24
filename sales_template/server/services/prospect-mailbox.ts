import net from 'node:net'
import tls from 'node:tls'

export type OutboundMail = {
  messageId: string
  fromName: string
  fromAddress: string
  to: string
  subject: string
  text: string
  html: string | null
}

export type InboundMail = {
  /** The mailbox's own number for this mail: the same each time it is read, different for every mail. */
  uid?: string
  messageId: string | null
  inReplyTo: string | null
  subject: string
  text: string
  /** Every outreach Message-ID named anywhere in the raw mail, so a bounce that quotes ours only in its body still matches. */
  outreachIds?: string[]
}

/**
 * Why a send failed, so the desk never calls a network blip a bounce:
 * - rejected: the server refused this recipient or message for good (5xx). Treat as a bounce.
 * - not_sent: nothing was handed over (connection, login, a temporary 4xx). Safe to try again.
 * - uncertain: the message went out but no answer came back. It may have arrived; never resend blindly.
 */
export type SendOutcome = 'rejected' | 'not_sent' | 'uncertain'

export class SmtpSendError extends Error {
  constructor(readonly outcome: SendOutcome, readonly stage: 'connect' | 'auth' | 'sender' | 'recipient' | 'data' | 'accept', message: string) {
    super(message)
    this.name = 'SmtpSendError'
  }
}

/** The mailbox refused the username or password while reading replies. A temporary server problem is not this. */
export class MailboxLoginError extends Error {
  constructor() {
    super('IMAP login failed.')
    this.name = 'MailboxLoginError'
  }
}

/** True for a real refusal ("A1 NO ..."), not for a server that says it is busy or down. */
export function imapLoginRefused(line: string) {
  return /^A1 NO(\s|$)/i.test(line) && !/\[(UNAVAILABLE|INUSE|LIMIT|SERVERBUG)\]/i.test(line)
}

export type ProspectMailbox = {
  send: (message: OutboundMail) => Promise<{ providerMessageId: string }>
  /**
   * Hands over each unread outreach mail in turn. A mail is marked read only after `handle` has saved it:
   * if `handle` fails or the app stops first, the mail stays unread and the next poll brings it again.
   */
  poll: (handle: InboundHandler) => Promise<void>
}

export type InboundHandler = (message: InboundMail) => Promise<void>

export function createFixtureMailbox() {
  const sent: OutboundMail[] = []
  const inbound: InboundMail[] = []
  const mailbox: ProspectMailbox & {
    sent: OutboundMail[]
    pushInbound: (message: InboundMail) => void
  } = {
    sent,
    pushInbound(message) {
      inbound.push(message)
    },
    async send(message) {
      sent.push(message)
      return { providerMessageId: message.messageId }
    },
    async poll(handle) {
      while (inbound[0]) {
        await handle(inbound[0])
        inbound.shift()
      }
    },
  }
  return mailbox
}

type MailboxConfig = {
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  imapHost: string
  imapPort: number
  mailboxUsername: string
  mailboxPassword: string
}

/** The domain of every outreach Message-ID (prospect-outreach.ts messageIdFor). Replies and bounces quote it. */
const OUTREACH_ID_DOMAIN = 'prospects.nuxxion.local'

/**
 * Only unread mail that answers or bounces our outreach: a reply names our Message-ID in In-Reply-To or
 * References, and a bounce quotes it in its body. The owner's other mail in the same inbox is never read or touched.
 */
export function outreachSearchCommand(tag: string) {
  const id = `"${OUTREACH_ID_DOMAIN}"`
  return `${tag} UID SEARCH UNSEEN OR OR HEADER IN-REPLY-TO ${id} HEADER REFERENCES ${id} BODY ${id}`
}

/** A second check on what the server returned, before the message is used or marked read. */
export function isOutreachMail(raw: string) {
  return raw.includes(`@${OUTREACH_ID_DOMAIN}`)
}

export function outreachIdsIn(raw: string) {
  return [...new Set(raw.match(/<[^<>\s]+@prospects\.nuxxion\.local>/gi) ?? [])]
}

/** A tagged IMAP status line is OK when its status word is OK, whatever text follows ("A1 OK LOGIN completed"). */
export function imapTaggedOk(line: string, tag: string) {
  return new RegExp(`^${tag} OK(\\s|$)`, 'i').test(line)
}

export function createSmtpImapMailbox(config: MailboxConfig): ProspectMailbox {
  return {
    async send(message) {
      await smtpSend(config, message)
      return { providerMessageId: message.messageId }
    },
    async poll(handle) {
      await readUnseenOutreach(await connectSocket(config.imapHost, config.imapPort, true), config, handle)
    },
  }
}

function buildRaw(message: OutboundMail) {
  const from = `${message.fromName} <${message.fromAddress}>`
  const headers = [
    `From: ${from}`,
    `To: ${message.to}`,
    `Subject: ${message.subject}`,
    `Message-ID: ${message.messageId}`,
    'MIME-Version: 1.0',
  ]
  if (!message.html) {
    return `${headers.join('\r\n')}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${message.text}\r\n`
  }
  const boundary = `nuxxion-${Math.random().toString(16).slice(2)}`
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    message.text,
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    '',
    message.html,
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

function dotStuff(raw: string) {
  return raw.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')
}

class LineProtocol {
  private buffer = ''
  private lines: string[] = []
  private waiters: Array<(line: string) => void> = []
  private onData: (chunk: string) => void

  constructor(private socket: net.Socket | tls.TLSSocket) {
    socket.setEncoding('utf8')
    this.onData = (chunk: string) => {
      this.buffer += chunk
      let split = this.buffer.indexOf('\n')
      while (split >= 0) {
        const line = this.buffer.slice(0, split).replace(/\r$/, '')
        this.buffer = this.buffer.slice(split + 1)
        const waiter = this.waiters.shift()
        if (waiter) {
          waiter(line)
        } else {
          this.lines.push(line)
        }
        split = this.buffer.indexOf('\n')
      }
    }
    socket.on('data', this.onData)
  }

  stop() {
    this.socket.off('data', this.onData)
  }

  readLine() {
    const queued = this.lines.shift()
    if (queued !== undefined) {
      return Promise.resolve(queued)
    }
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Mail server timed out.')), 20_000)
      this.waiters.push((line) => {
        clearTimeout(timer)
        resolve(line)
      })
    })
  }

  async readReply() {
    const lines: string[] = []
    let line = await this.readLine()
    const code = line.slice(0, 3)
    lines.push(line)
    while (line[3] === '-') {
      line = await this.readLine()
      lines.push(line)
    }
    return { code, line, text: lines.join('\n') }
  }

  write(command: string) {
    this.socket.write(`${command}\r\n`)
  }
}

function connectSocket(host: string, port: number, secure: boolean) {
  return new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port })
    socket.once('error', reject)
    socket.once(secure ? 'secureConnect' : 'connect', () => resolve(socket))
  })
}

async function smtpSend(config: MailboxConfig, message: OutboundMail) {
  const progress = { dataSent: false }
  try {
    await smtpSession(config, message, progress)
  } catch (error) {
    if (error instanceof SmtpSendError) {
      throw error
    }
    // A dropped connection or a timeout: before the message went out nothing was delivered; after, it may have been.
    const reason = error instanceof Error ? error.message : 'The mail server connection failed.'
    throw progress.dataSent
      ? new SmtpSendError('uncertain', 'accept', `The mail server did not confirm the message: ${reason}`)
      : new SmtpSendError('not_sent', 'connect', `The message was not sent: ${reason}`)
  }
}

async function smtpSession(config: MailboxConfig, message: OutboundMail, progress: { dataSent: boolean }) {
  let socket = await connectSocket(config.smtpHost, config.smtpPort, config.smtpSecure)
  const proto = new LineProtocol(socket)
  try {
    const greeting = await proto.readReply()
    if (!greeting.code.startsWith('2')) {
      throw new Error('SMTP server rejected the connection.')
    }
    proto.write('EHLO nuxxion')
    const ehlo = await proto.readReply()
    if (!config.smtpSecure && ehlo.text.toUpperCase().includes('STARTTLS')) {
      proto.write('STARTTLS')
      const start = await proto.readReply()
      if (!start.code.startsWith('2')) {
        throw new Error('SMTP server refused STARTTLS.')
      }
      proto.stop()
      socket = await new Promise((resolve, reject) => {
        const upgraded = tls.connect({ socket, servername: config.smtpHost })
        upgraded.once('error', reject)
        upgraded.once('secureConnect', () => resolve(upgraded))
      })
      const secureProto = new LineProtocol(socket)
      secureProto.write('EHLO nuxxion')
      await secureProto.readReply()
      await smtpAuthAndSend(secureProto, config, message, progress)
      return
    }
    await smtpAuthAndSend(proto, config, message, progress)
  } finally {
    socket.end()
  }
}

async function smtpAuthAndSend(proto: LineProtocol, config: MailboxConfig, message: OutboundMail, progress: { dataSent: boolean }) {
  proto.write('AUTH LOGIN')
  await proto.readReply()
  proto.write(Buffer.from(config.mailboxUsername).toString('base64'))
  await proto.readReply()
  proto.write(Buffer.from(config.mailboxPassword).toString('base64'))
  const auth = await proto.readReply()
  if (!auth.code.startsWith('2')) {
    throw new SmtpSendError('not_sent', 'auth', `SMTP login failed. ${auth.line}`)
  }
  proto.write(`MAIL FROM:<${config.mailboxUsername}>`)
  const from = await proto.readReply()
  if (!from.code.startsWith('2')) {
    throw new SmtpSendError('not_sent', 'sender', `SMTP rejected the sender. ${from.line}`)
  }
  proto.write(`RCPT TO:<${message.to}>`)
  const to = await proto.readReply()
  if (!to.code.startsWith('2')) {
    // 5xx: this address will never take mail. 4xx: try later (greylisting, a full mailbox).
    throw to.code.startsWith('5')
      ? new SmtpSendError('rejected', 'recipient', `SMTP rejected the recipient. ${to.line}`)
      : new SmtpSendError('not_sent', 'recipient', `SMTP deferred the recipient. ${to.line}`)
  }
  proto.write('DATA')
  const data = await proto.readReply()
  if (!data.code.startsWith('3')) {
    throw new SmtpSendError('not_sent', 'data', `SMTP refused the message. ${data.line}`)
  }
  progress.dataSent = true
  proto.write(`${dotStuff(buildRaw(message))}\r\n.`)
  const sent = await proto.readReply()
  if (!sent.code.startsWith('2')) {
    throw sent.code.startsWith('5')
      ? new SmtpSendError('rejected', 'accept', `SMTP did not accept the message. ${sent.line}`)
      : new SmtpSendError('not_sent', 'accept', `SMTP deferred the message. ${sent.line}`)
  }
  proto.write('QUIT')
}

function imapQuote(value: string) {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function headerValue(headers: string, name: string) {
  const pattern = new RegExp(`^${name}:\\s*(.+)$`, 'im')
  return headers.match(pattern)?.[1]?.trim() ?? null
}

/** One IMAP session on a connected socket. Exported so a test can run it against a local server without TLS. */
export async function readUnseenOutreach(
  socket: net.Socket | tls.TLSSocket,
  config: Pick<MailboxConfig, 'mailboxUsername' | 'mailboxPassword'>,
  handle: InboundHandler,
) {
  const proto = new LineProtocol(socket)
  try {
    await proto.readLine()
    proto.write(`A1 LOGIN ${imapQuote(config.mailboxUsername)} ${imapQuote(config.mailboxPassword)}`)
    const login = await readImapTag(proto, 'A1')
    if (!imapTaggedOk(login, 'A1')) {
      throw imapLoginRefused(login) ? new MailboxLoginError() : new Error('IMAP login failed.')
    }
    proto.write('A2 SELECT INBOX')
    await readImapTag(proto, 'A2')
    proto.write(outreachSearchCommand('A3'))
    const searchLines: string[] = []
    let searchDone = ''
    while (!searchDone) {
      const line = await proto.readLine()
      if (line.startsWith('A3 ')) {
        searchDone = line
      } else {
        searchLines.push(line)
      }
    }
    const uids = searchLines.join(' ').replace('* SEARCH', '').trim().split(/\s+/).filter(Boolean)
    for (const uid of uids.slice(0, 20)) {
      proto.write(`A4 UID FETCH ${uid} (BODY.PEEK[])`)
      const fetched: string[] = []
      let done = ''
      while (!done) {
        const line = await proto.readLine()
        if (line.startsWith('A4 ')) {
          done = line
        } else {
          fetched.push(line)
        }
      }
      const raw = fetched.join('\n')
      if (!isOutreachMail(raw)) {
        // Not ours: leave it unread, exactly as the owner left it.
        continue
      }
      const splitAt = raw.search(/\r?\n\r?\n/)
      const headers = splitAt >= 0 ? raw.slice(0, splitAt) : raw
      const text = splitAt >= 0 ? raw.slice(splitAt).trim() : ''
      await handle({
        uid,
        messageId: headerValue(headers, 'message-id'),
        inReplyTo: headerValue(headers, 'in-reply-to') ?? headerValue(headers, 'references'),
        subject: headerValue(headers, 'subject') ?? '',
        text: text.slice(0, 4000),
        // From the whole mail: a bounce often quotes our Message-ID past the part kept as text.
        outreachIds: outreachIdsIn(raw),
      })
      // Only now: marking it read first would lose the reply if the app stopped before it was saved.
      proto.write(`A5 UID STORE ${uid} +FLAGS (\\Seen)`)
      await readImapTag(proto, 'A5')
    }
    proto.write('A6 LOGOUT')
  } finally {
    socket.end()
  }
}

async function readImapTag(proto: LineProtocol, tag: string) {
  while (true) {
    const line = await proto.readLine()
    if (line.startsWith(`${tag} `)) {
      return line
    }
  }
}
