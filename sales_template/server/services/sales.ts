import { and, desc, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import { DomainError } from '@crm/core/server/services/errors'
import type { Database } from '../database'
import {
  salesAccounts,
  salesActivities,
  salesContacts,
  salesLeads,
  salesNotes,
  salesOpportunities,
  users,
} from '../database/schema'
import {
  activityOutcomeRequired,
  isActivityOutcome,
  isActivityStatus,
  isActivityType,
  isLeadStage,
  isLossReason,
  isNoteRecordKind,
  isOpportunityStage,
  leadCallResultLabel,
  leadStageLabel,
  splitDisplayName,
  type ActivityOutcome,
  type ActivityStatus,
  type ActivityType,
  type LeadStage,
  type LossReason,
  type NoteRecordKind,
  type OpportunityStage,
} from '../../shared/utils/pipeline'
import { activityQueueBucket, type ActivityQueueBucket } from '../../shared/utils/queue'
import { isCompanyLifecycle, type CompanyLifecycle } from '../../shared/utils/catalog'
import { utcNowMs } from '../../shared/utils/time'
import {
  formatAttributionChange,
  resolveAttributionInput,
  type AttributionSnapshot,
} from './acquisition'
import { addOpportunityLine, listOpportunityLines } from './commercial'

function now() {
  return new Date(utcNowMs())
}

/** Writers already inside a Sales transaction, so a nested call reuses that writer. */
const writersInTransaction = new WeakSet<object>()

async function withSalesTransaction<T>(db: Database, fn: (writer: Database) => Promise<T>): Promise<T> {
  if (writersInTransaction.has(db)) {
    return fn(db)
  }
  return db.transaction(async (tx) => {
    const writer = tx as unknown as Database
    writersInTransaction.add(writer)
    try {
      return await fn(writer)
    } finally {
      writersInTransaction.delete(writer)
    }
  })
}

function blankToNull(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

async function requireAccount(db: Database, accountId: number) {
  const [row] = await db.select().from(salesAccounts).where(eq(salesAccounts.id, accountId)).limit(1)
  if (!row) {
    throw new DomainError('Company not found.', 404)
  }
  return row
}

async function requireContact(db: Database, contactId: number) {
  const [row] = await db.select().from(salesContacts).where(eq(salesContacts.id, contactId)).limit(1)
  if (!row) {
    throw new DomainError('Contact not found.', 404)
  }
  return row
}

async function requireOwner(db: Database, userId: number) {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!row || !row.active) {
    throw new DomainError('Owner not found.', 400)
  }
  return row
}

export async function listAssignees(db: Database) {
  const rows = await db.select({
    id: users.id,
    displayName: users.displayName,
    username: users.username,
    role: users.role,
    active: users.active,
  }).from(users).orderBy(users.displayName)
  return rows.filter(row => row.active)
}

export async function listCompanies(db: Database, filters: { search?: string, active?: boolean, lifecycle?: string } = {}) {
  const rows = await db.select().from(salesAccounts).orderBy(salesAccounts.name)
  return rows.filter((row) => {
    if (filters.active != null && row.active !== filters.active) {
      return false
    }
    if (filters.lifecycle && row.lifecycle !== filters.lifecycle) {
      return false
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      if (!row.name.toLowerCase().includes(q)) {
        return false
      }
    }
    return true
  })
}

export async function getCompany(db: Database, id: number) {
  return requireAccount(db, id)
}

export async function createCompany(db: Database, input: {
  name: string
  notes?: string
  website?: string
  phone?: string
  city?: string
  state?: string
  active?: boolean
  lifecycle?: CompanyLifecycle
  doNotContact?: boolean
}) {
  const lifecycle = input.lifecycle ?? 'prospect'
  if (!isCompanyLifecycle(lifecycle)) {
    throw new DomainError('Unknown company lifecycle.')
  }
  const createdAt = now()
  await db.insert(salesAccounts).values({
    name: input.name.trim(),
    notes: blankToNull(input.notes),
    website: blankToNull(input.website),
    phone: blankToNull(input.phone),
    city: blankToNull(input.city),
    state: blankToNull(input.state),
    active: input.active ?? true,
    lifecycle,
    doNotContact: input.doNotContact ?? false,
    createdAt,
    updatedAt: createdAt,
  })
  const [created] = await db.select().from(salesAccounts)
    .where(and(eq(salesAccounts.name, input.name.trim()), eq(salesAccounts.createdAt, createdAt)))
    .orderBy(desc(salesAccounts.id))
    .limit(1)
  return created!
}

export async function updateCompany(db: Database, id: number, input: {
  name?: string
  notes?: string | null
  website?: string | null
  phone?: string | null
  city?: string | null
  state?: string | null
  active?: boolean
  lifecycle?: CompanyLifecycle
  doNotContact?: boolean
}) {
  await requireAccount(db, id)
  const patch: Partial<typeof salesAccounts.$inferInsert> = { updatedAt: now() }
  if (input.name !== undefined) {
    patch.name = input.name.trim()
  }
  if (input.notes !== undefined) {
    patch.notes = blankToNull(input.notes)
  }
  if (input.website !== undefined) {
    patch.website = blankToNull(input.website)
  }
  if (input.phone !== undefined) {
    patch.phone = blankToNull(input.phone)
  }
  if (input.city !== undefined) {
    patch.city = blankToNull(input.city)
  }
  if (input.state !== undefined) {
    patch.state = blankToNull(input.state)
  }
  if (input.active !== undefined) {
    patch.active = input.active
  }
  if (input.doNotContact !== undefined) {
    patch.doNotContact = input.doNotContact
  }
  if (input.lifecycle !== undefined) {
    if (!isCompanyLifecycle(input.lifecycle)) {
      throw new DomainError('Unknown company lifecycle.')
    }
    patch.lifecycle = input.lifecycle
  }
  await db.update(salesAccounts).set(patch).where(eq(salesAccounts.id, id))
  return requireAccount(db, id)
}

export async function listContacts(db: Database, filters: { search?: string, accountId?: number } = {}) {
  const rows = await db.select().from(salesContacts).orderBy(salesContacts.lastName, salesContacts.firstName)
  return rows.filter((row) => {
    if (filters.accountId != null && row.accountId !== filters.accountId) {
      return false
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const hay = `${row.firstName} ${row.lastName} ${row.email ?? ''} ${row.phone ?? ''}`.toLowerCase()
      if (!hay.includes(q)) {
        return false
      }
    }
    return true
  })
}

export async function getContact(db: Database, id: number) {
  return requireContact(db, id)
}

export async function createContact(db: Database, input: {
  accountId: number
  firstName: string
  lastName: string
  email?: string
  phone?: string
  title?: string
}) {
  await requireAccount(db, input.accountId)
  const createdAt = now()
  await db.insert(salesContacts).values({
    accountId: input.accountId,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: blankToNull(input.email),
    phone: blankToNull(input.phone),
    title: blankToNull(input.title),
    createdAt,
    updatedAt: createdAt,
  })
  const [created] = await db.select().from(salesContacts)
    .where(and(eq(salesContacts.accountId, input.accountId), eq(salesContacts.createdAt, createdAt)))
    .orderBy(desc(salesContacts.id))
    .limit(1)
  return created!
}

export async function updateContact(db: Database, id: number, input: {
  accountId?: number
  firstName?: string
  lastName?: string
  email?: string | null
  phone?: string | null
  title?: string | null
}) {
  await requireContact(db, id)
  if (input.accountId != null) {
    await requireAccount(db, input.accountId)
  }
  const patch: Partial<typeof salesContacts.$inferInsert> = { updatedAt: now() }
  if (input.accountId !== undefined) {
    patch.accountId = input.accountId
  }
  if (input.firstName !== undefined) {
    patch.firstName = input.firstName.trim()
  }
  if (input.lastName !== undefined) {
    patch.lastName = input.lastName.trim()
  }
  if (input.email !== undefined) {
    patch.email = blankToNull(input.email)
  }
  if (input.phone !== undefined) {
    patch.phone = blankToNull(input.phone)
  }
  if (input.title !== undefined) {
    patch.title = blankToNull(input.title)
  }
  await db.update(salesContacts).set(patch).where(eq(salesContacts.id, id))
  return requireContact(db, id)
}

function assertLeadIdentity(input: {
  displayName?: string | null
  email?: string | null
  phone?: string | null
  reachabilityNote?: string | null
}) {
  const displayName = input.displayName?.trim()
  if (!displayName) {
    throw new DomainError('A Lead needs a display name.')
  }
  if (!blankToNull(input.email) && !blankToNull(input.phone) && !blankToNull(input.reachabilityNote)) {
    throw new DomainError('A Lead needs a phone, email, or reachability note.')
  }
  return displayName
}

function capturedFromResolved(resolved: Awaited<ReturnType<typeof resolveAttributionInput>>, capturedAt: Date): AttributionSnapshot {
  return {
    sourceId: resolved.sourceId,
    campaignId: resolved.campaignId,
    sourceDetail: resolved.sourceDetail,
    sourceName: resolved.sourceName,
    campaignName: resolved.campaignName,
    capturedSourceId: resolved.sourceId,
    capturedCampaignId: resolved.campaignId,
    capturedTrackingLinkId: null,
    capturedAt,
    capturedSourceName: resolved.sourceName,
    capturedCampaignName: resolved.campaignName,
    capturedTrackingLinkLabel: null,
  }
}

function attributionFieldsFromLead(lead: typeof salesLeads.$inferSelect): AttributionSnapshot {
  return {
    sourceId: lead.sourceId,
    campaignId: lead.campaignId,
    sourceDetail: lead.sourceDetail,
    sourceName: lead.sourceName,
    campaignName: lead.campaignName,
    capturedSourceId: lead.capturedSourceId,
    capturedCampaignId: lead.capturedCampaignId,
    capturedTrackingLinkId: lead.capturedTrackingLinkId,
    capturedAt: lead.capturedAt,
    capturedSourceName: lead.capturedSourceName,
    capturedCampaignName: lead.capturedCampaignName,
    capturedTrackingLinkLabel: lead.capturedTrackingLinkLabel,
  }
}

async function writeAttributionHistory(
  db: Database,
  recordKind: NoteRecordKind,
  recordId: number,
  from: { sourceName: string | null, campaignName: string | null, sourceDetail: string | null },
  to: { sourceName: string | null, campaignName: string | null, sourceDetail: string | null },
  authorUserId: number | null,
) {
  if (
    from.sourceName === to.sourceName
    && from.campaignName === to.campaignName
    && from.sourceDetail === to.sourceDetail
  ) {
    return
  }
  await db.insert(salesNotes).values({
    recordKind,
    recordId,
    body: formatAttributionChange(from, to),
    authorUserId,
    createdAt: now(),
  })
}

export const DELETED_LEAD_FILTERS = ['hide', 'only', 'include'] as const
export type DeletedLeadFilter = typeof DELETED_LEAD_FILTERS[number]

export const DELETED_LEAD_MESSAGE = 'This lead is deleted. Restore it before changing it.'

export function leadIsDeleted(lead: { deletedAt?: Date | number | null }) {
  return lead.deletedAt != null
}

export async function assertLeadNotDeleted(db: Database, id: number) {
  const lead = await getLead(db, id)
  if (leadIsDeleted(lead)) {
    throw new DomainError(DELETED_LEAD_MESSAGE)
  }
  return lead
}

export async function listLeads(db: Database, filters: {
  search?: string
  stage?: string
  ownerUserId?: number
  mine?: number
  /** A tier, 'visible' (everything except spam), or omitted / 'all' for every lead. */
  screening?: string
  /** hide (default), only deleted, or include both. Applied in the database query. */
  deleted?: DeletedLeadFilter
} = {}) {
  const deleted = filters.deleted ?? 'hide'
  const deletedWhere = deleted === 'only'
    ? isNotNull(salesLeads.deletedAt)
    : deleted === 'include'
      ? undefined
      : isNull(salesLeads.deletedAt)
  const rows = deletedWhere
    ? await db.select().from(salesLeads).where(deletedWhere).orderBy(desc(salesLeads.updatedAt))
    : await db.select().from(salesLeads).orderBy(desc(salesLeads.updatedAt))
  return rows.filter((row) => {
    if (filters.stage && row.stage !== filters.stage) {
      return false
    }
    if (filters.screening === 'visible' ? row.screening === 'spam' : filters.screening && filters.screening !== 'all' && row.screening !== filters.screening) {
      return false
    }
    const owner = filters.mine ?? filters.ownerUserId
    if (owner != null && row.ownerUserId !== owner) {
      return false
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      const hay = `${row.displayName} ${row.email ?? ''} ${row.phone ?? ''}`.toLowerCase()
      if (!hay.includes(q)) {
        return false
      }
    }
    return true
  })
}

export const WAITING_NEW_LEADS_LIMIT = 5

function createdAtMs(value: Date | number | null | undefined) {
  if (value == null) {
    return 0
  }
  return value instanceof Date ? value.getTime() : value
}

/** What a waiting lead asked about: job service, else the website message. */
export function leadAskedAbout(lead: { jobService?: string | null }, notes: Array<{ body: string }>) {
  const service = lead.jobService?.trim()
  if (service) {
    return service
  }
  for (const note of notes) {
    const body = note.body.trim()
    if (body.startsWith('Website inquiry: ')) {
      const asked = body.slice('Website inquiry: '.length).split('\n')[0]?.trim()
      if (asked) {
        return asked.slice(0, 140)
      }
    }
    if (body.startsWith('Submitted via ') || body.startsWith('Screened as ') || body.startsWith('Email notification:')) {
      continue
    }
    if (body) {
      return body.split('\n')[0]!.trim().slice(0, 140)
    }
  }
  return 'Asked to be contacted'
}

/**
 * Stage New, screened Real, oldest first. Suspicious and spam stay out, so this
 * matches `/leads?stage=new&screening=real`.
 */
export async function listWaitingNewLeads(db: Database, limit = WAITING_NEW_LEADS_LIMIT) {
  const rows = (await db.select().from(salesLeads))
    .filter(row => row.stage === 'new' && row.screening === 'real' && !leadIsDeleted(row))
    .sort((left, right) => createdAtMs(left.createdAt) - createdAtMs(right.createdAt) || left.id - right.id)
  const shown = rows.slice(0, limit)
  const notes = shown.length ? await db.select().from(salesNotes) : []
  return {
    total: rows.length,
    items: shown.map((row) => {
      const leadNotes = notes
        .filter(note => note.recordKind === 'lead' && note.recordId === row.id)
        .sort((left, right) => createdAtMs(left.createdAt) - createdAtMs(right.createdAt) || left.id - right.id)
      return {
        id: row.id,
        displayName: row.displayName,
        askedAbout: leadAskedAbout(row, leadNotes),
        createdAt: row.createdAt,
        phone: row.phone,
      }
    }),
  }
}

export async function getLead(db: Database, id: number) {
  const [row] = await db.select().from(salesLeads).where(eq(salesLeads.id, id)).limit(1)
  if (!row) {
    throw new DomainError('Lead not found.', 404)
  }
  return row
}

/** Lead plus the name of the person who deleted it, for the lead page. */
export async function getLeadDetail(db: Database, id: number) {
  const lead = await getLead(db, id)
  let deletedByName: string | null = null
  if (lead.deletedByUserId) {
    const [user] = await db.select({ displayName: users.displayName }).from(users)
      .where(eq(users.id, lead.deletedByUserId))
      .limit(1)
    deletedByName = user?.displayName ?? null
  }
  return { ...lead, deletedByName }
}

export async function createLead(db: Database, input: {
  displayName: string
  email?: string
  phone?: string
  reachabilityNote?: string
  accountId?: number
  ownerUserId?: number | null
  stage?: Exclude<LeadStage, 'converted'>
  sourceId?: number | null
  campaignId?: number | null
  sourceDetail?: string | null
  intakeCompanyName?: string | null
}) {
  const displayName = assertLeadIdentity(input)
  if (input.ownerUserId) {
    await requireOwner(db, input.ownerUserId)
  }
  if (input.accountId) {
    await requireAccount(db, input.accountId)
  }
  const stage = input.stage ?? 'new'
  if (!isLeadStage(stage)) {
    throw new DomainError('Unknown Lead stage.')
  }
  const createdAt = now()
  const resolved = await resolveAttributionInput(db, {
    sourceId: input.sourceId,
    campaignId: input.campaignId,
    sourceDetail: input.sourceDetail,
  })
  const captured = resolved.sourceId || resolved.campaignId
    ? capturedFromResolved(resolved, createdAt)
    : {
        sourceId: null,
        campaignId: null,
        sourceDetail: null,
        sourceName: null,
        campaignName: null,
        capturedSourceId: null,
        capturedCampaignId: null,
        capturedTrackingLinkId: null,
        capturedAt: null,
        capturedSourceName: null,
        capturedCampaignName: null,
        capturedTrackingLinkLabel: null,
      }
  await db.insert(salesLeads).values({
    displayName,
    email: blankToNull(input.email),
    phone: blankToNull(input.phone),
    reachabilityNote: blankToNull(input.reachabilityNote),
    accountId: input.accountId ?? null,
    stage,
    ownerUserId: input.ownerUserId ?? null,
    intakeCompanyName: blankToNull(input.intakeCompanyName),
    ...captured,
    createdAt,
    updatedAt: createdAt,
  })
  const [created] = await db.select().from(salesLeads)
    .where(and(eq(salesLeads.displayName, displayName), eq(salesLeads.createdAt, createdAt)))
    .orderBy(desc(salesLeads.id))
    .limit(1)
  return created!
}

export async function updateLead(db: Database, id: number, input: {
  displayName?: string
  email?: string | null
  phone?: string | null
  reachabilityNote?: string | null
  accountId?: number | null
  ownerUserId?: number | null
  stage?: Exclude<LeadStage, 'converted'>
  sourceId?: number | null
  campaignId?: number | null
  sourceDetail?: string | null
  intakeCompanyName?: string | null
}, actorUserId?: number) {
  const current = await getLead(db, id)
  if (leadIsDeleted(current)) {
    throw new DomainError(DELETED_LEAD_MESSAGE)
  }
  if (current.stage === 'converted' && input.stage) {
    throw new DomainError('Converted Leads stay Converted. They remain visible as history.')
  }
  if (input.ownerUserId != null) {
    await requireOwner(db, input.ownerUserId)
  }
  if (input.accountId) {
    await requireAccount(db, input.accountId)
  }
  const next = {
    displayName: input.displayName ?? current.displayName,
    email: input.email === undefined ? current.email : blankToNull(input.email),
    phone: input.phone === undefined ? current.phone : blankToNull(input.phone),
    reachabilityNote: input.reachabilityNote === undefined ? current.reachabilityNote : blankToNull(input.reachabilityNote),
  }
  assertLeadIdentity(next)
  const patch: Partial<typeof salesLeads.$inferInsert> = { updatedAt: now() }
  if (input.displayName !== undefined) {
    patch.displayName = input.displayName.trim()
  }
  if (input.email !== undefined) {
    patch.email = blankToNull(input.email)
  }
  if (input.phone !== undefined) {
    patch.phone = blankToNull(input.phone)
  }
  if (input.reachabilityNote !== undefined) {
    patch.reachabilityNote = blankToNull(input.reachabilityNote)
  }
  if (input.accountId !== undefined) {
    patch.accountId = input.accountId
  }
  if (input.ownerUserId !== undefined) {
    patch.ownerUserId = input.ownerUserId
  }
  if (input.stage !== undefined) {
    patch.stage = input.stage
  }
  if (input.intakeCompanyName !== undefined) {
    patch.intakeCompanyName = blankToNull(input.intakeCompanyName)
  }
  if (input.sourceId !== undefined || input.campaignId !== undefined || input.sourceDetail !== undefined) {
    const resolved = await resolveAttributionInput(db, {
      sourceId: input.sourceId === undefined ? current.sourceId : input.sourceId,
      campaignId: input.campaignId === undefined ? current.campaignId : input.campaignId,
      sourceDetail: input.sourceDetail === undefined ? current.sourceDetail : input.sourceDetail,
    })
    patch.sourceId = resolved.sourceId
    patch.campaignId = resolved.campaignId
    patch.sourceDetail = resolved.sourceDetail
    patch.sourceName = resolved.sourceName
    patch.campaignName = resolved.campaignName
    if (!current.capturedAt && !current.capturedSourceId) {
      patch.capturedSourceId = resolved.sourceId
      patch.capturedCampaignId = resolved.campaignId
      patch.capturedAt = now()
      patch.capturedSourceName = resolved.sourceName
      patch.capturedCampaignName = resolved.campaignName
    }
    await writeAttributionHistory(db, 'lead', id, current, resolved, actorUserId ?? null)
    if (current.convertedOpportunityId) {
      await db.update(salesOpportunities).set({
        sourceId: resolved.sourceId,
        campaignId: resolved.campaignId,
        sourceDetail: resolved.sourceDetail,
        sourceName: resolved.sourceName,
        campaignName: resolved.campaignName,
        updatedAt: now(),
      }).where(eq(salesOpportunities.id, current.convertedOpportunityId))
      await writeAttributionHistory(db, 'opportunity', current.convertedOpportunityId, current, resolved, actorUserId ?? null)
    }
  }
  await db.update(salesLeads).set(patch).where(eq(salesLeads.id, id))
  return getLead(db, id)
}

export async function convertLead(db: Database, id: number, actorUserId: number) {
  return withSalesTransaction(db, async (writer) => {
    const lead = await getLead(writer, id)
    if (leadIsDeleted(lead)) {
      throw new DomainError(DELETED_LEAD_MESSAGE)
    }
    if (lead.stage === 'converted') {
      throw new DomainError('This Lead is already converted.')
    }
    await requireOwner(writer, actorUserId)
    const ownerUserId = lead.ownerUserId ?? actorUserId

    let account = lead.accountId ? await requireAccount(writer, lead.accountId) : null
    if (!account) {
      account = await createCompany(writer, { name: lead.intakeCompanyName?.trim() || lead.displayName })
    }

    let contact = null
    if (lead.email) {
      const matches = await listContacts(writer, { accountId: account.id })
      contact = matches.find(row => row.email && row.email.toLowerCase() === lead.email!.toLowerCase()) ?? null
    }
    if (!contact) {
      const names = splitDisplayName(lead.displayName)
      contact = await createContact(writer, {
        accountId: account.id,
        firstName: names.firstName,
        lastName: names.lastName,
        email: lead.email ?? undefined,
        phone: lead.phone ?? undefined,
      })
    }

    const opportunity = await createOpportunity(writer, {
      accountId: account.id,
      primaryContactId: contact.id,
      name: lead.displayName,
      ownerUserId,
      sourceLeadId: lead.id,
      ...attributionFieldsFromLead(lead),
    })

    const convertedAt = now()
    const [marked] = await writer.update(salesLeads).set({
      stage: 'converted',
      convertedAt,
      convertedAccountId: account.id,
      convertedContactId: contact.id,
      convertedOpportunityId: opportunity.id,
      accountId: account.id,
      updatedAt: convertedAt,
    }).where(and(
      eq(salesLeads.id, id),
      isNull(salesLeads.deletedAt),
      ne(salesLeads.stage, 'converted'),
    )).returning({ id: salesLeads.id })
    if (!marked) {
      const current = await getLead(writer, id)
      if (leadIsDeleted(current)) {
        throw new DomainError(DELETED_LEAD_MESSAGE)
      }
      throw new DomainError('This Lead is already converted.')
    }

    // Open work goes with the opportunity. leadId stays, so the lead still lists it. Work that
    // already belongs to another opportunity is left there.
    const moved = await writer.update(salesActivities).set({
      opportunityId: opportunity.id,
      accountId: account.id,
      updatedAt: convertedAt,
    }).where(and(
      eq(salesActivities.leadId, id),
      eq(salesActivities.status, 'open'),
      isNull(salesActivities.opportunityId),
    )).returning({ description: salesActivities.description })
    if (moved.length) {
      await writeLeadHistory(
        writer,
        id,
        `Moved to the opportunity when converted: ${moved.map(row => row.description).join('; ')}`,
        actorUserId,
        convertedAt,
      )
    }

    return {
      lead: await getLead(writer, id),
      company: account,
      contact,
      opportunity,
    }
  })
}

async function actorDisplayName(db: Database, userId: number) {
  const user = await requireOwner(db, userId)
  return user.displayName
}

async function writeLeadHistory(db: Database, leadId: number, body: string, authorUserId: number, at: Date) {
  await db.insert(salesNotes).values({
    recordKind: 'lead',
    recordId: leadId,
    body,
    authorUserId,
    createdAt: at,
  })
}

/**
 * Marks a lead deleted. The row, its notes and its activities stay.
 * A second delete changes nothing. A converted lead cannot be deleted.
 * The marker and the history line are saved together.
 */
export async function deleteLead(db: Database, id: number, actorUserId: number) {
  return withSalesTransaction(db, async (writer) => {
    const lead = await getLead(writer, id)
    if (lead.stage === 'converted') {
      throw new DomainError('This lead became an opportunity and cannot be deleted.')
    }
    if (leadIsDeleted(lead)) {
      return getLeadDetail(writer, id)
    }
    const actorName = await actorDisplayName(writer, actorUserId)
    const at = now()
    const [marked] = await writer.update(salesLeads).set({
      deletedAt: at,
      deletedByUserId: actorUserId,
      updatedAt: at,
    }).where(and(
      eq(salesLeads.id, id),
      isNull(salesLeads.deletedAt),
      ne(salesLeads.stage, 'converted'),
    )).returning({ id: salesLeads.id })
    if (!marked) {
      const current = await getLead(writer, id)
      if (current.stage === 'converted') {
        throw new DomainError('This lead became an opportunity and cannot be deleted.')
      }
      return getLeadDetail(writer, id)
    }
    await writeLeadHistory(writer, id, `Deleted by ${actorName}.`, actorUserId, at)
    return getLeadDetail(writer, id)
  })
}

/** Clears the deleted marker. A second restore changes nothing. Stage and screening stay as they were. */
export async function restoreLead(db: Database, id: number, actorUserId: number) {
  return withSalesTransaction(db, async (writer) => {
    const lead = await getLead(writer, id)
    if (!leadIsDeleted(lead)) {
      return getLeadDetail(writer, id)
    }
    const actorName = await actorDisplayName(writer, actorUserId)
    const at = now()
    const [cleared] = await writer.update(salesLeads).set({
      deletedAt: null,
      deletedByUserId: null,
      updatedAt: at,
    }).where(and(
      eq(salesLeads.id, id),
      isNotNull(salesLeads.deletedAt),
    )).returning({ id: salesLeads.id })
    if (!cleared) {
      return getLeadDetail(writer, id)
    }
    await writeLeadHistory(writer, id, `Restored by ${actorName}.`, actorUserId, at)
    return getLeadDetail(writer, id)
  })
}

export function activityHiddenByDeletedLead(
  activity: { status: string, leadId: number | null, opportunityId: number | null },
  deletedLeadIds: Set<number>,
) {
  return activity.status === 'open'
    && activity.leadId != null
    && deletedLeadIds.has(activity.leadId)
    && activity.opportunityId == null
}

export async function deletedLeadIds(db: Database) {
  const rows = await db.select({ id: salesLeads.id }).from(salesLeads).where(isNotNull(salesLeads.deletedAt))
  return new Set(rows.map(row => row.id))
}

export async function listOpportunities(db: Database, filters: {
  search?: string
  accountId?: number
  primaryContactId?: number
  stage?: string
  ownerUserId?: number
} = {}) {
  const rows = await db.select().from(salesOpportunities).orderBy(desc(salesOpportunities.updatedAt))
  const companies = await db.select().from(salesAccounts)
  const activities = await db.select().from(salesActivities)
  const nowMs = utcNowMs()
  const filtered = rows.filter((row) => {
    if (filters.accountId != null && row.accountId !== filters.accountId) {
      return false
    }
    if (filters.primaryContactId != null && row.primaryContactId !== filters.primaryContactId) {
      return false
    }
    if (filters.stage && row.stage !== filters.stage) {
      return false
    }
    if (filters.ownerUserId != null && row.ownerUserId !== filters.ownerUserId) {
      return false
    }
    if (filters.search) {
      const q = filters.search.toLowerCase()
      if (!row.name.toLowerCase().includes(q)) {
        return false
      }
    }
    return true
  })
  return filtered.map(row => decorateOpportunityRow(row, companies, activities, nowMs))
}

function nextOpenActivity(
  activities: Array<typeof salesActivities.$inferSelect>,
  opportunityId: number,
  nowMs: number,
) {
  const open = activities.filter(row => row.opportunityId === opportunityId && row.status === 'open')
  open.sort((left, right) => {
    const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY
    const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Number.POSITIVE_INFINITY
    return leftDue - rightDue
  })
  const next = open[0]
  if (!next) {
    return null
  }
  return {
    id: next.id,
    description: next.description,
    type: next.type,
    status: next.status,
    dueAt: next.dueAt,
    bucket: activityQueueBucket({
      status: next.status,
      dueAt: next.dueAt,
      nowMs,
    }),
  }
}

function decorateOpportunityRow(
  row: typeof salesOpportunities.$inferSelect,
  companies: Array<typeof salesAccounts.$inferSelect>,
  activities: Array<typeof salesActivities.$inferSelect>,
  nowMs: number,
) {
  const company = companies.find(item => item.id === row.accountId)
  return {
    ...row,
    companyName: company?.name ?? `Company #${row.accountId}`,
    companyLifecycle: company?.lifecycle ?? null,
    nextActivity: nextOpenActivity(activities, row.id, nowMs),
  }
}

export async function getOpportunity(db: Database, id: number) {
  const [row] = await db.select().from(salesOpportunities).where(eq(salesOpportunities.id, id)).limit(1)
  if (!row) {
    throw new DomainError('Opportunity not found.', 404)
  }
  return row
}

async function assertContactBelongsToAccount(db: Database, contactId: number | null | undefined, accountId: number) {
  if (contactId == null) {
    return
  }
  const contact = await requireContact(db, contactId)
  if (contact.accountId !== accountId) {
    throw new DomainError('Contact must belong to the same company.')
  }
}

export async function createOpportunity(db: Database, input: {
  accountId: number
  primaryContactId?: number
  name: string
  amountCents?: number
  stage?: OpportunityStage
  notes?: string
  ownerUserId: number
  sourceLeadId?: number
  sourceId?: number | null
  campaignId?: number | null
  sourceDetail?: string | null
  sourceName?: string | null
  campaignName?: string | null
  capturedSourceId?: number | null
  capturedCampaignId?: number | null
  capturedTrackingLinkId?: number | null
  capturedAt?: Date | null
  capturedSourceName?: string | null
  capturedCampaignName?: string | null
  capturedTrackingLinkLabel?: string | null
}) {
  await requireAccount(db, input.accountId)
  await requireOwner(db, input.ownerUserId)
  await assertContactBelongsToAccount(db, input.primaryContactId, input.accountId)
  const stage = input.stage ?? 'working'
  if (stage === 'won' || stage === 'lost') {
    throw new DomainError('Mark Won or Lost with the dedicated action.')
  }
  if (!isOpportunityStage(stage)) {
    throw new DomainError('Unknown pipeline stage.')
  }
  const createdAt = now()
  const resolved = input.sourceLeadId
    ? null
    : await resolveAttributionInput(db, {
        sourceId: input.sourceId,
        campaignId: input.campaignId,
        sourceDetail: input.sourceDetail,
      })
  const attribution = input.sourceLeadId
    ? {
        sourceId: input.sourceId ?? null,
        campaignId: input.campaignId ?? null,
        sourceDetail: input.sourceDetail ?? null,
        sourceName: input.sourceName ?? null,
        campaignName: input.campaignName ?? null,
        capturedSourceId: input.capturedSourceId ?? null,
        capturedCampaignId: input.capturedCampaignId ?? null,
        capturedTrackingLinkId: input.capturedTrackingLinkId ?? null,
        capturedAt: input.capturedAt ?? null,
        capturedSourceName: input.capturedSourceName ?? null,
        capturedCampaignName: input.capturedCampaignName ?? null,
        capturedTrackingLinkLabel: input.capturedTrackingLinkLabel ?? null,
      }
    : capturedFromResolved(resolved!, createdAt)
  await db.insert(salesOpportunities).values({
    accountId: input.accountId,
    primaryContactId: input.primaryContactId ?? null,
    sourceLeadId: input.sourceLeadId ?? null,
    name: input.name.trim(),
    amountCents: 0,
    mrrCents: 0,
    stage,
    ownerUserId: input.ownerUserId,
    notes: blankToNull(input.notes),
    ...attribution,
    createdAt,
    updatedAt: createdAt,
  })
  const [created] = await db.select().from(salesOpportunities)
    .where(and(eq(salesOpportunities.accountId, input.accountId), eq(salesOpportunities.createdAt, createdAt)))
    .orderBy(desc(salesOpportunities.id))
    .limit(1)
  if (input.amountCents && input.amountCents > 0) {
    await addOpportunityLine(db, {
      opportunityId: created!.id,
      description: input.name.trim(),
      quantity: 1,
      pricingType: 'one_time',
      unitPriceCents: input.amountCents,
    })
    return getOpportunity(db, created!.id)
  }
  return created!
}

export async function updateOpportunity(db: Database, id: number, input: {
  accountId?: number
  primaryContactId?: number | null
  name?: string
  stage?: OpportunityStage
  notes?: string | null
  ownerUserId?: number
  sourceId?: number | null
  campaignId?: number | null
  sourceDetail?: string | null
}, actorUserId?: number) {
  const current = await getOpportunity(db, id)
  if ((current.stage === 'won' || current.stage === 'lost') && input.stage && input.stage !== current.stage) {
    throw new DomainError('Won and Lost are terminal. Use Reopen first.')
  }
  if (input.stage === 'won' || input.stage === 'lost') {
    throw new DomainError('Mark Won or Lost with the dedicated action.')
  }
  const accountId = input.accountId ?? current.accountId
  if (input.accountId != null) {
    await requireAccount(db, input.accountId)
  }
  if (input.ownerUserId != null) {
    await requireOwner(db, input.ownerUserId)
  }
  const contactId = input.primaryContactId === undefined ? current.primaryContactId : input.primaryContactId
  await assertContactBelongsToAccount(db, contactId, accountId)
  if (input.stage && !isOpportunityStage(input.stage)) {
    throw new DomainError('Unknown pipeline stage.')
  }
  const patch: Partial<typeof salesOpportunities.$inferInsert> = { updatedAt: now() }
  if (input.accountId !== undefined) {
    patch.accountId = input.accountId
  }
  if (input.primaryContactId !== undefined) {
    patch.primaryContactId = input.primaryContactId
  }
  if (input.name !== undefined) {
    patch.name = input.name.trim()
  }
  if (input.stage !== undefined) {
    patch.stage = input.stage
  }
  if (input.notes !== undefined) {
    patch.notes = blankToNull(input.notes)
  }
  if (input.ownerUserId !== undefined) {
    patch.ownerUserId = input.ownerUserId
  }
  if (input.sourceId !== undefined || input.campaignId !== undefined || input.sourceDetail !== undefined) {
    const resolved = await resolveAttributionInput(db, {
      sourceId: input.sourceId === undefined ? current.sourceId : input.sourceId,
      campaignId: input.campaignId === undefined ? current.campaignId : input.campaignId,
      sourceDetail: input.sourceDetail === undefined ? current.sourceDetail : input.sourceDetail,
    })
    patch.sourceId = resolved.sourceId
    patch.campaignId = resolved.campaignId
    patch.sourceDetail = resolved.sourceDetail
    patch.sourceName = resolved.sourceName
    patch.campaignName = resolved.campaignName
    if (!current.capturedAt && !current.capturedSourceId) {
      patch.capturedSourceId = resolved.sourceId
      patch.capturedCampaignId = resolved.campaignId
      patch.capturedAt = now()
      patch.capturedSourceName = resolved.sourceName
      patch.capturedCampaignName = resolved.campaignName
    }
    await writeAttributionHistory(db, 'opportunity', id, current, resolved, actorUserId ?? null)
  }
  await db.update(salesOpportunities).set(patch).where(eq(salesOpportunities.id, id))
  return getOpportunity(db, id)
}

export async function markOpportunityWon(db: Database, id: number, input: {
  cancelOpenActivities?: boolean
  actorUserId?: number
} = {}) {
  const current = await getOpportunity(db, id)
  if (current.stage === 'won') {
    return current
  }
  if (current.stage === 'lost') {
    throw new DomainError('Won and Lost are terminal. Use Reopen first.')
  }
  const closedAt = now()
  await db.update(salesOpportunities).set({
    stage: 'won',
    lossReason: null,
    lossNotes: null,
    wonAt: closedAt,
    lostAt: null,
    updatedAt: closedAt,
  }).where(eq(salesOpportunities.id, current.id))
  const company = await requireAccount(db, current.accountId)
  if (company.lifecycle === 'prospect') {
    await db.update(salesAccounts).set({
      lifecycle: 'customer',
      updatedAt: closedAt,
    }).where(eq(salesAccounts.id, company.id))
  }
  if (input.cancelOpenActivities !== false) {
    await cancelOpenActivitiesForOpportunity(db, id, 'Won', input.actorUserId)
  }
  return getOpportunity(db, id)
}

export async function markOpportunityLost(db: Database, id: number, input: {
  lossReason: string
  lossNotes?: string
  cancelOpenActivities?: boolean
  actorUserId?: number
}) {
  const current = await getOpportunity(db, id)
  if (current.stage === 'lost') {
    return current
  }
  if (current.stage === 'won') {
    throw new DomainError('Won and Lost are terminal. Use Reopen first.')
  }
  if (!isLossReason(input.lossReason)) {
    throw new DomainError('Choose a loss reason.')
  }
  const notes = blankToNull(input.lossNotes)
  if (input.lossReason === 'other' && !notes) {
    throw new DomainError('Other requires explanatory text.')
  }
  await db.update(salesOpportunities).set({
    stage: 'lost',
    lossReason: input.lossReason as LossReason,
    lossNotes: notes,
    lostAt: now(),
    wonAt: null,
    updatedAt: now(),
  }).where(eq(salesOpportunities.id, id))
  if (input.cancelOpenActivities !== false) {
    await cancelOpenActivitiesForOpportunity(db, id, 'Lost', input.actorUserId)
  }
  return getOpportunity(db, id)
}

async function cancelOpenActivitiesForOpportunity(
  db: Database,
  opportunityId: number,
  terminal: 'Won' | 'Lost',
  actorUserId?: number,
) {
  const open = await listActivities(db, { opportunityId, openOnly: true })
  if (!open.length) {
    return
  }
  const stamp = now()
  for (const activity of open) {
    await db.update(salesActivities).set({
      status: 'cancelled',
      updatedAt: stamp,
    }).where(eq(salesActivities.id, activity.id))
  }
  if (actorUserId) {
    await createNote(db, {
      recordKind: 'opportunity',
      recordId: opportunityId,
      body: `Cancelled ${open.length} open ${open.length === 1 ? 'activity' : 'activities'} because the opportunity was marked ${terminal}. Completed history was kept. Reopen does not restore cancelled tasks — schedule new work.`,
      authorUserId: actorUserId,
    })
  }
}

export async function reopenOpportunity(db: Database, id: number) {
  const current = await getOpportunity(db, id)
  if (current.stage !== 'won' && current.stage !== 'lost') {
    throw new DomainError('Only Won or Lost Opportunities can be reopened.')
  }
  await db.update(salesOpportunities).set({
    stage: 'decision',
    lossReason: null,
    lossNotes: null,
    wonAt: null,
    lostAt: null,
    updatedAt: now(),
  }).where(eq(salesOpportunities.id, id))
  return getOpportunity(db, id)
}

export async function listActivities(db: Database, filters: {
  accountId?: number
  contactId?: number
  opportunityId?: number
  leadId?: number
  ownerUserId?: number
  openOnly?: boolean
  queue?: ActivityQueueBucket
  nowMs?: number
} = {}) {
  const rows = await db.select().from(salesActivities).orderBy(desc(salesActivities.createdAt))
  const nowMs = filters.nowMs ?? utcNowMs()
  // The lead page still lists its own activities. Queues hide open work that belongs only to a deleted lead.
  const hideDeletedLeadWork = filters.leadId == null
  const hiddenLeadIds = hideDeletedLeadWork ? await deletedLeadIds(db) : new Set<number>()
  return rows.filter((row) => {
    if (filters.accountId != null && row.accountId !== filters.accountId) {
      return false
    }
    if (filters.contactId != null && row.contactId !== filters.contactId) {
      return false
    }
    if (filters.opportunityId != null && row.opportunityId !== filters.opportunityId) {
      return false
    }
    if (filters.leadId != null && row.leadId !== filters.leadId) {
      return false
    }
    if (filters.ownerUserId != null && row.ownerUserId !== filters.ownerUserId) {
      return false
    }
    if (hideDeletedLeadWork && activityHiddenByDeletedLead(row, hiddenLeadIds)) {
      return false
    }
    if (filters.openOnly && row.status !== 'open') {
      return false
    }
    if (filters.queue) {
      const bucket = activityQueueBucket({
        status: row.status,
        dueAt: row.dueAt,
        nowMs,
      })
      if (filters.queue === 'open') {
        return row.status === 'open'
      }
      return bucket === filters.queue
    }
    return true
  })
}

export async function getActivity(db: Database, id: number) {
  const [row] = await db.select().from(salesActivities).where(eq(salesActivities.id, id)).limit(1)
  if (!row) {
    throw new DomainError('Activity not found.', 404)
  }
  return row
}

export async function createActivity(db: Database, input: {
  accountId?: number
  contactId?: number
  opportunityId?: number
  leadId?: number
  ownerUserId: number
  type?: ActivityType
  description: string
  notes?: string
  dueAt: number
}) {
  if (!input.accountId && !input.contactId && !input.opportunityId && !input.leadId) {
    throw new DomainError('Attach this activity to a lead, company, contact, or opportunity.')
  }
  if (!input.dueAt) {
    throw new DomainError('Set a due date for this activity.')
  }
  await requireOwner(db, input.ownerUserId)
  let accountId = input.accountId ?? null
  if (input.opportunityId) {
    const opportunity = await getOpportunity(db, input.opportunityId)
    accountId = accountId ?? opportunity.accountId
  }
  if (input.contactId) {
    const contact = await requireContact(db, input.contactId)
    accountId = accountId ?? contact.accountId
  }
  if (input.leadId) {
    await assertLeadNotDeleted(db, input.leadId)
  }
  if (accountId) {
    await requireAccount(db, accountId)
  }
  const type = input.type ?? 'task'
  if (!isActivityType(type)) {
    throw new DomainError('Unknown activity type.')
  }
  const createdAt = now()
  await db.insert(salesActivities).values({
    accountId,
    contactId: input.contactId ?? null,
    opportunityId: input.opportunityId ?? null,
    leadId: input.leadId ?? null,
    ownerUserId: input.ownerUserId,
    type,
    status: 'open',
    description: input.description.trim(),
    notes: blankToNull(input.notes),
    outcome: null,
    dueAt: new Date(input.dueAt),
    completedAt: null,
    createdAt,
    updatedAt: createdAt,
  })
  const [created] = await db.select().from(salesActivities)
    .where(eq(salesActivities.createdAt, createdAt))
    .orderBy(desc(salesActivities.id))
    .limit(1)
  return created!
}

export async function updateActivity(db: Database, id: number, input: {
  description?: string
  notes?: string | null
  dueAt?: number | null
  type?: ActivityType
  status?: ActivityStatus
  outcome?: ActivityOutcome | null
  ownerUserId?: number
  completed?: boolean
  leadId?: number | null
  opportunityId?: number | null
  nextActivity?: {
    type?: ActivityType
    description: string
    dueAt: number
    notes?: string
  }
}) {
  return withSalesTransaction(db, async (writer) => {
    const current = await getActivity(writer, id)
    if (input.ownerUserId != null) {
      await requireOwner(writer, input.ownerUserId)
    }
    if (input.leadId) {
      await assertLeadNotDeleted(writer, input.leadId)
    }
    if (input.opportunityId) {
      await getOpportunity(writer, input.opportunityId)
    }
    if (input.type && !isActivityType(input.type)) {
      throw new DomainError('Unknown activity type.')
    }
    if (input.status && !isActivityStatus(input.status)) {
      throw new DomainError('Unknown activity status.')
    }
    if (input.outcome && !isActivityOutcome(input.outcome)) {
      throw new DomainError('Unknown activity outcome.')
    }
    const completing = input.completed === true || input.status === 'completed'
    const type = input.type ?? current.type
    if (completing && activityOutcomeRequired(type) && !input.outcome && !current.outcome) {
      throw new DomainError('Choose an outcome before completing this activity.')
    }
    if (input.nextActivity && !completing) {
      throw new DomainError('Schedule the next activity while completing the current one.')
    }
    if (current.leadId) {
      const lead = await getLead(writer, current.leadId)
      if (leadIsDeleted(lead)) {
        if (!current.opportunityId) {
          throw new DomainError(DELETED_LEAD_MESSAGE)
        }
        if (input.nextActivity) {
          throw new DomainError(DELETED_LEAD_MESSAGE)
        }
      }
    }
    const nextOwnerUserId = current.ownerUserId ?? input.ownerUserId
    if (completing && input.nextActivity && !nextOwnerUserId) {
      throw new DomainError('Owner is required to schedule the next activity.')
    }
    const patch: Partial<typeof salesActivities.$inferInsert> = { updatedAt: now() }
    if (input.description !== undefined) {
      patch.description = input.description.trim()
    }
    if (input.notes !== undefined) {
      patch.notes = blankToNull(input.notes)
    }
    if (input.dueAt !== undefined) {
      patch.dueAt = input.dueAt == null ? null : new Date(input.dueAt)
    }
    if (input.type !== undefined) {
      patch.type = input.type
    }
    if (input.outcome !== undefined) {
      patch.outcome = input.outcome
    }
    if (input.ownerUserId !== undefined) {
      patch.ownerUserId = input.ownerUserId
    }
    if (input.leadId !== undefined) {
      patch.leadId = input.leadId
    }
    if (input.opportunityId !== undefined) {
      patch.opportunityId = input.opportunityId
    }
    if (completing) {
      patch.status = 'completed'
      patch.completedAt = current.completedAt ?? now()
      if (input.outcome) {
        patch.outcome = input.outcome
      }
    } else if (input.completed === false) {
      patch.status = 'open'
      patch.completedAt = null
    } else if (input.status === 'cancelled') {
      patch.status = 'cancelled'
    } else if (input.status === 'open') {
      patch.status = 'open'
      patch.completedAt = null
    }
    await writer.update(salesActivities).set(patch).where(eq(salesActivities.id, id))
    const activity = await getActivity(writer, id)
    let nextActivity = null
    if (completing && input.nextActivity) {
      nextActivity = await createActivity(writer, {
        accountId: current.accountId ?? undefined,
        contactId: current.contactId ?? undefined,
        opportunityId: current.opportunityId ?? undefined,
        leadId: current.leadId ?? undefined,
        ownerUserId: nextOwnerUserId!,
        type: input.nextActivity.type ?? (isActivityType(type) ? type : 'task'),
        description: input.nextActivity.description,
        notes: input.nextActivity.notes,
        dueAt: input.nextActivity.dueAt,
      })
    }
    return { ...activity, nextActivity }
  })
}

/**
 * One-press call result on a lead: a completed call activity dated now, a history note, and
 * New -> Contacted. All of it is saved, or none of it.
 */
export async function recordLeadCall(db: Database, leadId: number, outcome: string, actorUserId: number) {
  const label = leadCallResultLabel(outcome)
  if (!label || !isActivityOutcome(outcome)) {
    throw new DomainError('Choose Reached them, Left a message, or No answer.')
  }
  return withSalesTransaction(db, async (writer) => {
    const lead = await assertLeadNotDeleted(writer, leadId)
    const created = await createActivity(writer, {
      leadId,
      ownerUserId: actorUserId,
      type: 'call',
      description: `Call to ${lead.displayName}`,
      dueAt: utcNowMs(),
    })
    const activity = await updateActivity(writer, created.id, { completed: true, outcome })
    const moved = lead.stage === 'new'
    const updated = moved ? await updateLead(writer, leadId, { stage: 'contacted' }, actorUserId) : lead
    await createNote(writer, {
      recordKind: 'lead',
      recordId: leadId,
      body: `Call: ${label}.${moved ? ` Moved from ${leadStageLabel('new')} to ${leadStageLabel('contacted')}.` : ''}`,
      authorUserId: actorUserId,
    })
    return { activity, lead: updated }
  })
}

async function assertNoteRecord(db: Database, kind: NoteRecordKind, recordId: number) {
  if (kind === 'lead') {
    await getLead(db, recordId)
  } else if (kind === 'company') {
    await requireAccount(db, recordId)
  } else if (kind === 'contact') {
    await requireContact(db, recordId)
  } else {
    await getOpportunity(db, recordId)
  }
}

export async function listNotes(db: Database, recordKind: string, recordId: number) {
  if (!isNoteRecordKind(recordKind)) {
    throw new DomainError('Unknown history record.')
  }
  await assertNoteRecord(db, recordKind, recordId)
  return db.select().from(salesNotes)
    .where(and(eq(salesNotes.recordKind, recordKind), eq(salesNotes.recordId, recordId)))
    .orderBy(desc(salesNotes.createdAt))
}

export async function createNote(db: Database, input: {
  recordKind: string
  recordId: number
  body: string
  authorUserId: number
}) {
  if (!isNoteRecordKind(input.recordKind)) {
    throw new DomainError('Unknown history record.')
  }
  await requireOwner(db, input.authorUserId)
  await assertNoteRecord(db, input.recordKind, input.recordId)
  if (input.recordKind === 'lead') {
    await assertLeadNotDeleted(db, input.recordId)
  }
  const body = input.body.trim()
  if (!body) {
    throw new DomainError('History notes cannot be empty.')
  }
  const createdAt = now()
  await db.insert(salesNotes).values({
    recordKind: input.recordKind,
    recordId: input.recordId,
    body,
    authorUserId: input.authorUserId,
    createdAt,
  })
  const [created] = await db.select().from(salesNotes)
    .where(and(eq(salesNotes.recordKind, input.recordKind), eq(salesNotes.createdAt, createdAt)))
    .orderBy(desc(salesNotes.id))
    .limit(1)
  return created!
}

export async function opportunityServeHandoff(db: Database, id: number) {
  const opportunity = await getOpportunity(db, id)
  const company = await requireAccount(db, opportunity.accountId)
  const contact = opportunity.primaryContactId
    ? await requireContact(db, opportunity.primaryContactId)
    : null
  const lines = await listOpportunityLines(db, id)
  return {
    companyName: company.name,
    companyLifecycle: company.lifecycle,
    opportunityName: opportunity.name,
    stage: opportunity.stage,
    primaryContact: contact
      ? {
          id: contact.id,
          name: `${contact.firstName} ${contact.lastName}`.trim(),
          title: contact.title,
          email: contact.email,
          phone: contact.phone,
        }
      : null,
    lines: lines.map(line => ({
      description: line.description,
      pricingType: line.pricingType,
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      oneTimeCents: line.oneTimeCents,
      mrrCents: line.mrrCents,
    })),
    oneTimeCents: opportunity.amountCents ?? 0,
    mrrCents: opportunity.mrrCents ?? 0,
    nextSteps: [
      'Add this customer to your customer records, or use the record you already have',
      'Set up what they bought',
      'Check that it is ready for them to use',
      'Help them get started. This part happens outside Sales',
    ],
  }
}

export async function dashboardCounts(db: Database) {
  const companies = await db.select().from(salesAccounts)
  const contacts = await db.select().from(salesContacts)
  const opportunities = await db.select().from(salesOpportunities)
  const openActivities = await db.select().from(salesActivities).where(eq(salesActivities.status, 'open'))
  return {
    companies: companies.length,
    contacts: contacts.length,
    openOpportunities: opportunities.filter(row => row.stage !== 'won' && row.stage !== 'lost').length,
    wonOpportunities: opportunities.filter(row => row.stage === 'won').length,
    lostOpportunities: opportunities.filter(row => row.stage === 'lost').length,
    openActivities: openActivities.length,
  }
}
