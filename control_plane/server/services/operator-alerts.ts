import { eq, inArray } from 'drizzle-orm'
import type { Database } from '../database'
import { operatorAlertEmails, operatorAlertProblems, operatorAlertState } from '../database/schema'
import { operatorAlerts, type FleetEnvironment, type OperatorAlert } from '../../shared/utils/fleet'
import { createStableId } from '../../shared/utils/ids'
import { ALERT_CHECK_STALE_MS, isWatchedProduction, type OperatorAlertingStatus } from '../../shared/utils/operator-alerts'
import { certificateAlerts, hasPublicEdge } from './certificate-alerts'
import { environmentsInOperation } from './environment-operations'
import { controlPlaneDisk } from './host-disk'
import { observeRegisteredEnvironments } from './observe'
import { isCopiedNightly, nightlyOffhostAlert } from './offhost-status'
import { operatorEmailConfig, sendOperatorEmail, type OperatorEmail, type OperatorEmailConfig, type SendOperatorEmail } from './operator-email'
import { clearOperatorStop } from './operator-stop'
import { probePublicAddress, type PublicAddressProbe } from './public-address'

export const REMINDER_MS = 24 * 60 * 60 * 1000
/** The mail service recognises a repeated key for 24 hours. The last retry stays an hour inside that. */
export const SAME_EMAIL_MS = 23 * 60 * 60 * 1000
/** One slow answer is not an outage. Everything else is certain the first time it is seen. */
const OUTAGE_CHECKS = 2
const STATE_ID = 'operator'

type ProblemKind = 'outage' | 'public' | 'backup' | 'offhost' | 'certificate' | 'disk'
type ProblemRow = typeof operatorAlertProblems.$inferSelect
type OnHold = (row: { environmentId: string | null, kind: string }) => boolean
export type Problem = { key: string, environmentId: string | null, kind: ProblemKind, title: string, detail: string }

const LOOK_FIRST: Record<ProblemKind, string> = {
  outage: 'Open this environment in the Control Plane. If the container is stopped, use Start. If it is missing or stuck, use Relaunch; both keep the data.',
  public: 'The app itself is healthy. Check the public web server on the host (sic-production-edge), the certificate and the DNS record.',
  backup: 'Open the Backup tab of this environment in the Control Plane and make a backup now.',
  offhost: 'Read offhost-status.txt on the host, then see "Off-host backup copy fails" in the troubleshooting guide.',
  certificate: 'See "Certificate alerts" in the production edge runbook.',
  disk: 'See which backups, images or logs fill the disk on the host. Never prune Docker and never remove volumes.',
}

export type AlertCheckDeps = {
  now: () => number
  observe: () => Promise<FleetEnvironment[]>
  /** Null when this machine serves no public addresses. */
  probePublic: ((hostname: string) => Promise<PublicAddressProbe>) | null
  certificates: (environments: readonly FleetEnvironment[], now: number) => OperatorAlert[]
  nightlyOffhost: (environments: readonly FleetEnvironment[], now: number) => OperatorAlert | null
  disk: () => Promise<{ warning: string | null, low: boolean }>
  inOperation: () => Set<string>
  env: NodeJS.Dict<string | undefined>
  send: SendOperatorEmail
}

export function liveAlertCheckDeps(db: Database): AlertCheckDeps {
  return {
    now: Date.now,
    observe: () => observeRegisteredEnvironments(db),
    probePublic: hasPublicEdge() ? probePublicAddress : null,
    certificates: (environments, now) => certificateAlerts(environments, { now }),
    nightlyOffhost: (environments, now) => nightlyOffhostAlert(environments, { now }),
    disk: controlPlaneDisk,
    inOperation: environmentsInOperation,
    env: process.env,
    send: sendOperatorEmail,
  }
}

function isOutage(kind: string) {
  return kind === 'outage' || kind === 'public'
}

function isConfirmed(row: ProblemRow) {
  return row.failedChecks >= (isOutage(row.kind) ? OUTAGE_CHECKS : 1)
}

/** Short enough for a phone, and always a single line. */
function who(env: FleetEnvironment) {
  const name = env.customer.displayName.replace(/\s+/g, ' ').trim()
  return name.length > 40 ? `${name.slice(0, 39)}…` : name
}

/** What the check saw, in words that cannot hold an address, a path or a key. */
function outageDetail(env: FleetEnvironment) {
  if (env.status === 'missing') {
    return 'The app container does not exist.'
  }
  if (env.status === 'stopped') {
    return 'The app container is stopped, and it was not stopped from the Control Plane.'
  }
  if (env.status === 'unknown') {
    return 'Docker did not answer, so the state of the app is unknown.'
  }
  const error = env.healthError || ''
  if (/^HTTP \d{3}$/.test(error)) {
    return `The app is running but its health check answered ${error}.`
  }
  return error.startsWith('health body')
    ? 'The app is running but reports that it or its database is not healthy.'
    : 'The app is running but its health check did not answer.'
}

function toProblem(alert: OperatorAlert, env: FleetEnvironment | undefined): Problem | null {
  const problem = (kind: ProblemKind, key: string, title: string, detail: string): Problem => (
    { key: `${key}:${env?.id || 'server'}`, environmentId: env?.id || null, kind, title, detail }
  )
  if (alert.kind === 'outage' && env) {
    return problem('outage', 'outage', `${who(env)} site down`, outageDetail(env))
  }
  if (alert.kind === 'backup' && env) {
    // The failure text can hold paths, so only the fact is emailed.
    const [title, detail] = env.backupFailedAt
      ? ['backup failed', `The Control Plane backup failed at ${utc(env.backupFailedAt)}. ${env.lastBackup ? `The last good one is from ${utc(env.lastBackup.createdAt)}.` : 'There is no good one yet.'}`]
      : /backup failed/i.test(alert.message)
        ? ['backup failed', 'The app reports that its last backup failed.']
        : env.lastBackup
          ? ['backup is old', `The last backup is from ${utc(env.lastBackup.createdAt)}.`]
          : ['has no backup', 'The Control Plane has no backup of this environment.']
    return problem('backup', 'backup', `${who(env)} ${title}`, detail)
  }
  if (alert.kind === 'certificate') {
    return env
      ? problem('certificate', 'certificate', `${who(env)} certificate problem`, alert.message.replace(String(env.publicHostname), 'The'))
      : problem('certificate', 'certificate', 'Certificate renewal problem', alert.message.split(' Check ')[0]!.replace(/;.*$/, '.'))
  }
  if (alert.kind === 'offhost' && !env) {
    return problem('offhost', 'offhost', 'Nightly off-host copy failed', alert.message)
  }
  if (alert.kind === 'disk') {
    return problem('disk', 'disk', 'Low disk space on the server', alert.message)
  }
  // Release differences, failed provisioning and a manual backup without an off-host copy stay on the page.
  return null
}

/** The problems worth an email right now, by the same rules as "Needs attention". One per key. */
async function findProblems(environments: readonly FleetEnvironment[], nightly: OperatorAlert | null, deps: AlertCheckDeps, now: number) {
  const disk = await deps.disk()
  const alerts = operatorAlerts(environments, disk.low ? disk.warning : null, [
    ...deps.certificates(environments, now),
    ...(nightly ? [nightly] : []),
  ], now)
  const byId = new Map(environments.map(env => [env.id, env]))
  const problems = new Map<string, Problem>()
  for (const alert of alerts) {
    const problem = toProblem(alert, alert.environmentId ? byId.get(alert.environmentId) : undefined)
    if (problem) {
      problems.set(problem.key, problem)
    }
  }
  const { probePublic } = deps
  if (probePublic) {
    await Promise.all(environments.map(async (env) => {
      if (env.lifecycleStatus !== 'ready' || env.status !== 'healthy' || !env.publicHostname) {
        return
      }
      const probe = await probePublic(env.publicHostname)
      if (!probe.ok) {
        // Same key as an app outage: for the customer it is one outage, whichever part is down.
        const key = `outage:${env.id}`
        problems.set(key, {
          key,
          environmentId: env.id,
          kind: 'public',
          title: `${who(env)} site not reachable`,
          detail: `The app is healthy but its public address did not answer over HTTPS: ${probe.saw || 'no answer'}.`,
        })
      }
    }))
  }
  return problems
}

function utc(value: string | number) {
  return `${new Date(value).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export function lasted(ms: number) {
  const units: [number, string][] = [[86_400_000, 'day'], [3_600_000, 'hour'], [60_000, 'minute']]
  const [size, name] = units.find(([unit]) => ms >= unit * (unit === 60_000 ? 1 : 2)) || units[2]!
  const count = Math.max(1, Math.floor(ms / size))
  return `${count} ${name}${count === 1 ? '' : 's'}`
}

type Phase = 'start' | 'reminder' | 'end'
type Message = { row: ProblemRow, phase: Phase }

/** `unconfirmed` holds the problems whose earlier email may have arrived without the Control Plane hearing so. */
export function buildAlertEmail(messages: readonly Message[], now: number, unconfirmed: ReadonlySet<string> = new Set()): OperatorEmail {
  const order = { start: 0, reminder: 1, end: 2 }
  const sorted = [...messages].sort((left, right) => order[left.phase] - order[right.phase])
  const heading = ({ row, phase }: Message) => {
    if (phase === 'end') {
      return `${row.endReason === 'fixed' ? 'Fixed' : 'No longer checked'}: ${row.title}`
    }
    return phase === 'reminder' ? `Still: ${row.title}` : row.title
  }
  const blocks = sorted.map((message) => {
    const { row, phase } = message
    const lines = [heading(message)]
    if (phase === 'end') {
      const endedAt = String(row.endedAt)
      lines.push(
        `Started: ${utc(row.startedAt)}`,
        `Over: ${utc(endedAt)}. It lasted ${lasted(Date.parse(endedAt) - Date.parse(row.startedAt))}.`,
        row.endReason === 'fixed'
          ? `It was: ${row.detail}`
          : 'The environment was stopped or retired, so it is not checked any more.',
      )
    } else {
      lines.push(
        `Since: ${utc(row.startedAt)}${phase === 'reminder' ? ` (${lasted(now - Date.parse(row.startedAt))})` : ''}`,
        `What the check saw: ${row.detail}`,
        `Look at first: ${LOOK_FIRST[row.kind as ProblemKind]}`,
      )
    }
    if (unconfirmed.has(row.id)) {
      lines.push('An earlier email about this may already have reached you. The mail service did not confirm it.')
    }
    return lines.join('\n')
  })
  const more = sorted.length - 1
  return {
    subject: `${heading(sorted[0]!)}${more ? ` and ${more} more` : ''}`,
    text: [...blocks, 'Sent by the Nuxxion Control Plane.'].join('\n\n'),
  }
}

export async function alertState(db: Database) {
  const [state] = await db.select().from(operatorAlertState).where(eq(operatorAlertState.id, STATE_ID)).limit(1)
  return state ?? null
}

async function saveState(db: Database, values: Partial<typeof operatorAlertState.$inferInsert>) {
  await db.insert(operatorAlertState).values({ id: STATE_ID, ...values })
    .onConflictDoUpdate({ target: operatorAlertState.id, set: values })
}

const iso = (ms: number) => new Date(ms).toISOString()

async function updateRow(db: Database, id: string, values: Partial<ProblemRow>) {
  await db.update(operatorAlertProblems).set(values).where(eq(operatorAlertProblems.id, id))
}

async function deleteRow(db: Database, id: string) {
  await db.delete(operatorAlertProblems).where(eq(operatorAlertProblems.id, id))
}

/** One check: look, store what changed, then send one email for everything that is due. */
export async function runAlertCheck(db: Database, deps: AlertCheckDeps = liveAlertCheckDeps(db)) {
  const busyBefore = deps.inOperation()
  const state = await alertState(db)
  const all = await deps.observe()
  const watched = all.filter(isWatchedProduction)
  // The nightly job also copies stopped environments. When only those are left, a failed copy stays on the page.
  const found = await findProblems(watched, deps.nightlyOffhost(watched, deps.now()), deps, deps.now())
  // Read again: an operation may have started, or finished, while the checks were running.
  const busy = new Set([...busyBefore, ...deps.inOperation()])
  for (const env of watched) {
    if (env.lifecycleStatus === 'provisioning') {
      busy.add(env.id)
    }
  }
  for (const env of all) {
    // Running again by any route, also from the host: a later stop needs its own mark.
    if (env.operatorStoppedAt && env.runtime === 'running' && !busy.has(env.id)) {
      await clearOperatorStop(db, env.id, env.operatorStoppedAt)
    }
  }
  const copied = watched.filter(isCopiedNightly)
  const copiesHeld = copied.length > 0 && copied.every(env => busy.has(env.id))
  /** News about an environment waits for its operation; news about the nightly copy when that is true for all it copies. */
  const onHold: OnHold = row => row.environmentId ? busy.has(row.environmentId) : row.kind === 'offhost' && copiesHeld
  const failedProvision = new Set(watched.filter(env => env.lifecycleStatus === 'failed').map(env => env.id))
  const watchedIds = new Set(watched.map(env => env.id))
  const now = deps.now()

  const previousCheckAt = Date.parse(state?.lastCheckAt || '')
  const inARow = now - previousCheckAt <= ALERT_CHECK_STALE_MS
  const open = (await db.select().from(operatorAlertProblems)).filter(row => !row.endedAt)
  for (const row of open) {
    const problem = found.get(row.problemKey)
    found.delete(row.problemKey)
    const told = Boolean(row.attemptedAt)
    if (onHold(row)) {
      // An announced problem waits for the operation to finish. A half-counted outage starts over.
      if (!told && isOutage(row.kind)) {
        await deleteRow(db, row.id)
      }
      continue
    }
    if (row.environmentId && failedProvision.has(row.environmentId)) {
      // It was live before and the retry failed: nothing says the problem is over.
      continue
    }
    if (problem) {
      const restart = !inARow && !isConfirmed(row)
      await updateRow(db, row.id, {
        kind: problem.kind,
        title: problem.title,
        detail: problem.detail,
        failedChecks: restart ? 1 : row.failedChecks + 1,
        startedAt: restart ? iso(now) : row.startedAt,
      })
      continue
    }
    if (!told) {
      await deleteRow(db, row.id)
      continue
    }
    const stillWatched = row.environmentId ? watchedIds.has(row.environmentId) : row.kind !== 'offhost' || copied.length > 0
    await updateRow(db, row.id, { endedAt: iso(now), endReason: stillWatched ? 'fixed' : 'not_watched' })
  }
  for (const problem of found.values()) {
    if (onHold(problem) || (problem.environmentId && failedProvision.has(problem.environmentId))) {
      continue
    }
    const { key, ...rest } = problem
    await db.insert(operatorAlertProblems).values({
      id: createStableId(),
      problemKey: key,
      ...rest,
      startedAt: iso(now),
      failedChecks: 1,
    })
  }
  await saveState(db, { lastCheckAt: iso(now) })
  return await sendDueEmail(db, deps, now, onHold)
}

type StoredEmail = typeof operatorAlertEmails.$inferSelect

function reported(email: StoredEmail) {
  return JSON.parse(email.problems) as { id: string, phase: Phase }[]
}

async function sendDueEmail(db: Database, deps: AlertCheckDeps, now: number, onHold: OnHold) {
  const { config } = operatorEmailConfig(deps.env)
  let [unsent] = await db.select().from(operatorAlertEmails).limit(1)
  if (!config) {
    // Nobody to tell. A problem in an email that may have arrived is kept, so its end can still be reported.
    const kept = new Set(unsent ? reported(unsent).map(item => item.id) : [])
    for (const row of await db.select().from(operatorAlertProblems)) {
      if (row.endedAt && !kept.has(row.id)) {
        await deleteRow(db, row.id)
      }
    }
    return { sent: false }
  }
  const unconfirmed = new Set<string>()
  if (unsent && now - Date.parse(unsent.createdAt) >= SAME_EMAIL_MS) {
    // Sent once more it could arrive twice. It counts as told, so an open problem goes on with its daily reminder,
    // and news of an end goes into a new email that says so.
    for (const { id } of reported(unsent)) {
      unconfirmed.add(id)
    }
    await db.batch([
      ...countAsTold(db, unsent, unsent.createdAt),
      db.delete(operatorAlertEmails).where(eq(operatorAlertEmails.id, unsent.id)),
    ])
    unsent = undefined
  }
  if (unsent) {
    const ids = reported(unsent).map(item => item.id)
    if ((await db.select().from(operatorAlertProblems).where(inArray(operatorAlertProblems.id, ids))).some(onHold)) {
      return { sent: false }
    }
  }
  // An email that may have arrived is finished first, unchanged. Newer news goes in the next one.
  if (unsent && !await deliver(db, deps, unsent, config, now)) {
    return { sent: false }
  }
  const messages = dueMessages(await db.select().from(operatorAlertProblems), now, onHold)
  if (messages.length === 0) {
    return { sent: Boolean(unsent) }
  }
  const email: StoredEmail = {
    id: createStableId(),
    sender: config.from,
    recipient: config.to,
    ...buildAlertEmail(messages, now, unconfirmed),
    problems: JSON.stringify(messages.map(({ row, phase }) => ({ id: row.id, phase }))),
    createdAt: iso(now),
  }
  const starting = messages.filter(({ row, phase }) => phase === 'start' && !row.attemptedAt).map(({ row }) => row.id)
  await db.batch([
    db.insert(operatorAlertEmails).values(email),
    db.update(operatorAlertProblems).set({ attemptedAt: iso(now) }).where(inArray(operatorAlertProblems.id, starting)),
  ])
  return { sent: await deliver(db, deps, email, config, now) }
}

function dueMessages(rows: readonly ProblemRow[], now: number, onHold: OnHold) {
  const messages: Message[] = []
  for (const row of rows) {
    if (onHold(row)) {
      continue
    } else if (row.endedAt) {
      messages.push({ row, phase: 'end' })
    } else if (!row.announcedAt) {
      if (isConfirmed(row)) {
        messages.push({ row, phase: 'start' })
      }
    } else if (now - Date.parse(row.lastEmailAt || row.announcedAt) >= REMINDER_MS) {
      messages.push({ row, phase: 'reminder' })
    }
  }
  return messages
}

function idsIn(email: StoredEmail, phase: Phase) {
  return reported(email).filter(item => item.phase === phase).map(item => item.id)
}

function countAsTold(db: Database, email: StoredEmail, at: string) {
  return [
    db.update(operatorAlertProblems).set({ announcedAt: at, lastEmailAt: at }).where(inArray(operatorAlertProblems.id, idsIn(email, 'start'))),
    db.update(operatorAlertProblems).set({ lastEmailAt: at }).where(inArray(operatorAlertProblems.id, idsIn(email, 'reminder'))),
  ] as const
}

/** Sends the stored email and, once it is out, records that for all its problems in one transaction. */
async function deliver(db: Database, deps: AlertCheckDeps, stored: StoredEmail, config: OperatorEmailConfig, now: number) {
  let email = stored
  if (email.sender !== config.from || email.recipient !== config.to) {
    // Another address is another email, and the service refuses a used key with a changed one.
    email = { ...stored, id: createStableId(), sender: config.from, recipient: config.to, createdAt: iso(now) }
    await db.update(operatorAlertEmails).set(email).where(eq(operatorAlertEmails.id, stored.id))
  }
  const result = await deps.send({ subject: email.subject, text: email.text }, config, { idempotencyKey: email.id })
  const done = db.delete(operatorAlertEmails).where(eq(operatorAlertEmails.id, email.id))
  if (!result.sent) {
    if (result.rejected) {
      // It certainly did not arrive, so the next check writes a new one with the news of that moment.
      await done
    }
    await saveState(db, { lastSendError: result.reason || 'unknown error' })
    return false
  }
  const at = iso(now)
  await db.batch([
    ...countAsTold(db, email, at),
    db.delete(operatorAlertProblems).where(inArray(operatorAlertProblems.id, idsIn(email, 'end'))),
    done,
  ])
  await saveState(db, { lastEmailAt: at, lastSendError: null })
  return true
}

export async function operatorAlertingStatus(
  db: Database,
  input: { now?: number, env?: NodeJS.Dict<string | undefined> } = {},
): Promise<OperatorAlertingStatus> {
  const { config, offReason } = operatorEmailConfig(input.env)
  const state = await alertState(db)
  const lastCheck = Date.parse(state?.lastCheckAt || '')
  return {
    enabled: Boolean(config),
    offReason,
    recipient: config?.to || null,
    lastCheckAt: state?.lastCheckAt || null,
    lastEmailAt: state?.lastEmailAt || null,
    lastSendError: state?.lastSendError || null,
    checkStale: !((input.now ?? Date.now()) - lastCheck <= ALERT_CHECK_STALE_MS),
  }
}

/** Everything "Needs attention" shows. The public address comes from the last check, so the page stays quick. */
export async function needsAttentionAlerts(db: Database, environments: readonly FleetEnvironment[]) {
  const disk = await controlPlaneDisk()
  const nightly = nightlyOffhostAlert(environments)
  const healthy = new Map(environments.filter(env => env.status === 'healthy').map(env => [env.id, env]))
  const unreachable = (await db.select().from(operatorAlertProblems)).flatMap((row): OperatorAlert[] => {
    const env = healthy.get(row.environmentId || '')
    return env && row.kind === 'public' && !row.endedAt && isConfirmed(row)
      ? [{ kind: 'outage', environmentId: env.id, message: `${env.headline}: ${row.detail}` }]
      : []
  })
  return {
    diskWarning: disk.warning,
    alerts: operatorAlerts(environments, disk.warning, [
      ...unreachable,
      ...certificateAlerts(environments),
      ...(nightly ? [nightly] : []),
    ]),
  }
}
