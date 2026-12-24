import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { DomainError } from '@crm/core/server/services/errors'
import { ensureAppSettings, readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import type { Database } from '../database'
import {
  salesLeads,
  salesNotes,
  salesPublicSubmissions,
} from '../database/schema'
import {
  INTAKE_FIELD_IDS,
  PUBLIC_INTAKE_HONEYPOT_FIELD,
  PUBLIC_INTAKE_SETTING_KEY,
  REQUIRED_INTAKE_FIELD_IDS,
  type IntakeFieldId,
  isIntakeFieldId,
} from '../../shared/utils/catalog'
import { utcNowMs } from '../../shared/utils/time'
import {
  getCampaign,
  getSource,
  recordTrackingClick,
  resolveActiveTrackingLink,
  websiteOrganicSource,
} from './acquisition'
import { createLead } from './sales'
import { applyIntakeScreening } from './lead-screening'
import type { LeadScreeningTier } from '../../shared/utils/screening'

function now() {
  return new Date(utcNowMs())
}

function blankToNull(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export type IntakeFieldConfig = {
  id: IntakeFieldId
  label: string
  visible: boolean
  required: boolean
  order: number
  helpText: string
}

export type PublicIntakeConfig = {
  enabled: boolean
  introText: string
  helpText: string
  submitLabel: string
  thankYouText: string
  unavailableText: string
  fields: IntakeFieldConfig[]
}

const DEFAULT_FIELD_LABELS: Record<IntakeFieldId, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  companyName: 'Company / business name',
  message: 'What do you need?',
}

export const DEFAULT_PUBLIC_INTAKE_CONFIG: PublicIntakeConfig = {
  enabled: false,
  introText: 'Tell us a little about yourself and we will follow up shortly.',
  helpText: '',
  submitLabel: 'Send inquiry',
  thankYouText: 'Thanks. We received your inquiry and will follow up shortly.',
  unavailableText: 'This inquiry form is not accepting submissions right now.',
  fields: INTAKE_FIELD_IDS.map((id, index) => ({
    id,
    label: DEFAULT_FIELD_LABELS[id],
    visible: true,
    required: (REQUIRED_INTAKE_FIELD_IDS as readonly string[]).includes(id),
    order: (index + 1) * 10,
    helpText: '',
  })),
}

function normalizeConfig(raw: unknown): PublicIntakeConfig {
  const source = (raw && typeof raw === 'object') ? raw as Partial<PublicIntakeConfig> : {}
  const byId = new Map((source.fields ?? []).map(field => [field.id, field]))
  const fields = INTAKE_FIELD_IDS.map((id, index) => {
    const incoming = byId.get(id)
    const requiredLocked = (REQUIRED_INTAKE_FIELD_IDS as readonly string[]).includes(id)
    return {
      id,
      label: incoming?.label?.trim() || DEFAULT_FIELD_LABELS[id],
      visible: incoming?.visible ?? true,
      required: requiredLocked ? true : Boolean(incoming?.required),
      order: Number.isInteger(incoming?.order) ? incoming!.order : (index + 1) * 10,
      helpText: incoming?.helpText?.trim() || '',
    }
  }).sort((a, b) => a.order - b.order)
  return {
    enabled: Boolean(source.enabled),
    introText: source.introText?.trim() || DEFAULT_PUBLIC_INTAKE_CONFIG.introText,
    helpText: source.helpText?.trim() || '',
    submitLabel: source.submitLabel?.trim() || DEFAULT_PUBLIC_INTAKE_CONFIG.submitLabel,
    thankYouText: source.thankYouText?.trim() || DEFAULT_PUBLIC_INTAKE_CONFIG.thankYouText,
    unavailableText: source.unavailableText?.trim() || DEFAULT_PUBLIC_INTAKE_CONFIG.unavailableText,
    fields,
  }
}

export async function ensurePublicIntakeConfig(db: Database) {
  await ensureAppSettings(db, [{
    key: PUBLIC_INTAKE_SETTING_KEY,
    value: JSON.stringify(DEFAULT_PUBLIC_INTAKE_CONFIG),
  }])
}

export async function readPublicIntakeConfig(db: Database): Promise<PublicIntakeConfig> {
  await ensurePublicIntakeConfig(db)
  const row = await readAppSetting(db, PUBLIC_INTAKE_SETTING_KEY)
  try {
    return normalizeConfig(row ? JSON.parse(row.value) : DEFAULT_PUBLIC_INTAKE_CONFIG)
  } catch {
    return DEFAULT_PUBLIC_INTAKE_CONFIG
  }
}

export async function writePublicIntakeConfig(
  db: Database,
  input: Partial<PublicIntakeConfig>,
  actorUserId: number | null,
) {
  const current = await readPublicIntakeConfig(db)
  const next = normalizeConfig({ ...current, ...input, fields: input.fields ?? current.fields })
  await upsertAppSetting(db, PUBLIC_INTAKE_SETTING_KEY, JSON.stringify(next), actorUserId)
  return next
}

export function publicIntakePresentation(config: PublicIntakeConfig) {
  return {
    enabled: config.enabled,
    introText: config.introText,
    helpText: config.helpText,
    submitLabel: config.submitLabel,
    thankYouText: config.thankYouText,
    unavailableText: config.unavailableText,
    honeypotField: PUBLIC_INTAKE_HONEYPOT_FIELD,
    fields: config.fields.filter(field => field.visible).map(field => ({
      id: field.id,
      label: field.label,
      required: field.required,
      order: field.order,
      helpText: field.helpText,
    })),
  }
}

function normalizeEmail(value: string | null | undefined) {
  return blankToNull(value)?.toLowerCase() ?? null
}

function normalizePhone(value: string | null | undefined) {
  const trimmed = blankToNull(value)
  if (!trimmed) {
    return null
  }
  return trimmed.replace(/\D+/g, '') || null
}

async function findPossibleDuplicate(db: Database, email: string | null, phone: string | null) {
  if (!email && !phone) {
    return null
  }
  const rows = await db.select().from(salesLeads)
  return rows.find((row) => {
    const rowEmail = normalizeEmail(row.email)
    const rowPhone = normalizePhone(row.phone)
    return (email && rowEmail === email) || (phone && rowPhone && rowPhone === phone)
  }) ?? null
}

async function loadSubmission(db: Database, key: string) {
  const [row] = await db.select().from(salesPublicSubmissions)
    .where(eq(salesPublicSubmissions.idempotencyKey, key))
    .limit(1)
  return row ?? null
}

export async function submitPublicIntake(db: Database, input: {
  token?: string | null
  idempotencyKey?: string | null
  honeypot?: string | null
  values: Partial<Record<IntakeFieldId, string>>
}) {
  const config = await readPublicIntakeConfig(db)
  if (blankToNull(input.honeypot)) {
    return {
      ok: true as const,
      replay: false,
      ignored: true,
      thankYouText: config.thankYouText,
    }
  }
  if (!config.enabled) {
    throw new DomainError(config.unavailableText, 403)
  }

  const idempotencyKey = blankToNull(input.idempotencyKey) || randomUUID()
  const existing = await loadSubmission(db, idempotencyKey)
  if (existing) {
    return {
      ok: true as const,
      replay: true,
      ignored: false,
      thankYouText: config.thankYouText,
    }
  }

  const values: Partial<Record<IntakeFieldId, string>> = {}
  for (const [key, value] of Object.entries(input.values)) {
    if (isIntakeFieldId(key)) {
      values[key] = value
    }
  }
  for (const field of config.fields) {
    const provided = blankToNull(values[field.id])
    if (!field.visible) {
      continue
    }
    if (field.required && !provided) {
      throw new DomainError(`${field.label} is required.`)
    }
  }

  const firstName = blankToNull(values.firstName)
  const lastName = blankToNull(values.lastName)
  const email = blankToNull(values.email)
  if (!firstName || !lastName || !email) {
    throw new DomainError('A valid inquiry needs a first name, last name, and email.')
  }

  let sourceId: number
  let campaignId: number | null = null
  let capturedTrackingLinkId: number | null = null
  let capturedTrackingLinkLabel: string | null = null
  let sourceName: string
  let campaignName: string | null = null
  if (blankToNull(input.token)) {
    const link = await resolveActiveTrackingLink(db, input.token!)
    const source = await getSource(db, link.sourceId)
    const campaign = await getCampaign(db, link.campaignId)
    sourceId = source.id
    campaignId = campaign.id
    capturedTrackingLinkId = link.id
    capturedTrackingLinkLabel = link.label
    sourceName = source.name
    campaignName = campaign.name
  } else {
    const organic = await websiteOrganicSource(db)
    sourceId = organic.id
    sourceName = organic.name
  }

  const capturedAt = now()
  const duplicate = await findPossibleDuplicate(db, normalizeEmail(email), normalizePhone(values.phone))
  const lead = await createLead(db, {
    displayName: `${firstName} ${lastName}`.trim(),
    email,
    phone: values.phone,
    intakeCompanyName: values.companyName,
    sourceId,
    campaignId,
  })
  await db.update(salesLeads).set({
    capturedSourceId: sourceId,
    capturedCampaignId: campaignId,
    capturedTrackingLinkId,
    capturedAt,
    capturedSourceName: sourceName,
    capturedCampaignName: campaignName,
    capturedTrackingLinkLabel,
    sourceName,
    campaignName,
    possibleDuplicateLeadId: duplicate?.id ?? null,
    updatedAt: capturedAt,
  }).where(eq(salesLeads.id, lead.id))

  const history: string[] = []
  if (capturedTrackingLinkLabel) {
    history.push(`${TRACKED_INTAKE_PREFIX}“${capturedTrackingLinkLabel}”.`)
  } else {
    history.push(UNTRACKED_INTAKE_NOTE)
  }
  if (blankToNull(values.message)) {
    history.push(values.message!.trim())
  }
  if (duplicate) {
    history.push(`Possible duplicate of Lead #${duplicate.id} (${duplicate.displayName}).`)
    await db.insert(salesNotes).values({
      recordKind: 'lead',
      recordId: duplicate.id,
      body: `Possible duplicate public inquiry created Lead #${lead.id} (${lead.displayName}).`,
      authorUserId: null,
      createdAt: now(),
    })
  }
  for (const body of history) {
    await db.insert(salesNotes).values({
      recordKind: 'lead',
      recordId: lead.id,
      body,
      authorUserId: null,
      createdAt: now(),
    })
  }

  try {
    await db.insert(salesPublicSubmissions).values({
      idempotencyKey,
      leadId: lead.id,
      createdAt: now(),
    })
  } catch {
    const raced = await loadSubmission(db, idempotencyKey)
    if (raced) {
      return {
        ok: true as const,
        replay: true,
        ignored: false,
        thankYouText: config.thankYouText,
      }
    }
    throw new DomainError('Could not save that inquiry.')
  }

  return {
    ok: true as const,
    replay: false,
    ignored: false,
    thankYouText: config.thankYouText,
  }
}

export async function publicTrackingPayload(db: Database, token: string) {
  const config = await readPublicIntakeConfig(db)
  const link = await recordTrackingClick(db, token)
  return {
    token: link.token,
    intake: publicIntakePresentation(config),
  }
}

export const LEAD_INTAKE_KEY_HEADER = 'x-intake-key'

/** Fail closed: an unset/blank server key or a missing/wrong presented key never matches. */
export function intakeKeyMatches(presented: string | null | undefined, expected = process.env.LEAD_INTAKE_KEY) {
  const want = expected?.trim()
  if (!want || !presented) {
    return false
  }
  const a = createHash('sha256').update(presented).digest()
  const b = createHash('sha256').update(want).digest()
  return timingSafeEqual(a, b)
}

export const LEAD_IDEMPOTENCY_HEADER = 'idempotency-key'
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~%-]{1,128}$/

export function validIdempotencyKey(value: string | null | undefined) {
  return !value || IDEMPOTENCY_KEY_PATTERN.test(value)
}

/**
 * With an Idempotency-Key, a retry of the same payload returns the original lead id and creates nothing.
 * The same key with a different payload is rejected. The payload hash rides in the stored key.
 */
export function submitKeyedLead(db: Database, input: {
  name?: string | null
  email?: string | null
  phone?: string | null
  message?: string | null
  source?: string | null
} & LeadJobDetails, requestKey?: string | null) {
  if (!requestKey) {
    return submitKeyedLeadUnserialized(db, input, requestKey)
  }
  // Serialize same-key requests in this process so concurrent retries replay one lead.
  const turn = keyedLeadQueues.get(requestKey) ?? Promise.resolve()
  const run = turn.then(() => submitKeyedLeadUnserialized(db, input, requestKey))
  const tail = run.then(() => undefined, () => undefined)
  keyedLeadQueues.set(requestKey, tail)
  void tail.then(() => {
    if (keyedLeadQueues.get(requestKey) === tail) {
      keyedLeadQueues.delete(requestKey)
    }
  })
  return run
}

const keyedLeadQueues = new Map<string, Promise<void>>()

/** Optional job details a website form sends as separate fields. */
export interface LeadJobDetails {
  service?: string | null
  address?: string | null
  zip?: string | null
  timeline?: string | null
}

/** The lead columns for the job details sent, or null when none were. */
export function jobDetailsFrom(input: LeadJobDetails) {
  const job = {
    jobService: blankToNull(input.service),
    jobAddress: blankToNull(input.address),
    jobZip: blankToNull(input.zip),
    jobTimeline: blankToNull(input.timeline),
  }
  return Object.values(job).some(value => value !== null) ? job : null
}

/** Payload parts for the idempotency hash. Job fields join only when sent, so older keys still match. */
function fingerprintParts(input: Parameters<typeof submitKeyedLead>[1]) {
  const parts = [input.name ?? '', input.email ?? '', input.phone ?? '', input.message ?? '', input.source ?? '']
  return jobDetailsFrom(input)
    ? [...parts, input.service ?? '', input.address ?? '', input.zip ?? '', input.timeline ?? '']
    : parts
}

const WEBSITE_INQUIRY_PREFIX = 'Website inquiry: '
const TRACKED_INTAKE_PREFIX = 'Submitted via tracking link '
const UNTRACKED_INTAKE_NOTE = 'Submitted via untracked public intake (Website / Organic).'

/** What the visitor wrote, read from the notes intake stored. Null when there is no website message. */
export async function leadWebsiteMessage(db: Database, leadId: number) {
  const [first, second, third] = await db.select({ body: salesNotes.body }).from(salesNotes)
    .where(and(eq(salesNotes.recordKind, 'lead'), eq(salesNotes.recordId, leadId), isNull(salesNotes.authorUserId)))
    .orderBy(asc(salesNotes.id))
    .limit(3)
  if (first?.body.startsWith(WEBSITE_INQUIRY_PREFIX)) {
    return blankToNull(first.body.slice(WEBSITE_INQUIRY_PREFIX.length))
  }
  // The public form stores the message as its own note, right after "Submitted via …".
  const publicForm = first?.body === UNTRACKED_INTAKE_NOTE || first?.body.startsWith(TRACKED_INTAKE_PREFIX)
  if (!publicForm || !second) {
    return null
  }
  // With no message, a duplicate note comes next. Visitors can type anything, so match those
  // notes against the stored duplicate links instead of trusting the wording alone.
  const [lead] = await db.select({ duplicateOf: salesLeads.possibleDuplicateLeadId }).from(salesLeads)
    .where(eq(salesLeads.id, leadId))
    .limit(1)
  const isOwnDuplicateNote = (body?: string) =>
    Boolean(lead?.duplicateOf && body?.startsWith(`Possible duplicate of Lead #${lead.duplicateOf} (`))
  if (isOwnDuplicateNote(second.body)) {
    // Intake writes this note once, after the message. Two in a row means the first is the visitor's.
    return isOwnDuplicateNote(third?.body) ? blankToNull(second.body) : null
  }
  const laterLeadId = /^Possible duplicate public inquiry created Lead #(\d+) \(/.exec(second.body)?.[1]
  if (laterLeadId) {
    const [later] = await db.select({ id: salesLeads.id }).from(salesLeads)
      .where(and(eq(salesLeads.id, Number(laterLeadId)), eq(salesLeads.possibleDuplicateLeadId, leadId)))
      .limit(1)
    if (later) {
      return null
    }
  }
  return blankToNull(second.body)
}

/** What the customer asked for, read from an opportunity's source lead. Null without a source lead. */
export async function sourceLeadRequest(db: Database, sourceLeadId: number | null) {
  if (sourceLeadId == null) {
    return null
  }
  const [lead] = await db.select({
    id: salesLeads.id,
    jobService: salesLeads.jobService,
    jobAddress: salesLeads.jobAddress,
    jobZip: salesLeads.jobZip,
    jobTimeline: salesLeads.jobTimeline,
  }).from(salesLeads).where(eq(salesLeads.id, sourceLeadId)).limit(1)
  return lead ? { ...lead, websiteMessage: await leadWebsiteMessage(db, lead.id) } : null
}

async function submitKeyedLeadUnserialized(db: Database, input: {
  name?: string | null
  email?: string | null
  phone?: string | null
  message?: string | null
  source?: string | null
} & LeadJobDetails, requestKey?: string | null) {
  let storedKey: string | null = null
  if (requestKey) {
    if (!IDEMPOTENCY_KEY_PATTERN.test(requestKey)) {
      throw new DomainError('That idempotency key is not valid.')
    }
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(fingerprintParts(input)))
      .digest('hex')
    const keyPrefix = `website:${requestKey}:`
    storedKey = `${keyPrefix}${fingerprint}`
    const [previous] = await db.select().from(salesPublicSubmissions)
      .where(sql`substr(${salesPublicSubmissions.idempotencyKey}, 1, ${keyPrefix.length}) = ${keyPrefix}`)
      .limit(1)
    if (previous) {
      if (previous.idempotencyKey !== storedKey) {
        throw new DomainError('That idempotency key was already used for a different submission.')
      }
      return { ok: true as const, id: previous.leadId, replay: true, screening: null as LeadScreeningTier | null }
    }
  }
  const organic = await websiteOrganicSource(db)
  const duplicate = await findPossibleDuplicate(db, normalizeEmail(input.email), normalizePhone(input.phone))
  const lead = await createLead(db, {
    displayName: input.name ?? '',
    email: input.email ?? undefined,
    phone: input.phone ?? undefined,
    sourceId: organic.id,
    sourceDetail: blankToNull(input.source) ?? 'website',
  })
  const job = jobDetailsFrom(input)
  if (job) {
    await db.update(salesLeads).set(job).where(eq(salesLeads.id, lead.id))
  }
  if (duplicate) {
    await db.update(salesLeads).set({
      possibleDuplicateLeadId: duplicate.id,
      updatedAt: now(),
    }).where(eq(salesLeads.id, lead.id))
  }
  const message = blankToNull(input.message)
  await db.insert(salesNotes).values({
    recordKind: 'lead',
    recordId: lead.id,
    body: message ? `${WEBSITE_INQUIRY_PREFIX}${message}` : 'Submitted via keyed website lead intake.',
    authorUserId: null,
    createdAt: now(),
  })
  if (duplicate) {
    await db.insert(salesNotes).values({
      recordKind: 'lead',
      recordId: lead.id,
      body: `Possible duplicate of Lead #${duplicate.id} (${duplicate.displayName}).`,
      authorUserId: null,
      createdAt: now(),
    })
    await db.insert(salesNotes).values({
      recordKind: 'lead',
      recordId: duplicate.id,
      body: `Possible duplicate website inquiry created Lead #${lead.id} (${lead.displayName}).`,
      authorUserId: null,
      createdAt: now(),
    })
  }
  if (storedKey) {
    await db.insert(salesPublicSubmissions).values({ idempotencyKey: storedKey, leadId: lead.id, createdAt: now() })
  }
  const screening = await applyIntakeScreening(db, lead.id, input)
  return { ok: true as const, id: lead.id, replay: false, screening: screening.tier }
}

/** Note for a lead that screening kept out of the immediate email. */
export async function recordScreenedNotifySkip(db: Database, leadId: number, tier: Exclude<LeadScreeningTier, 'real'>) {
  const body = tier === 'suspicious'
    ? 'Email notification: not sent now, because the lead was screened as Suspicious. It goes out in the next daily digest.'
    : 'Email notification: not sent, because the lead was screened as Spam.'
  await db.insert(salesNotes).values({ recordKind: 'lead', recordId: leadId, body, authorUserId: null, createdAt: now() })
}

/** Writes the lead-notification outcome as a staff-visible note. Provider acceptance is not delivery. */
export async function recordLeadNotifyOutcome(db: Database, leadId: number, result: { sent: boolean, reason?: string }) {
  const body = result.sent
    ? 'Email notification: accepted by the email provider (not a delivery confirmation).'
    : result.reason === 'not_configured'
      ? 'Email notification: not sent, because email notifications are not configured.'
      : `Email notification: failed (${result.reason ?? 'error'}). The lead was saved.`
  await db.insert(salesNotes).values({ recordKind: 'lead', recordId: leadId, body, authorUserId: null, createdAt: now() })
}
