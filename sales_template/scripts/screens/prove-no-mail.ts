/**
 * Runs under block-outbound.mjs and tries to send with the app's own senders: the lead email,
 * the prospect mailbox (SMTP) and the reply check (IMAP). Exit code 0 only when none got out.
 * The addresses are reserved test names and the key is not a real one.
 */
import process from 'node:process'
import { sendNotifyEmail } from '../../server/services/lead-notify'
import { createSmtpImapMailbox } from '../../server/services/prospect-mailbox'

const mailbox = createSmtpImapMailbox({
  smtpHost: 'smtp.example.test',
  smtpPort: 587,
  smtpSecure: false,
  imapHost: 'imap.example.test',
  imapPort: 993,
  mailboxUsername: 'sender@example.test',
  mailboxPassword: 'not-a-password',
})
const message = { to: 'nobody@example.test', subject: 'Must not leave', text: 'Must not leave', html: null }

const lead = await sendNotifyEmail(
  { from: 'sender@example.test', to: [message.to], subject: message.subject, text: message.text },
  'screens proof',
  { apiKey: 'not-a-key', from: 'sender@example.test', to: [message.to], origin: null, appName: 'Screens' },
)
const refused = (work: Promise<unknown>) => work.then(() => false, (error: Error) => /Blocked: a screens run/.test(error.message))
const smtp = await refused(mailbox.send({ ...message, messageId: '<screens@example.test>', fromName: 'Screens', fromAddress: 'sender@example.test' }))
const imap = await refused(mailbox.poll())

process.exit(!lead.sent && smtp && imap ? 0 : 1)
