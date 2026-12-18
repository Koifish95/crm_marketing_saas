import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

// Encrypts small secrets kept in the database (the outreach mailbox password) with
// AES-256-GCM. The key comes from a server-only secret every environment already has:
// PROSPECT_SECRET_KEY when set, else NUXT_SESSION_PASSWORD. Without either (a local
// laptop), values stay as they are.
const PREFIX = 'enc:v1:'
const SALT = 'nuxxion-prospect-mailbox-v1'

let cached: { secret: string, key: Buffer } | null = null

function secretKey() {
  const secret = process.env.PROSPECT_SECRET_KEY?.trim() || process.env.NUXT_SESSION_PASSWORD?.trim() || ''
  if (!secret) {
    return null
  }
  if (cached?.secret !== secret) {
    cached = { secret, key: scryptSync(secret, SALT, 32) }
  }
  return cached.key
}

export function isSealed(value: string | null | undefined) {
  return Boolean(value?.startsWith(PREFIX))
}

export function canSeal() {
  return Boolean(secretKey())
}

export function sealSecret(value: string) {
  const key = secretKey()
  if (!value || !key || isSealed(value)) {
    return value
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return `${PREFIX}${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${body.toString('base64')}`
}

// A sealed value that cannot be opened (the secret changed) reads as empty, so the
// owner is asked for the password again instead of the app sending with garbage.
export function openSecret(value: string) {
  if (!isSealed(value)) {
    return value
  }
  const key = secretKey()
  const [iv, tag, body] = value.slice(PREFIX.length).split(':')
  if (!key || !iv || !tag || !body) {
    return ''
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    return ''
  }
}
