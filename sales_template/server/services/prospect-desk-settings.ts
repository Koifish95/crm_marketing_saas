import { ensureAppSettings, readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import { eq, sql } from 'drizzle-orm'
import { createError } from 'h3'
import type { Database } from '../database'
import { getDatabaseUrl } from '../database'
import { appSettings } from '../database/schema'
import { canSeal, isSealed, openSecret, sealSecret } from './secret-box'
import {
  PROSPECT_DESK_SETTING_KEY,
  baseProspectDeskConfig,
  isLocalDogfoodDatabase,
  normalizeProspectDeskConfig,
  unknownTemplateTokens,
  publicProspectDeskConfig,
  type ProspectDeskConfig,
  type PublicProspectDeskConfig,
} from '../../shared/utils/prospect-desk'
import { utcNowMs } from '../../shared/utils/time'

function defaultsFor(databaseUrl = getDatabaseUrl()) {
  return {
    ...baseProspectDeskConfig(),
    enabled: isLocalDogfoodDatabase(databaseUrl),
  }
}

export async function readProspectDeskConfig(db: Database, databaseUrl = getDatabaseUrl()): Promise<ProspectDeskConfig> {
  const defaults = defaultsFor(databaseUrl)
  await ensureAppSettings(db, [{
    key: PROSPECT_DESK_SETTING_KEY,
    value: JSON.stringify(defaults),
  }])
  const row = await readAppSetting(db, PROSPECT_DESK_SETTING_KEY)
  try {
    const parsed = row ? JSON.parse(row.value) as Partial<ProspectDeskConfig> : defaults
    const stored = String(parsed.mailboxPassword ?? defaults.mailboxPassword)
    const mailboxPassword = openSecret(stored)
    if (stored && !mailboxPassword) {
      console.warn('[prospect-desk] The saved mailbox password cannot be read (the server secret changed). Enter it again in Desk settings.')
    }
    // Rows saved before the start-sending step have no flag: a desk that could send then was
    // sending, and keeps sending. One that could not is held (normalize clears the flag).
    const sendingStarted = parsed.sendingStarted ?? true
    return normalizeProspectDeskConfig({ ...defaults, ...parsed, mailboxPassword, sendingStarted }, defaults)
  } catch {
    return defaults
  }
}

export async function writeProspectDeskConfig(
  db: Database,
  input: Partial<ProspectDeskConfig> & { mailboxPassword?: string },
  actorUserId: number | null,
): Promise<PublicProspectDeskConfig> {
  const unknown = unknownTemplateTokens(input.templates ?? [])
  if (unknown.length) {
    throw createError({ statusCode: 400, statusMessage: `Templates can only use {{business}}, {{city}}, {{address}} and {{unsubscribe}}. Remove ${unknown.join(', ')}.` })
  }
  const current = await readProspectDeskConfig(db)
  const password = input.mailboxPassword?.trim()
    ? input.mailboxPassword
    : current.mailboxPassword
  const next = normalizeProspectDeskConfig({
    ...current,
    ...input,
    mailboxPassword: password,
    senderPaused: current.senderPaused,
    senderPausedReason: current.senderPausedReason,
    // A save never starts sending. Only startProspectSending does.
    sendingStarted: current.sendingStarted,
    templates: input.templates ?? current.templates,
    practiceStates: input.practiceStates ?? current.practiceStates,
    targetCategories: input.targetCategories ?? current.targetCategories,
  })
  await upsertAppSetting(db, PROSPECT_DESK_SETTING_KEY, serializeConfig(next), actorUserId)
  return publicProspectDeskConfig(next)
}

// The stored form: the mailbox password sealed, everything else as is.
function serializeConfig(config: ProspectDeskConfig) {
  return JSON.stringify({ ...config, mailboxPassword: sealSecret(config.mailboxPassword) })
}

// Run at startup: a password saved before encryption is sealed in place. Returns true when
// it changed the stored row.
export async function sealStoredMailboxPassword(db: Database) {
  const row = await readAppSetting(db, PROSPECT_DESK_SETTING_KEY)
  if (!row || !canSeal()) {
    return false
  }
  let stored: Partial<ProspectDeskConfig>
  try {
    stored = JSON.parse(row.value) as Partial<ProspectDeskConfig>
  } catch {
    return false
  }
  if (!stored.mailboxPassword || isSealed(stored.mailboxPassword)) {
    return false
  }
  // Only the password field changes; the rest of the stored settings stay exactly as saved.
  await upsertAppSetting(db, PROSPECT_DESK_SETTING_KEY, JSON.stringify({ ...stored, mailboxPassword: sealSecret(stored.mailboxPassword) }), row.updatedByUserId ?? null)
  return true
}

export async function saveProspectDeskInternal(db: Database, config: ProspectDeskConfig, actorUserId: number | null) {
  const next = normalizeProspectDeskConfig(config)
  await upsertAppSetting(db, PROSPECT_DESK_SETTING_KEY, serializeConfig(next), actorUserId)
  return next
}

/**
 * The pause as an update not yet run, for a batch. It writes only the two pause fields of the row as it is then,
 * so settings saved while the desk was busy with the mail server are kept. The row exists once the desk has been read.
 */
export function pauseProspectDeskUpdate(db: Database, config: ProspectDeskConfig, reason: string) {
  const next = normalizeProspectDeskConfig({ ...config, senderPaused: true, senderPausedReason: reason })
  const update = db.update(appSettings)
    .set({
      value: sql`json_set(${appSettings.value}, '$.senderPaused', json('true'), '$.senderPausedReason', ${next.senderPausedReason})`,
      updatedAt: new Date(utcNowMs()),
      updatedByUserId: null,
    })
    .where(eq(appSettings.key, PROSPECT_DESK_SETTING_KEY))
  return { next, update }
}

export function toPublicProspectDeskConfig(config: ProspectDeskConfig) {
  return publicProspectDeskConfig(config)
}
