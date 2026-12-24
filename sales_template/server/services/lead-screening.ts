/**
 * Screens leads from the keyed website intake into three tiers: real, suspicious, spam.
 *
 * Nothing is ever dropped. Spam needs a strong signal; when unsure, a lead is suspicious.
 * The rules are plain code on purpose (WO-2026-12-04-top-tier-lead-screening). Staff can move
 * a lead between tiers, and a lead moved to spam makes later leads from the same sender spam.
 */
import { and, eq, isNull, sql } from 'drizzle-orm'
import { DomainError } from '@crm/core/server/services/errors'
import { readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import type { Database } from '../database'
import { salesLeads, salesNotes } from '../database/schema'
import { LEAD_SCREENING_LABELS, type LeadScreeningTier, isLeadScreeningTier } from '../../shared/utils/screening'
import { utcNowMs } from '../../shared/utils/time'
import { emailSenderConfigured, isEmail, leadNotifyConfigFromEnv, notifyRecipients } from './lead-notify'

export const LEAD_SCREENING_SETTING_KEY = 'sales.lead_screening'
export const LEAD_DIGEST_LAST_SENT_KEY = 'sales.lead_screening.digest_last_sent'

export interface LeadScreeningSettings {
  /** ZIP prefixes inside the service area, e.g. ["84"] for Utah. Empty: no area check. */
  serviceAreaZipPrefixes: string[]
  /** States inside the service area, as two-letter codes, e.g. ["UT"]. */
  serviceAreaStates: string[]
  /** Local hour (0–23) when the daily suspicious-lead digest goes out. */
  digestHour: number
  /** IANA time zone for the digest hour. */
  digestTimeZone: string
  /** Who gets the Real-lead email and the digest. Empty: LEAD_NOTIFY_TO, then (production only) the admin. */
  alertRecipients: string[]
}

export const DEFAULT_LEAD_SCREENING_SETTINGS: LeadScreeningSettings = {
  serviceAreaZipPrefixes: [],
  serviceAreaStates: [],
  digestHour: 7,
  digestTimeZone: 'America/Denver',
  alertRecipients: [],
}

export interface ScreeningInput {
  name?: string | null
  email?: string | null
  phone?: string | null
  message?: string | null
  /** Sent as separate fields by newer forms; preferred over reading the address from the message. */
  address?: string | null
  zip?: string | null
}

/** The service address: the separate fields when sent, else the "Service address:" line of the message. */
function serviceAddress(input: ScreeningInput, text: string) {
  const fields = [input.address, input.zip].map(value => (value ?? '').trim()).filter(Boolean)
  if (fields.length) {
    return fields.join(' ')
  }
  return addressFromMessage(text)
}

export interface ScreeningResult {
  tier: LeadScreeningTier
  reasons: string[]
}

// One strong phrase is enough for spam. Keep these specific to sales pitches and funding offers.
const STRONG_PITCH: Array<[string, RegExp]> = [
  ['receptionist', /\breceptionist\b/i],
  ['answering service', /\banswering service\b/i],
  ['lead generation', /\blead[- ]?gen(eration)?\b/i],
  ['new customers', /\bnew (customers|clients)\b/i],
  ['more leads', /\bmore (leads|customers|clients)\b/i],
  ['backing you', /\bbacking you\b/i],
  ['funding', /\b(funding|working capital|business loans?|line of credit)\b/i],
  ['SEO', /\b(SEO|search engine optimi[sz]ation|rank (higher|first) on google)\b/i],
  ['website redesign', /\bwebsite (re)?design\b/i],
  ['set it up for you', /\bset (it|one|this) up for (free|you)\b/i],
  ['set it up for you', /\bset (it|one|this) up for\b.{0,40}\b(try|test) it\b/i],
  ['appointment setting', /\bappointment setting\b/i],
  ['virtual assistant', /\bvirtual assistants?\b/i],
  ['backlinks', /\b(backlinks?|guest posts?)\b/i],
]

// Weak phrases alone never make spam. Two or more make a lead suspicious.
const WEAK_PITCH: Array<[string, RegExp]> = [
  // A customer may offer a video of the job, so a video alone is only a weak signal.
  ['video pitch', /\b\d+[- ]minute video\b|\brecorded (a )?(quick |short )?video\b/i],
  ['interested', /\b(are you|if you're|if you are) interested\b/i],
  ['permission to send', /\bpermission to send\b/i],
  ['free trial', /\bfree trial\b/i],
  ['book a call', /\b(book|schedule|hop on) a (quick )?call\b/i],
  ['checking in', /\b(just )?(checking|following) (in|up)\b/i],
  ['no obligation', /\bno (obligation|strings attached)\b/i],
  ['brand introduction', /(^|[.!?]\s+)Meet [A-Z][A-Za-z0-9]+[.!]/],
]

// Wording that shows up in out-of-area and overpayment scams.
const SCAM_WORDING: Array<[string, RegExp]> = [
  ['kindly', /\bkindly\b/i],
  ['email only', /\b(contact|reach|reply to) me (only )?(by|via|through) e-?mail\b|\breply by e-?mail\b/i],
  ['plans ready', /\b(sketches|blueprints|designs|drawings)\b.{0,30}\bready\b/i],
]

const LINK = /\bhttps?:\/\/|\bwww\.[a-z0-9-]+\.[a-z]{2,}/i

const STATES: Record<string, string> = {
  'ALABAMA': 'AL', 'ALASKA': 'AK', 'ARIZONA': 'AZ', 'ARKANSAS': 'AR', 'CALIFORNIA': 'CA', 'COLORADO': 'CO',
  'CONNECTICUT': 'CT', 'DELAWARE': 'DE', 'FLORIDA': 'FL', 'GEORGIA': 'GA', 'HAWAII': 'HI', 'IDAHO': 'ID',
  'ILLINOIS': 'IL', 'INDIANA': 'IN', 'IOWA': 'IA', 'KANSAS': 'KS', 'KENTUCKY': 'KY', 'LOUISIANA': 'LA',
  'MAINE': 'ME', 'MARYLAND': 'MD', 'MASSACHUSETTS': 'MA', 'MICHIGAN': 'MI', 'MINNESOTA': 'MN',
  'MISSISSIPPI': 'MS', 'MISSOURI': 'MO', 'MONTANA': 'MT', 'NEBRASKA': 'NE', 'NEVADA': 'NV',
  'NEW HAMPSHIRE': 'NH', 'NEW JERSEY': 'NJ', 'NEW MEXICO': 'NM', 'NEW YORK': 'NY',
  'NORTH CAROLINA': 'NC', 'NORTH DAKOTA': 'ND', 'OHIO': 'OH', 'OKLAHOMA': 'OK', 'OREGON': 'OR',
  'PENNSYLVANIA': 'PA', 'RHODE ISLAND': 'RI', 'SOUTH CAROLINA': 'SC', 'SOUTH DAKOTA': 'SD',
  'TENNESSEE': 'TN', 'TEXAS': 'TX', 'UTAH': 'UT', 'VERMONT': 'VT', 'VIRGINIA': 'VA', 'WASHINGTON': 'WA',
  'WEST VIRGINIA': 'WV', 'WISCONSIN': 'WI', 'WYOMING': 'WY',
}
const STATE_CODES = new Set(Object.values(STATES))

const ADDRESS_LABEL = /service address\s*:\s*([\s\S]*?)(?=\n|\b(preferred timeline|project description|service needed)\s*:|$)/i

/** The "Service address:" value the website puts in the message, or undefined when there is none. */
export function addressFromMessage(message: string | null | undefined): string | undefined {
  const match = ADDRESS_LABEL.exec(message ?? '')
  return match ? match[1]!.trim().replace(/[,\s]+$/, '') : undefined
}

/** Two-letter state found in an address, or null. */
export function stateFromAddress(address: string): string | null {
  const upper = address.toUpperCase()
  // A full state name counts only after a comma or at the end ("Roy Utah", "Utah 84015"),
  // so street names such as "Washington Blvd" do not.
  for (const [name, code] of Object.entries(STATES)) {
    if (new RegExp(`(,\\s*${name}\\b|\\b${name}\\.?\\s*(\\d{5}(-\\d{4})?)?\\s*$)`).test(upper)) {
      return code
    }
  }
  // Only trust a two-letter code after a comma or right before a ZIP, to avoid "N", "OR", "IN".
  const code = /,\s*([A-Z]{2})\b/.exec(address)?.[1] ?? /\b([A-Z]{2})\s+\d{5}\b/.exec(address)?.[1]
  return code && STATE_CODES.has(code) ? code : null
}

export function zipFromAddress(address: string): string | null {
  return /\b(\d{5})(?:-\d{4})?\b(?![\s\S]*\b\d{5}\b)/.exec(address)?.[1] ?? null
}

/** True or false when the address says where it is; null when it cannot tell. */
export function insideServiceArea(address: string, settings: LeadScreeningSettings): boolean | null {
  const zips = settings.serviceAreaZipPrefixes
  const states = settings.serviceAreaStates
  if (!zips.length && !states.length) {
    return null
  }
  const zip = zipFromAddress(address)
  if (zip && zips.length) {
    return zips.some(prefix => zip.startsWith(prefix))
  }
  const state = stateFromAddress(address)
  if (state && states.length) {
    return states.includes(state)
  }
  return null
}

function firstHit(rules: Array<[string, RegExp]>, text: string) {
  return rules.find(([, pattern]) => pattern.test(text))?.[0]
}

/**
 * The rules. Order: spam, then suspicious, otherwise real.
 * `knownSpamSender` is true when the same email or phone already belongs to a lead in spam.
 */
export function screenLead(
  input: ScreeningInput,
  context: { knownSpamSender?: boolean, settings?: LeadScreeningSettings } = {},
): ScreeningResult {
  const settings = context.settings ?? DEFAULT_LEAD_SCREENING_SETTINGS
  const text = `${input.message ?? ''}`
  const spam: string[] = []
  const strong = firstHit(STRONG_PITCH, text)
  if (strong) {
    spam.push(`S1: sales pitch ("${strong}")`)
  }
  if (context.knownSpamSender) {
    spam.push('S2: same email or phone as a lead already in Spam')
  }
  if (spam.length) {
    return { tier: 'spam', reasons: spam }
  }

  const suspicious: string[] = []
  const address = serviceAddress(input, text)
  if (address !== undefined) {
    if (!address || /^(n\/?a|none|-+|\.)$/i.test(address)) {
      suspicious.push('U1: no service address')
    } else if (insideServiceArea(address, settings) === false) {
      suspicious.push(`U1: outside the service area (${zipFromAddress(address) ?? stateFromAddress(address)})`)
    }
  }
  const scam = firstHit(SCAM_WORDING, text)
  if (scam) {
    suspicious.push(`U2: scam wording ("${scam}")`)
  }
  if (LINK.test(text)) {
    suspicious.push('U3: link in the message')
  }
  const weak = WEAK_PITCH.filter(([, pattern]) => pattern.test(text)).map(([label]) => label)
  if (weak.length >= 2) {
    suspicious.push(`U5: pitch wording ("${weak.join('", "')}")`)
  }
  if (suspicious.length) {
    return { tier: 'suspicious', reasons: suspicious }
  }
  return { tier: 'real', reasons: [] }
}

function phoneDigits(value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : null
}

/** True when a lead already in spam has the same email (any case) or the same 10-digit phone. */
export async function isKnownSpamSender(db: Database, input: ScreeningInput, excludeLeadId?: number) {
  const email = input.email?.trim().toLowerCase() || null
  const phone = phoneDigits(input.phone)
  if (!email && !phone) {
    return false
  }
  const rows = await db.select({ id: salesLeads.id, email: salesLeads.email, phone: salesLeads.phone })
    .from(salesLeads)
    .where(eq(salesLeads.screening, 'spam'))
  return rows.some(row => row.id !== excludeLeadId && (
    (email && row.email?.trim().toLowerCase() === email)
    || (phone && phoneDigits(row.phone) === phone)
  ))
}

function normalizeSettings(source: Partial<LeadScreeningSettings>): LeadScreeningSettings {
  const zips = (source.serviceAreaZipPrefixes ?? [])
    .map(value => String(value).trim())
    .filter(value => /^\d{1,5}$/.test(value))
  const states = (source.serviceAreaStates ?? [])
    .map(value => String(value).trim().toUpperCase())
    .map(value => STATES[value] ?? value)
    .filter(value => STATE_CODES.has(value))
  const hour = Number(source.digestHour)
  const zone = String(source.digestTimeZone ?? '').trim()
  const recipients = (source.alertRecipients ?? [])
    .map(value => String(value).trim().toLowerCase())
    .filter(isEmail)
  return {
    serviceAreaZipPrefixes: [...new Set(zips)],
    serviceAreaStates: [...new Set(states)],
    digestHour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_LEAD_SCREENING_SETTINGS.digestHour,
    digestTimeZone: validTimeZone(zone) ? zone : DEFAULT_LEAD_SCREENING_SETTINGS.digestTimeZone,
    alertRecipients: [...new Set(recipients)].slice(0, MAX_ALERT_RECIPIENTS),
  }
}

export const MAX_ALERT_RECIPIENTS = 10

/** The email sender for lead alerts, using the recipients saved in settings. Null: nothing is sent. */
export async function leadNotifyConfigForDb(db: Database, env: NodeJS.ProcessEnv = process.env) {
  const settings = await readLeadScreeningSettings(db)
  return leadNotifyConfigFromEnv(env, settings.alertRecipients)
}

/** What the settings page shows: who gets lead emails now, and why. */
export function alertDelivery(settings: LeadScreeningSettings, env: NodeJS.ProcessEnv = process.env) {
  return {
    ...notifyRecipients(settings.alertRecipients, env),
    emailConfigured: emailSenderConfigured(env),
  }
}

export function validTimeZone(zone: string) {
  if (!zone) {
    return false
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

export async function readLeadScreeningSettings(db: Database): Promise<LeadScreeningSettings> {
  const row = await readAppSetting(db, LEAD_SCREENING_SETTING_KEY)
  if (!row) {
    return DEFAULT_LEAD_SCREENING_SETTINGS
  }
  try {
    return normalizeSettings(JSON.parse(row.value) as Partial<LeadScreeningSettings>)
  } catch {
    return DEFAULT_LEAD_SCREENING_SETTINGS
  }
}

export async function writeLeadScreeningSettings(
  db: Database,
  input: Partial<LeadScreeningSettings>,
  actorUserId: number | null,
) {
  const next = normalizeSettings({ ...(await readLeadScreeningSettings(db)), ...input })
  await upsertAppSetting(db, LEAD_SCREENING_SETTING_KEY, JSON.stringify(next), actorUserId)
  return next
}

/** Screens a just-created intake lead, stores the tier, and writes a staff-visible note. */
export async function applyIntakeScreening(db: Database, leadId: number, input: ScreeningInput) {
  const settings = await readLeadScreeningSettings(db)
  const result = screenLead(input, {
    settings,
    knownSpamSender: await isKnownSpamSender(db, input, leadId),
  })
  const at = new Date(utcNowMs())
  await db.update(salesLeads).set({
    screening: result.tier,
    screeningReasons: JSON.stringify(result.reasons),
    screeningSetByUserId: null,
    screenedAt: at,
  }).where(eq(salesLeads.id, leadId))
  const why = result.reasons.length ? `: ${result.reasons.join('; ')}` : ''
  await db.insert(salesNotes).values({
    recordKind: 'lead',
    recordId: leadId,
    body: `Screened as ${LEAD_SCREENING_LABELS[result.tier]}${why}.`,
    authorUserId: null,
    createdAt: at,
  })
  return result
}

/** Staff move a lead between tiers. Never sends the new-lead email after the fact. */
export async function setLeadScreening(db: Database, leadId: number, tier: string, actorUserId: number) {
  if (!isLeadScreeningTier(tier)) {
    throw new DomainError('Unknown screening tier.')
  }
  const [current] = await db.select().from(salesLeads).where(eq(salesLeads.id, leadId)).limit(1)
  if (!current) {
    throw new DomainError('Lead not found.', 404)
  }
  if (current.deletedAt != null) {
    throw new DomainError('This lead is deleted. Restore it before changing it.')
  }
  if (current.screening === tier) {
    return current
  }
  const at = new Date(utcNowMs())
  await db.update(salesLeads).set({
    screening: tier,
    screeningSetByUserId: actorUserId,
    screenedAt: at,
    updatedAt: at,
  }).where(eq(salesLeads.id, leadId))
  const from = isLeadScreeningTier(current.screening) ? LEAD_SCREENING_LABELS[current.screening] : current.screening
  await db.insert(salesNotes).values({
    recordKind: 'lead',
    recordId: leadId,
    body: `Screening moved from ${from} to ${LEAD_SCREENING_LABELS[tier]}.`,
    authorUserId: actorUserId,
    createdAt: at,
  })
  const [updated] = await db.select().from(salesLeads).where(eq(salesLeads.id, leadId)).limit(1)
  return updated!
}

/** Rule-screened suspicious leads not yet sent in a digest, oldest first. */
export async function pendingDigestLeads(db: Database) {
  return db.select().from(salesLeads)
    .where(and(
      eq(salesLeads.screening, 'suspicious'),
      sql`${salesLeads.screeningSetByUserId} is null`,
      sql`${salesLeads.digestedAt} is null`,
      isNull(salesLeads.deletedAt),
    ))
    .orderBy(salesLeads.createdAt)
}
