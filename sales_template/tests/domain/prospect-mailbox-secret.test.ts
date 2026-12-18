import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readAppSetting, upsertAppSetting } from '@crm/core/server/services/app-settings'
import { PROSPECT_DESK_SETTING_KEY } from '../../shared/utils/prospect-desk'
import { readProspectDeskConfig, saveProspectDeskInternal, sealStoredMailboxPassword, writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { isSealed, openSecret, sealSecret } from '../../server/services/secret-box'
import { openTestDatabase } from '../helpers/db'

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined
const saved = { session: process.env.NUXT_SESSION_PASSWORD, key: process.env.PROSPECT_SECRET_KEY }

beforeEach(() => {
  process.env.NUXT_SESSION_PASSWORD = 'test-session-secret-at-least-32-characters-long'
  delete process.env.PROSPECT_SECRET_KEY
})

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
  restore('NUXT_SESSION_PASSWORD', saved.session)
  restore('PROSPECT_SECRET_KEY', saved.key)
})

function restore(name: 'NUXT_SESSION_PASSWORD' | 'PROSPECT_SECRET_KEY', value: string | undefined) {
  if (value == null) {
    if (name === 'NUXT_SESSION_PASSWORD') {
      delete process.env.NUXT_SESSION_PASSWORD
    } else {
      delete process.env.PROSPECT_SECRET_KEY
    }
  } else {
    process.env[name] = value
  }
}

async function storedPassword() {
  const row = await readAppSetting(dbHandle!.db, PROSPECT_DESK_SETTING_KEY)
  return JSON.parse(row!.value).mailboxPassword as string
}

describe('mailbox password at rest', () => {
  it('seals and opens a value; a changed secret reads as empty', () => {
    const sealed = sealSecret('abcd efgh ijkl mnop')
    expect(isSealed(sealed)).toBe(true)
    expect(sealed).not.toContain('abcd')
    expect(sealSecret('abcd efgh ijkl mnop')).not.toBe(sealed)
    expect(openSecret(sealed)).toBe('abcd efgh ijkl mnop')
    expect(sealSecret(sealed)).toBe(sealed)
    expect(openSecret('plain-old')).toBe('plain-old')
    process.env.NUXT_SESSION_PASSWORD = 'a-different-secret-entirely-32-characters'
    expect(openSecret(sealed)).toBe('')
  })

  it('is stored encrypted on save and read back as the password', async () => {
    dbHandle = await openTestDatabase()
    const view = await writeProspectDeskConfig(dbHandle.db, { enabled: true, mailboxPassword: 'app-password-1' }, null)
    expect(view).not.toHaveProperty('mailboxPassword')
    expect(view.passwordSet).toBe(true)
    expect(isSealed(await storedPassword())).toBe(true)
    expect((await readProspectDeskConfig(dbHandle.db)).mailboxPassword).toBe('app-password-1')
    // A save without a new password keeps the old one, still sealed.
    await writeProspectDeskConfig(dbHandle.db, { fromName: 'Nuxxion' }, null)
    expect(isSealed(await storedPassword())).toBe(true)
    expect((await readProspectDeskConfig(dbHandle.db)).mailboxPassword).toBe('app-password-1')
    // The sender's own saves (pause and resume) seal too.
    const config = await readProspectDeskConfig(dbHandle.db)
    await saveProspectDeskInternal(dbHandle.db, { ...config, senderPaused: true, senderPausedReason: 'test' }, null)
    expect(isSealed(await storedPassword())).toBe(true)
  })

  it('seals a password saved before encryption, touching nothing else', async () => {
    dbHandle = await openTestDatabase()
    const legacy = { enabled: true, fromName: 'Nuxxion', postalAddress: '', mailboxPassword: 'old-plain', practiceStates: ['TX'] }
    await upsertAppSetting(dbHandle.db, PROSPECT_DESK_SETTING_KEY, JSON.stringify(legacy), null)
    expect(await sealStoredMailboxPassword(dbHandle.db)).toBe(true)
    const row = JSON.parse((await readAppSetting(dbHandle.db, PROSPECT_DESK_SETTING_KEY))!.value)
    expect(isSealed(row.mailboxPassword)).toBe(true)
    expect({ ...row, mailboxPassword: 'x' }).toEqual({ ...legacy, mailboxPassword: 'x' })
    expect((await readProspectDeskConfig(dbHandle.db)).mailboxPassword).toBe('old-plain')
    expect(await sealStoredMailboxPassword(dbHandle.db)).toBe(false)
  })

  it('leaves values alone where the server has no secret (a laptop)', async () => {
    delete process.env.NUXT_SESSION_PASSWORD
    dbHandle = await openTestDatabase()
    await writeProspectDeskConfig(dbHandle.db, { enabled: true, mailboxPassword: 'laptop' }, null)
    expect(await storedPassword()).toBe('laptop')
    expect(await sealStoredMailboxPassword(dbHandle.db)).toBe(false)
  })
})
