import { registrableDomain, normalizeEmailAddress, normalizeState } from './prospect'
import { addCalendarDays, BUSINESS_TIMEZONE, denverDayStartUtc, denverYmd } from './time'
import { DEFAULT_PROSPECT_CATEGORIES, normalizeProspectCategories } from './prospect-categories'

export const PROSPECT_DESK_SETTING_KEY = 'sales.prospect_desk'

// Until 2026-12 the desk sold the martial arts CRM remotely and kept Utah and its
// neighbours out. A saved practice list equal to that old default means "every state".
const LEGACY_EXCLUDED_STATES = ['UT', 'ID', 'WY', 'CO', 'NM', 'AZ', 'NV']

export const US_STATE_CODES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
  'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const

export const OUTREACH_STATUSES = ['none', 'awaiting_approval', 'ready', 'queued', 'active', 'needs_you', 'bounced', 'stopped', 'paused', 'rejected'] as const
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number]

export const DESK_VIEWS = ['needs_you', 'awaiting_approval', 'ready', 'sending', 'all'] as const
export type DeskView = (typeof DESK_VIEWS)[number]

// excluded_state is no longer produced; older rows may still carry it.
export const REJECTION_REASONS = [
  'missing_city',
  'missing_website',
  'missing_email',
  'email_not_on_site',
  'excluded_state',
  'lookup_blocked_by_robots',
  'lookup_failed',
  'third_party_email',
] as const
export type RejectionReason = (typeof REJECTION_REASONS)[number]

export const FREE_MAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'icloud.com', 'hotmail.com', 'aol.com'] as const

// Where an address was found. A free-mail address counts only from a mailto link
// or from text next to the business's name. 'manual' means the owner typed or
// imported it, and it is trusted as given.
export type EmailEvidence = 'mailto' | 'near_name' | 'page' | 'osm' | 'manual'

export function isFreeMailAddress(email: string) {
  return (FREE_MAIL_DOMAINS as readonly string[]).includes(email.split('@')[1] ?? '')
}

export type ProspectTemplate = {
  subject: string
  body: string
}

export type ProspectDeskConfig = {
  enabled: boolean
  practiceStates: string[]
  targetCategories: string[]
  opportunityLabel: string
  dailyCap: number
  sendStartHour: number
  sendEndHour: number
  minutesBetweenSends: number
  secondTouchDays: number
  thirdTouchDays: number
  bouncePauseLine: number
  fromName: string
  postalAddress: string
  unsubscribeLine: string
  templates: [ProspectTemplate, ProspectTemplate, ProspectTemplate]
  publicBaseUrl: string
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  imapHost: string
  imapPort: number
  mailboxUsername: string
  mailboxPassword: string
  senderPaused: boolean
  senderPausedReason: string | null
  // True once the owner pressed Start sending. Anything that makes sending impossible
  // (desk off, paused, mailbox or address missing) clears it, so it must be pressed again.
  sendingStarted: boolean
  // Email the owner when a batch is waiting, a prospect replies, or sending pauses.
  ownerAlerts: boolean
}

export type PublicProspectDeskConfig = Omit<ProspectDeskConfig, 'mailboxPassword'> & {
  // Read only: owner alerts are held because the app's web address is not set on the server.
  ownerAlertsNeedAddress?: boolean
  passwordSet: boolean
}

const DEFAULT_TEMPLATES: [ProspectTemplate, ProspectTemplate, ProspectTemplate] = [
  {
    subject: 'Quote requests at {{business}}',
    body: 'Hello,\n\nWhen someone asks {{business}} for a quote, how fast does it reach you, and how much of it is spam? I help local businesses get every real request to their phone within a minute, sorted from the junk. If that is useful for {{business}} in {{city}}, I can show you how it works.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Re: Quote requests at {{business}}',
    body: 'Hello,\n\nFollowing up on my note last week. If your website is not bringing in the work it should, I can take a look and tell you what I would change, free. Just reply and I will send it over.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Closing the loop',
    body: 'Hello,\n\nI will not keep filling your inbox. If more leads from your website ever becomes a priority for {{business}}, reply to this email and I will pick it up from there.\n\n{{address}}\n\n{{unsubscribe}}',
  },
]

// The martial arts emails shipped before 2026-12. Saved templates identical to these are
// replaced by the new defaults; anything the owner edited is kept.
const LEGACY_TEMPLATES: ProspectTemplate[] = [
  {
    subject: 'A note for {{academy}}',
    body: 'Hello,\n\nI help martial arts academies keep track of intro classes and the follow-up after them. If that is useful for {{academy}} in {{city}}, I can show you how it works.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Re: {{academy}}',
    body: 'Hello,\n\nI wrote last week about intro follow-up for {{academy}}. I will not keep writing if this is not useful.\n\n{{address}}\n\n{{unsubscribe}}',
  },
  {
    subject: 'Last note for {{academy}}',
    body: 'Hello,\n\nThis is my last email about {{academy}}. If you want a look at the intro follow-up, reply to this note. Otherwise I will leave you alone.\n\n{{address}}\n\n{{unsubscribe}}',
  },
]

export function defaultPracticeStates() {
  return [...US_STATE_CODES] as string[]
}

function isLegacyPracticeDefault(states: string[]) {
  const legacy = US_STATE_CODES.filter(code => !LEGACY_EXCLUDED_STATES.includes(code))
  return states.length === legacy.length && legacy.every(code => states.includes(code))
}

function isLegacyTemplateSet(templates: unknown) {
  return Array.isArray(templates)
    && templates.length === LEGACY_TEMPLATES.length
    && LEGACY_TEMPLATES.every((legacy, index) => {
      const saved = templates[index] as Partial<ProspectTemplate> | undefined
      return saved?.subject?.trim() === legacy.subject && saved?.body?.trim() === legacy.body
    })
}

export function isUsStateCode(value: string) {
  return (US_STATE_CODES as readonly string[]).includes(value)
}

export function baseProspectDeskConfig(): ProspectDeskConfig {
  return {
    enabled: false,
    practiceStates: defaultPracticeStates(),
    targetCategories: [...DEFAULT_PROSPECT_CATEGORIES],
    opportunityLabel: '',
    dailyCap: 5,
    sendStartHour: 9,
    sendEndHour: 17,
    minutesBetweenSends: 15,
    secondTouchDays: 4,
    thirdTouchDays: 11,
    bouncePauseLine: 2,
    fromName: 'Nuxxion',
    postalAddress: '',
    unsubscribeLine: 'Reply stop and I will not email you again.',
    templates: DEFAULT_TEMPLATES.map(template => ({ ...template })) as ProspectDeskConfig['templates'],
    publicBaseUrl: '',
    smtpHost: '',
    smtpPort: 587,
    smtpSecure: false,
    imapHost: '',
    imapPort: 993,
    mailboxUsername: '',
    mailboxPassword: '',
    senderPaused: false,
    senderPausedReason: null,
    sendingStarted: false,
    ownerAlerts: true,
  }
}

export function isLocalDogfoodDatabase(url: string) {
  const normalized = url.replaceAll('\\', '/').toLowerCase()
  return normalized.endsWith('/sales_template/data/app.sqlite')
    || normalized.endsWith('file:./data/app.sqlite')
    || normalized.endsWith('file:data/app.sqlite')
}

function clampInt(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed)) {
    return fallback
  }
  return Math.min(max, Math.max(min, parsed))
}

function cleanTemplate(value: unknown, fallback: ProspectTemplate): ProspectTemplate {
  const source = value && typeof value === 'object' ? value as Partial<ProspectTemplate> : {}
  return {
    subject: String(source.subject ?? fallback.subject).trim().slice(0, 200) || fallback.subject,
    body: String(source.body ?? fallback.body).trim().slice(0, 4000) || fallback.body,
  }
}

export function normalizeProspectDeskConfig(
  input: unknown,
  defaults = baseProspectDeskConfig(),
): ProspectDeskConfig {
  const source = input && typeof input === 'object' ? input as Partial<ProspectDeskConfig> : {}
  const requestedStates = Array.isArray(source.practiceStates) ? source.practiceStates : defaults.practiceStates
  let practiceStates = [...new Set(requestedStates
    .map(state => normalizeState(String(state)) ?? '')
    .filter(state => state && isUsStateCode(state)))]
  if (isLegacyPracticeDefault(practiceStates)) {
    practiceStates = defaultPracticeStates()
  }
  const savedTemplates = isLegacyTemplateSet(source.templates) ? undefined : source.templates
  const templates = [0, 1, 2].map(index => cleanTemplate(savedTemplates?.[index], defaults.templates[index]!)) as ProspectDeskConfig['templates']
  const start = clampInt(source.sendStartHour, defaults.sendStartHour, 0, 23)
  let end = clampInt(source.sendEndHour, defaults.sendEndHour, 1, 24)
  if (end <= start) {
    end = Math.min(24, start + 1)
  }
  const config: ProspectDeskConfig = {
    enabled: Boolean(source.enabled),
    practiceStates: practiceStates.length ? practiceStates : defaults.practiceStates,
    targetCategories: normalizeProspectCategories(source.targetCategories, defaults.targetCategories),
    opportunityLabel: String(source.opportunityLabel ?? '').trim().slice(0, 120),
    dailyCap: clampInt(source.dailyCap, defaults.dailyCap, 1, 50),
    sendStartHour: start,
    sendEndHour: end,
    minutesBetweenSends: clampInt(source.minutesBetweenSends, defaults.minutesBetweenSends, 1, 240),
    secondTouchDays: clampInt(source.secondTouchDays, defaults.secondTouchDays, 1, 30),
    thirdTouchDays: clampInt(source.thirdTouchDays, defaults.thirdTouchDays, 2, 60),
    bouncePauseLine: clampInt(source.bouncePauseLine, defaults.bouncePauseLine, 1, 20),
    fromName: String(source.fromName ?? defaults.fromName).trim().slice(0, 120) || defaults.fromName,
    postalAddress: String(source.postalAddress ?? '').trim().slice(0, 300),
    unsubscribeLine: String(source.unsubscribeLine ?? defaults.unsubscribeLine).trim().slice(0, 300) || defaults.unsubscribeLine,
    templates,
    publicBaseUrl: String(source.publicBaseUrl ?? '').trim().replace(/\/$/, '').slice(0, 300),
    smtpHost: String(source.smtpHost ?? '').trim().slice(0, 200),
    smtpPort: clampInt(source.smtpPort, defaults.smtpPort, 1, 65535),
    smtpSecure: Boolean(source.smtpSecure),
    imapHost: String(source.imapHost ?? '').trim().slice(0, 200),
    imapPort: clampInt(source.imapPort, defaults.imapPort, 1, 65535),
    mailboxUsername: String(source.mailboxUsername ?? '').trim().slice(0, 200),
    mailboxPassword: String(source.mailboxPassword ?? ''),
    senderPaused: Boolean(source.senderPaused),
    senderPausedReason: source.senderPausedReason ? String(source.senderPausedReason).slice(0, 300) : null,
    sendingStarted: Boolean(source.sendingStarted),
    ownerAlerts: Boolean(source.ownerAlerts ?? defaults.ownerAlerts),
  }
  config.sendingStarted = config.sendingStarted && senderCanRun(config)
  return config
}

export function publicProspectDeskConfig(config: ProspectDeskConfig): PublicProspectDeskConfig {
  const { mailboxPassword, ...rest } = config
  return {
    ...rest,
    passwordSet: Boolean(mailboxPassword),
  }
}

export type QualificationInput = {
  name?: string | null
  city?: string | null
  state?: string | null
  website?: string | null
  email?: string | null
  emailSourceUrl?: string | null
  emailEvidence?: string | null
}

export function qualificationFailure(input: QualificationInput) {
  if (!input.name?.trim()) {
    return 'missing_name'
  }
  const state = normalizeState(input.state)
  if (!state) {
    return 'missing_state'
  }
  if (!input.city?.trim()) {
    return 'missing_city'
  }
  // An address the owner typed in or imported is trusted, with or without a website:
  // a business with no website is a fine prospect for one.
  if (input.emailEvidence === 'manual') {
    return normalizeEmailAddress(input.email) ? null : 'missing_email'
  }
  const domain = registrableDomain(input.website)
  if (!domain) {
    return 'missing_website'
  }
  const email = normalizeEmailAddress(input.email)
  if (!email) {
    return 'missing_email'
  }
  const emailHost = email.split('@')[1]?.replace(/^www\./, '') ?? ''
  if (emailHost === domain || emailHost.endsWith(`.${domain}`)) {
    return null
  }
  if (isFreeMailAddress(email)) {
    return input.emailEvidence === 'mailto' || input.emailEvidence === 'near_name' ? null : 'email_not_on_site'
  }
  return 'third_party_email'
}

export function renderProspectTemplate(template: string, values: {
  business: string
  city: string
  address: string
  unsubscribe: string
}) {
  // {{academy}} is the placeholder's older name and still works.
  return template
    .replaceAll('{{business}}', values.business)
    .replaceAll('{{academy}}', values.business)
    .replaceAll('{{city}}', values.city)
    .replaceAll('{{address}}', values.address)
    .replaceAll('{{unsubscribe}}', values.unsubscribe)
}

export type TouchRecipient = { name: string, city: string | null }

// One touch exactly as the sender would mail it. `problem` says why it must not go out:
// it would show a raw {{token}}, a missing city ("in .") or an empty address.
export function renderProspectTouch(config: ProspectDeskConfig, row: TouchRecipient, step: number) {
  const template = config.templates[step - 1]
  if (!template) {
    return null
  }
  const values = {
    business: row.name,
    city: row.city ?? '',
    address: config.postalAddress,
    unsubscribe: config.unsubscribeLine,
  }
  const subject = renderProspectTemplate(template.subject, values)
  const text = renderProspectTemplate(template.body, values)
  const source = `${template.subject}\n${template.body}`
  const rendered = `${subject}\n${text}`
  let problem: string | null = null
  if (!values.city.trim() && /\{\{\s*city\s*\}\}/.test(source)) {
    problem = `No city is saved, and touch ${step} uses {{city}}.`
  } else if (!values.address.trim() && /\{\{\s*address\s*\}\}/.test(source)) {
    problem = 'The postal address is empty. Add it in Desk settings; saving it does not start sending.'
  } else if (rendered.includes('{{')) {
    const token = rendered.match(/\{\{[^{}]*\}\}/)?.[0] ?? '{{'
    problem = `Touch ${step} has a placeholder that cannot be filled in: ${token}.`
  }
  return { subject, text, problem }
}

export type ReviewTouch = {
  step: number
  subject: string
  body: string
  // Calendar days after touch 1; 0 for touch 1 itself.
  daysAfterFirst: number
}

// Everything the owner approves for one business, and why it cannot be approved, if so.
export function reviewProspect(config: ProspectDeskConfig, row: TouchRecipient & QualificationInput) {
  const days = [0, config.secondTouchDays, config.thirdTouchDays]
  const touches: ReviewTouch[] = []
  let blockedReason = normalizeEmailAddress(row.email) ? null : 'No email address is saved.'
  for (const [index, daysAfterFirst] of days.entries()) {
    const step = index + 1
    const touch = renderProspectTouch(config, row, step)!
    touches.push({ step, subject: touch.subject, body: touch.text, daysAfterFirst })
    blockedReason ??= touch.problem
  }
  const failure = blockedReason ? null : qualificationFailure(row)
  if (failure) {
    blockedReason = `Does not pass the email rules: ${failure.replaceAll('_', ' ')}.`
  }
  // The sender mails the cleaned address, so that is the one to show.
  return { to: normalizeEmailAddress(row.email), touches, blockedReason }
}

export const TEMPLATE_TOKENS = ['business', 'city', 'address', 'unsubscribe', 'academy']

export function unknownTemplateTokens(templates: Array<Partial<ProspectTemplate> | undefined>) {
  const unknown = new Set<string>()
  for (const template of templates) {
    for (const match of `${template?.subject ?? ''}\n${template?.body ?? ''}`.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)) {
      if (!TEMPLATE_TOKENS.includes(match[1]!)) {
        unknown.add(match[0])
      }
    }
  }
  return [...unknown]
}

// A one-word "stop" reply, ignoring quoted lines, honours the footer's "Reply stop".
function isBareStop(body: string) {
  const first = body.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('>'))
  return Boolean(first && /^(please |pls )?stop( (it|this|please|now))?[\s.!]*$/i.test(first))
}

export type ReplyClass = 'unsubscribe' | 'bounce' | 'out_of_office' | 'needs_you'

const BOUNCE_TEXT = /mailer-daemon|delivery status notification|undeliverable|undelivered mail|returned to sender|delivery has failed|delivery failure|failure notice|address not found|user unknown/

export function classifyProspectReply(subject: string, body: string): ReplyClass {
  const text = `${subject}\n${body}`.toLowerCase()
  // A bounce quotes our message, unsubscribe line included, so its subject is checked first.
  if (BOUNCE_TEXT.test(subject.toLowerCase())) {
    return 'bounce'
  }
  if (isBareStop(body) || /unsubscribe|remove me|do not (email|contact)|stop emailing|opt out/.test(text)) {
    return 'unsubscribe'
  }
  if (BOUNCE_TEXT.test(text)) {
    return 'bounce'
  }
  if (/out of office|automatic reply|auto-reply|autoreply|away from the office/.test(text)) {
    return 'out_of_office'
  }
  return 'needs_you'
}

export function denverWeekdayAndHour(utcMs: number) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs))
  const weekday = parts.find(part => part.type === 'weekday')?.value ?? ''
  const hour = Number(parts.find(part => part.type === 'hour')?.value ?? '0')
  return { weekday, hour }
}

export function withinSendWindow(config: ProspectDeskConfig, utcMs: number) {
  const { weekday, hour } = denverWeekdayAndHour(utcMs)
  if (weekday === 'Sat' || weekday === 'Sun') {
    return false
  }
  return hour >= config.sendStartHour && hour < config.sendEndHour
}

// First instant at or after utcMs when withinSendWindow is true. Walks the same
// weekday-hour rule the sender uses, so a clock change cannot make the two disagree.
export function nextSendWindowStartMs(config: ProspectDeskConfig, utcMs: number) {
  if (withinSendWindow(config, utcMs)) {
    return utcMs
  }
  const limit = utcMs + 8 * 24 * 60 * 60 * 1000
  let candidate = utcMs - (utcMs % 60_000) + 60_000
  while (candidate <= limit) {
    if (withinSendWindow(config, candidate)) {
      return candidate
    }
    candidate += 60_000
  }
  return candidate
}

function instanceTimeZone(timeZone: string) {
  const zone = timeZone.trim() || BUSINESS_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date())
    return zone
  } catch {
    return BUSINESS_TIMEZONE
  }
}

function formatSendWindowStart(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: instanceTimeZone(timeZone),
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(new Date(utcMs))
  const weekday = parts.find(part => part.type === 'weekday')?.value ?? ''
  const hour = parts.find(part => part.type === 'hour')?.value ?? ''
  const minute = parts.find(part => part.type === 'minute')?.value ?? ''
  const dayPeriod = (parts.find(part => part.type === 'dayPeriod')?.value ?? '').toUpperCase()
  return `${weekday} at ${hour}:${minute} ${dayPeriod}`
}

export function sendWindowNotice(config: ProspectDeskConfig, utcMs: number, approvedWaiting: number, timeZone = BUSINESS_TIMEZONE) {
  if (approvedWaiting <= 0 || withinSendWindow(config, utcMs)) {
    return null
  }
  const when = formatSendWindowStart(nextSendWindowStartMs(config, utcMs), timeZone)
  const waiting = approvedWaiting === 1
    ? '1 approved email is waiting.'
    : `${approvedWaiting} approved emails are waiting.`
  return `Sending starts again ${when}. ${waiting}`
}

export function touchDueAt(sequenceStartedAtMs: number, dayOffset: number) {
  return denverDayStartUtc(addCalendarDays(denverYmd(sequenceStartedAtMs), dayOffset))
}

// What still stands between the desk and its first send, in the owner's words.
export function mailboxMissing(config: ProspectDeskConfig) {
  const missing: string[] = []
  if (!config.smtpHost || !config.imapHost || !config.mailboxUsername) {
    missing.push('the mailbox connection')
  }
  if (!config.mailboxPassword) {
    missing.push('the mailbox password')
  }
  if (!config.postalAddress) {
    missing.push('the postal address')
  }
  if (!config.unsubscribeLine) {
    missing.push('the unsubscribe line')
  }
  if (!config.templates.every(template => template.subject && template.body)) {
    missing.push('all three emails')
  }
  return missing
}

export function mailboxReady(config: ProspectDeskConfig) {
  return Boolean(
    config.smtpHost
    && config.imapHost
    && config.mailboxUsername
    && config.mailboxPassword
    && config.postalAddress
    && config.unsubscribeLine
    && config.templates.every(template => template.subject && template.body),
  )
}

// Everything is in place to send, whether or not the owner has pressed Start sending.
export function senderCanRun(config: ProspectDeskConfig) {
  return config.enabled && !config.senderPaused && mailboxReady(config)
}

export const SENDING_HELD_REASON = 'Sending is on hold until you press Start sending.'

export function sendingIsHeld(config: ProspectDeskConfig) {
  return senderCanRun(config) && !config.sendingStarted
}

export type SendingHold = {
  held: boolean
  // Approved and not yet emailed.
  approved: number
  // Already received a touch; the next one would go out.
  inSequence: number
}

export function sendingReadyMessage(hold: SendingHold) {
  const first = `Sending is ready: ${hold.approved} approved ${hold.approved === 1 ? 'business' : 'businesses'} will start receiving email in the next send window.`
  if (!hold.inSequence) {
    return first
  }
  return `${first} ${hold.inSequence} already in the sequence will get ${hold.inSequence === 1 ? 'its' : 'their'} next follow-up when it is due.`
}

export const SENDER_BLOCK_CODES = [
  'disabled',
  'paused',
  'mailbox',
  'held',
  'outside_window',
  'daily_cap',
  'send_gap',
] as const
export type SenderBlockCode = (typeof SENDER_BLOCK_CODES)[number]

export type SenderBlock = {
  code: SenderBlockCode
  reason: string
}

export function senderBlock(config: ProspectDeskConfig, utcMs: number, sentToday: number, lastSentAtMs: number | null): SenderBlock | null {
  if (!config.enabled) {
    return { code: 'disabled', reason: 'Prospects are turned off.' }
  }
  if (config.senderPaused) {
    return { code: 'paused', reason: config.senderPausedReason || 'Sending is paused.' }
  }
  if (!mailboxReady(config)) {
    return { code: 'mailbox', reason: 'Connect the mailbox and add the postal address before anything sends.' }
  }
  if (!config.sendingStarted) {
    return { code: 'held', reason: SENDING_HELD_REASON }
  }
  if (!withinSendWindow(config, utcMs)) {
    return { code: 'outside_window', reason: 'Outside the weekday send window.' }
  }
  if (sentToday >= config.dailyCap) {
    return { code: 'daily_cap', reason: `Today's cap of ${config.dailyCap} is reached.` }
  }
  if (lastSentAtMs != null && utcMs - lastSentAtMs < config.minutesBetweenSends * 60_000) {
    return { code: 'send_gap', reason: 'Waiting for the gap between sends.' }
  }
  return null
}

export function senderBlockReason(config: ProspectDeskConfig, utcMs: number, sentToday: number, lastSentAtMs: number | null) {
  return senderBlock(config, utcMs, sentToday, lastSentAtMs)?.reason ?? null
}

export function nextSequenceStep(input: {
  sentSteps: number[]
  sequenceStartedAtMs: number | null
  nowMs: number
  secondTouchDays: number
  thirdTouchDays: number
}) {
  if (!input.sentSteps.includes(1)) {
    return 1
  }
  if (!input.sequenceStartedAtMs) {
    return null
  }
  if (!input.sentSteps.includes(2) && input.nowMs >= touchDueAt(input.sequenceStartedAtMs, input.secondTouchDays)) {
    return 2
  }
  if (input.sentSteps.includes(2) && !input.sentSteps.includes(3) && input.nowMs >= touchDueAt(input.sequenceStartedAtMs, input.thirdTouchDays)) {
    return 3
  }
  return null
}
