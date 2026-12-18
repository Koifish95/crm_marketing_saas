import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { DomainError } from '@crm/core/server/services/errors'
import type { Database } from '../database'
import { salesProspectLookups, salesProspectObservations, salesProspectRuns, salesProspects } from '../database/schema'
import { qualificationFailure } from '../../shared/utils/prospect-desk'
import { locationIdentityKey, normalizeEmailAddress, normalizeState, registrableDomain } from '../../shared/utils/prospect'
import { isProspectCategoryId, prospectCategoryLabel } from '../../shared/utils/prospect-categories'
import { MAX_IMPORT_ROWS, type ProspectImportRow } from '../../shared/utils/prospect-import'
import { utcNowMs } from '../../shared/utils/time'
import { overpassQueryForState, prospectsFromOverpassDocument, type OverpassElement } from './prospect-discovery'
import { chooseSiteEmail, extractPublicContacts, pageMentionsBusiness, robotsAllowsHomepage } from './prospect-enrichment'
import { readProspectDeskConfig } from './prospect-desk-settings'
import { applyLookupToProspect, ingestProspect, requalifyStoredProspects, type ProspectIngestInput } from './prospects'

// The main public server first; a second public instance when it is busy or slow.
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]
const OVERPASS_RETRY_STATUSES = [429, 502, 503, 504]
const OVERPASS_RETRY_WAIT_MS = 5000
// Slightly longer than the query's own [timeout:90], so the server answers first when it can.
const OVERPASS_REQUEST_TIMEOUT_MS = 100_000

export const LOOKUPS_PER_RUN = 100
const LOOKUP_TIMEOUT_MS = 8000
const LOOKUP_REASONS = ['missing_email', 'email_not_on_site', 'third_party_email']

const runningTasks = new Set<Promise<void>>()

function stamp(ms = utcNowMs()) {
  return new Date(ms)
}

export async function storeQualifiedProspects(db: Database, inputs: ProspectIngestInput[]) {
  let stored = 0
  let rejected = 0
  for (const input of inputs) {
    if (qualificationFailure(input)) {
      rejected += 1
      continue
    }
    const result = await ingestProspect(db, input)
    if (result.outcome === 'created') {
      stored += 1
    }
  }
  return { stored, rejected }
}

type LookupRecord = typeof salesProspectLookups.$inferSelect
type LookupOutcome = Pick<LookupRecord, 'result' | 'email' | 'emailEvidence' | 'emailSourceUrl' | 'phone'>

function homepageKey(website: string | null | undefined) {
  const text = website?.trim()
  if (!text) {
    return null
  }
  try {
    const url = new URL(text.startsWith('http') ? text : `https://${text}`)
    return `${url.protocol}//${url.hostname.toLowerCase().replace(/^www\./, '')}/`
  } catch {
    return null
  }
}

function lookupOutcome(result: string, extra: Partial<LookupOutcome> = {}): LookupOutcome {
  return { result, email: null, emailEvidence: null, emailSourceUrl: null, phone: null, ...extra }
}

async function lookUpHomepage(input: ProspectIngestInput, fetchImpl: typeof fetch): Promise<LookupOutcome> {
  try {
    const pageUrl = new URL(input.website!.startsWith('http') ? input.website! : `https://${input.website}`)
    const robotsResponse = await fetchImpl(new URL('/robots.txt', pageUrl), { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    if (robotsResponse.ok && !robotsAllowsHomepage(await robotsResponse.text())) {
      return lookupOutcome('blocked_by_robots')
    }
    const pageResponse = await fetchImpl(pageUrl, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) })
    if (!pageResponse.ok) {
      return lookupOutcome('failed')
    }
    const html = await pageResponse.text()
    if (!pageMentionsBusiness(html, input.name)) {
      return lookupOutcome('name_not_on_page')
    }
    const contacts = extractPublicContacts(html, input.name)
    const chosen = chooseSiteEmail(contacts.candidates, input.website!)
    const phone = contacts.phones[0] ?? null
    if (!chosen) {
      return lookupOutcome('no_email', { phone })
    }
    return lookupOutcome('email_found', {
      email: chosen.address,
      emailEvidence: chosen.evidence,
      emailSourceUrl: pageUrl.toString(),
      phone,
    })
  } catch {
    return lookupOutcome('failed')
  }
}

function applyLookup(input: ProspectIngestInput, outcome: LookupOutcome): ProspectIngestInput {
  if (outcome.result === 'email_found' && outcome.email) {
    return {
      ...input,
      email: outcome.email,
      emailEvidence: outcome.emailEvidence,
      emailSourceUrl: outcome.emailSourceUrl,
      phone: input.phone ?? outcome.phone,
    }
  }
  if (outcome.result === 'blocked_by_robots') {
    return { ...input, lookupFailure: 'lookup_blocked_by_robots' }
  }
  if (outcome.result === 'failed') {
    return { ...input, lookupFailure: 'lookup_failed' }
  }
  return { ...input, phone: input.phone ?? outcome.phone }
}

function needsLookup(input: Parameters<typeof qualificationFailure>[0]) {
  const failure = qualificationFailure(input)
  return Boolean(failure && LOOKUP_REASONS.includes(failure) && homepageKey(input.website))
}

export function discoveryQueryLabel(stateCode: string, categories?: string[]) {
  return categories
    ? `US-${stateCode} openstreetmap ${categories.join(',')}`
    : `US-${stateCode} openstreetmap martial arts`
}

export async function ingestDiscoveryElements(
  db: Database,
  stateCode: string,
  elements: OverpassElement[],
  fetchImpl: typeof fetch = fetch,
  categories?: string[],
  onProgress?: IngestProgress,
) {
  const parsed = prospectsFromOverpassDocument({ elements }, {
    query: discoveryQueryLabel(stateCode, categories),
    defaultState: stateCode,
    categories,
  })
  const skipped = parsed.skipped.length
  const result = await ingestCandidates(db, parsed.prospects, fetchImpl, onProgress
    ? progress => onProgress({ ...progress, rejected: progress.rejected + skipped })
    : undefined)
  return { ...result, rejected: result.rejected + skipped }
}

export type IngestProgressState = {
  done: number
  total: number
  stored: number
  rejected: number
  lookedUp: number
}
export type IngestProgress = (progress: IngestProgressState) => Promise<void> | void

const PROGRESS_INTERVAL_MS = 1500

// Stores candidates from any source: dedupes, looks up homepages for an email (capped per
// run, robots.txt respected), and lets each one qualify or be kept with a reason.
export async function ingestCandidates(
  db: Database,
  candidates: ProspectIngestInput[],
  fetchImpl: typeof fetch = fetch,
  onProgress?: IngestProgress,
) {
  const lookups = new Map((await db.select().from(salesProspectLookups)).map(row => [row.homepageUrl, row]))
  const sites = new Set(candidates.filter(needsLookup).map(prospect => homepageKey(prospect.website)!))
  let stored = 0
  let rejected = 0
  let known = 0
  let updated = 0
  let fetches = 0
  let done = 0
  let reportedAt = 0
  const report = async (force = false) => {
    if (!onProgress || (!force && utcNowMs() - reportedAt < PROGRESS_INTERVAL_MS)) {
      return
    }
    reportedAt = utcNowMs()
    await onProgress({ done, total: candidates.length, stored, rejected, lookedUp: fetches })
  }
  await report(true)
  for (const prospect of candidates) {
    await report()
    done += 1
    const [seen] = await db.select({ prospectId: salesProspectObservations.prospectId }).from(salesProspectObservations).where(and(
      eq(salesProspectObservations.source, prospect.source),
      eq(salesProspectObservations.externalId, prospect.externalId),
    )).limit(1)
    // An already stored candidate only needs work when its homepage was never looked up.
    const [current] = seen
      ? await db.select().from(salesProspects).where(eq(salesProspects.id, seen.prospectId)).limit(1)
      : []
    // Imported again with an address typed in: give a stored, unsent row that had none its email.
    if (seen && current && prospect.emailEvidence === 'manual' && prospect.email && !current.email && current.outreachStatus === 'rejected') {
      await applyLookupToProspect(db, seen.prospectId, prospect)
      updated += 1
      continue
    }
    if (seen && !(current && current.outreachStatus === 'rejected' && needsLookup(current))) {
      known += 1
      continue
    }
    let candidate = prospect
    const subject = current ?? candidate
    if (needsLookup(subject)) {
      const key = homepageKey(subject.website)!
      let outcome: LookupOutcome | undefined = lookups.get(key)
      if (seen && outcome) {
        known += 1
        continue
      }
      if (!outcome && fetches < LOOKUPS_PER_RUN) {
        fetches += 1
        outcome = await lookUpHomepage(candidate, fetchImpl)
        const [row] = await db.insert(salesProspectLookups).values({
          homepageUrl: key,
          ...outcome,
          lookedUpAt: stamp(),
        }).returning()
        lookups.set(key, row!)
      }
      // Past the cap a new candidate is still stored (rejected, no lookup yet) so it shows in
      // All prospects; the next run looks its site up.
      if (outcome) {
        candidate = applyLookup(candidate, outcome)
      }
    }
    if (seen) {
      if (candidate !== prospect) {
        await applyLookupToProspect(db, seen.prospectId, candidate)
        updated += 1
      } else {
        known += 1
      }
      continue
    }
    const result = await ingestProspect(db, candidate)
    if (result.outcome === 'created') {
      if (result.prospect.outreachStatus === 'rejected') {
        rejected += 1
      } else {
        stored += 1
      }
    } else {
      known += 1
    }
  }
  await report(true)
  const looked = [...sites].filter(key => lookups.has(key)).length
  return {
    stored,
    rejected,
    known,
    updated,
    lookedUp: looked,
    sites: sites.size,
    detail: looked < sites.size ? `Looked up ${looked} of ${sites.size} sites; run again to continue` : 'All sites looked up',
  }
}

// A run row whose state code is IMPORT is a pasted list, not an OpenStreetMap search.
export const IMPORT_RUN_STATE = 'IMPORT'

function blank(value: string | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function importRowToCandidate(row: ProspectImportRow, defaultState?: string | null): ProspectIngestInput | null {
  const name = row.name?.trim()
  if (!name) {
    return null
  }
  const state = normalizeState(row.state) ?? normalizeState(defaultState) ?? blank(row.state)
  const city = blank(row.city)
  const website = blank(row.website)
  const email = normalizeEmailAddress(row.email)
  const category = blank(row.category)
  // The same business imported twice is one observation: keyed by its domain, else name + place.
  const key = registrableDomain(website) ?? locationIdentityKey(name, city, state) ?? email
  return {
    name,
    website,
    city,
    state,
    email,
    phone: blank(row.phone),
    discipline: category ? (isProspectCategoryId(category) ? prospectCategoryLabel(category) : category) : null,
    notes: blank(row.notes),
    emailEvidence: email ? 'manual' : null,
    lane: 'local',
    source: 'import',
    externalId: `import:${key ?? randomUUID()}`,
    query: 'import',
  }
}

export async function startProspectImport(
  db: Database,
  rows: ProspectImportRow[],
  options: { defaultState?: string | null, fetchImpl?: typeof fetch } = {},
) {
  const config = await readProspectDeskConfig(db)
  if (!config.enabled) {
    throw new DomainError('Prospect desk is off.', 404)
  }
  const candidates = rows.slice(0, MAX_IMPORT_ROWS)
    .map(row => importRowToCandidate(row, options.defaultState))
    .filter((row): row is ProspectIngestInput => Boolean(row))
  if (!candidates.length) {
    throw new DomainError('There is no business to import.')
  }
  const busy = await runningRun(db)
  if (busy) {
    throw new DomainError('Another discovery or import is still running. Try again when it finishes.')
  }
  const [run] = await db.insert(salesProspectRuns).values({
    stateCode: IMPORT_RUN_STATE,
    status: 'running',
    storedCount: 0,
    rejectedCount: 0,
    startedAt: stamp(),
  }).returning()
  if (!run) {
    throw new DomainError('The import could not start.')
  }
  const task = executeImport(db, run.id, candidates, options.fetchImpl ?? fetch)
  runningTasks.add(task)
  void task.finally(() => runningTasks.delete(task))
  return { run, task }
}

async function executeImport(db: Database, runId: number, candidates: ProspectIngestInput[], fetchImpl: typeof fetch) {
  try {
    const result = await ingestCandidates(db, candidates, fetchImpl, progressReporter(db, runId))
    const parts = [`${candidates.length} in the list`]
    if (result.known) {
      parts.push(`${result.known} already known`)
    }
    if (result.updated) {
      parts.push(`${result.updated} updated`)
    }
    if (result.sites) {
      parts.push(result.detail)
    }
    await db.update(salesProspectRuns).set({
      status: 'done',
      storedCount: result.stored,
      rejectedCount: result.rejected,
      detail: parts.join('; '),
      finishedAt: stamp(),
    }).where(eq(salesProspectRuns.id, runId))
  } catch (error) {
    await db.update(salesProspectRuns).set({
      status: 'failed',
      error: error instanceof Error ? error.message : 'Import failed.',
      finishedAt: stamp(),
    }).where(eq(salesProspectRuns.id, runId))
  }
}

// A run younger than 15 minutes still counts as running; an older one is marked failed.
async function runningRun(db: Database) {
  const runs = await db.select().from(salesProspectRuns).where(eq(salesProspectRuns.status, 'running'))
  const current = runs.find(run => utcNowMs() - run.startedAt.getTime() < 15 * 60_000)
  if (current) {
    return current
  }
  for (const stale of runs) {
    await db.update(salesProspectRuns).set({
      status: 'failed',
      error: 'The previous run did not finish.',
      finishedAt: stamp(),
    }).where(eq(salesProspectRuns.id, stale.id))
  }
  return null
}

class QueryRefusedError extends Error {}

export async function fetchOverpass(query: string, options: {
  fetchImpl?: typeof fetch
  wait?: (ms: number) => Promise<void>
  onRetry?: (message: string) => Promise<void> | void
} = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const wait = options.wait ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const errors: string[] = []
  for (const [index, endpoint] of OVERPASS_ENDPOINTS.entries()) {
    if (index > 0) {
      await options.onRetry?.('That OpenStreetMap server did not answer. Trying another one.')
    }
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'user-agent': 'NuxxionProspectPool/1.0 (internal SIC research; one state)',
            'accept': 'application/json',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(OVERPASS_REQUEST_TIMEOUT_MS),
        })
        if (!response.ok) {
          errors.push(`${endpoint} returned ${response.status}`)
          if (attempt === 1 && OVERPASS_RETRY_STATUSES.includes(response.status)) {
            await options.onRetry?.('OpenStreetMap is busy. Trying again in a few seconds.')
            await wait(OVERPASS_RETRY_WAIT_MS)
            continue
          }
          // A 400 means the query itself is wrong; every server would refuse it the same way.
          if (response.status === 400) {
            throw new QueryRefusedError(`OpenStreetMap refused the search. (${errors.join('; ')})`)
          }
          break
        }
        // A busy server can answer 200 with an HTML error page instead of JSON.
        const document = await response.json().catch(() => ({})) as { elements?: OverpassElement[], remark?: string }
        if (!Array.isArray(document.elements)) {
          errors.push(`${endpoint} did not return elements`)
          break
        }
        // A query that runs out of time or memory on the server still answers 200 with JSON:
        // no elements and a remark. That is a failure, not "nothing found".
        if (document.remark && /error|timed out|out of memory/i.test(document.remark)) {
          errors.push(`${endpoint}: ${document.remark.slice(0, 160)}`)
          break
        }
        return document.elements
      } catch (error) {
        if (error instanceof QueryRefusedError) {
          throw error
        }
        errors.push(`${endpoint} failed: ${error instanceof Error ? error.message : 'request error'}`)
        break
      }
    }
  }
  throw new Error(`OpenStreetMap's free servers did not answer; they are often busy. Try again later, or use Add or import. (${errors.join('; ')})`)
}

export async function latestProspectRun(db: Database) {
  const [row] = await db.select().from(salesProspectRuns).orderBy(desc(salesProspectRuns.id)).limit(1)
  return row ?? null
}

export async function getProspectRun(db: Database, id: number) {
  const [row] = await db.select().from(salesProspectRuns).where(eq(salesProspectRuns.id, id)).limit(1)
  return row ?? null
}

export async function startProspectDiscovery(db: Database, stateCode: string) {
  const config = await readProspectDeskConfig(db)
  if (!config.enabled) {
    throw new DomainError('Prospect desk is off.', 404)
  }
  const state = normalizeState(stateCode)
  if (!state || !config.practiceStates.includes(state)) {
    throw new DomainError('That state is outside the practice list.')
  }
  const current = await runningRun(db)
  if (current) {
    return current
  }
  const startedAt = stamp()
  const [run] = await db.insert(salesProspectRuns).values({
    stateCode: state,
    status: 'running',
    storedCount: 0,
    rejectedCount: 0,
    startedAt,
  }).returning()
  if (!run) {
    throw new DomainError('Discovery could not start.')
  }
  const task = executeDiscovery(db, run.id, state, config.targetCategories)
  runningTasks.add(task)
  void task.finally(() => runningTasks.delete(task))
  return run
}

// While a run works, its detail says what it is doing and its counts move, so the page can
// show progress instead of a silent "running".
async function setRunProgress(db: Database, runId: number, detail: string, counts?: { stored: number, rejected: number }) {
  await db.update(salesProspectRuns).set({
    detail,
    ...(counts ? { storedCount: counts.stored, rejectedCount: counts.rejected } : {}),
  }).where(and(eq(salesProspectRuns.id, runId), eq(salesProspectRuns.status, 'running')))
}

export function ingestProgressDetail(progress: IngestProgressState) {
  const base = `Checking place ${progress.done} of ${progress.total}`
  return progress.lookedUp
    ? `${base}; ${progress.lookedUp} ${progress.lookedUp === 1 ? 'website' : 'websites'} checked for an email so far.`
    : `${base}.`
}

function progressReporter(db: Database, runId: number): IngestProgress {
  return progress => setRunProgress(db, runId, ingestProgressDetail(progress), progress)
}

async function executeDiscovery(db: Database, runId: number, state: string, categories: string[]) {
  try {
    await requalifyStoredProspects(db)
    await setRunProgress(db, runId, `Asking OpenStreetMap for businesses in ${state}. This usually takes under a minute.`)
    const elements = await fetchOverpass(overpassQueryForState(state, categories), {
      onRetry: message => setRunProgress(db, runId, message),
    })
    await setRunProgress(db, runId, `OpenStreetMap returned ${elements.length} ${elements.length === 1 ? 'place' : 'places'}. Checking each one.`)
    const result = await ingestDiscoveryElements(db, state, elements, fetch, categories, progressReporter(db, runId))
    if (!elements.length) {
      result.detail = `OpenStreetMap has no places in ${state} for the chosen business types`
    }
    await db.update(salesProspectRuns).set({
      status: 'done',
      storedCount: result.stored,
      rejectedCount: result.rejected,
      detail: result.detail,
      finishedAt: stamp(),
    }).where(eq(salesProspectRuns.id, runId))
  } catch (error) {
    await db.update(salesProspectRuns).set({
      status: 'failed',
      error: error instanceof Error ? error.message : 'Discovery failed.',
      finishedAt: stamp(),
    }).where(eq(salesProspectRuns.id, runId))
  }
}
