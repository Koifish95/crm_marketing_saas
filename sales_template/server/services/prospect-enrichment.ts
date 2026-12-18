import { normalizeEmailAddress, registrableDomain } from '../../shared/utils/prospect'
import { isFreeMailAddress, type EmailEvidence } from '../../shared/utils/prospect-desk'

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi
const MAILTO_PATTERN = /mailto:([^"'?\s>]+)/gi
const TEL_PATTERN = /tel:([^"'?\s>]+)/gi

const IGNORED_EMAIL_HOSTS = [
  'example.com',
  'sentry.io',
  'wixpress.com',
  'wix.com',
  'godaddy.com',
  'schema.org',
  'cloudflare.com',
]

// Longest-match robots.txt rules for "User-agent: *": Allow beats Disallow of the same
// length, an empty Disallow allows everything. Enough for a homepage and a contact page.
export function robotsAllowsPath(robotsText: string, path: string) {
  let applies = false
  let inGroup = false
  let best: { length: number, allow: boolean } | null = null
  for (const raw of robotsText.split(/\r?\n/)) {
    const line = raw.split('#')[0]?.trim() ?? ''
    if (!line) {
      continue
    }
    const separator = line.indexOf(':')
    if (separator < 1) {
      continue
    }
    const key = line.slice(0, separator).trim().toLowerCase()
    const value = line.slice(separator + 1).trim()
    if (key === 'user-agent') {
      // Consecutive User-agent lines share one group.
      applies = inGroup ? applies || value === '*' : value === '*'
      inGroup = true
      continue
    }
    inGroup = false
    if (!applies || (key !== 'allow' && key !== 'disallow') || !value) {
      continue
    }
    const prefix = value.replace(/\*.*$/, '').replace(/\$$/, '')
    if (!path.startsWith(prefix)) {
      continue
    }
    const allow = key === 'allow'
    if (!best || prefix.length > best.length || (prefix.length === best.length && allow)) {
      best = { length: prefix.length, allow }
    }
  }
  return best ? best.allow : true
}

export function robotsAllowsHomepage(robotsText: string) {
  return robotsAllowsPath(robotsText, '/')
}

const CONTACT_LINK_PATTERN = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
const CONTACT_WORDS = /contact|get in touch|reach us|request a quote|free estimate/i
export const CONTACT_FALLBACK_PATHS = ['/contact', '/contact-us']
export const MAX_CONTACT_PAGES = 2

// Up to two same-site pages that look like the contact page: links whose address or text
// says contact; failing that, the usual /contact paths.
export function contactPageUrls(html: string, pageUrl: string) {
  const base = new URL(pageUrl)
  const host = base.hostname.toLowerCase().replace(/^www\./, '')
  const found: string[] = []
  const add = (url: URL) => {
    url.hash = ''
    const text = url.toString()
    if (url.toString() !== base.toString() && !found.includes(text)) {
      found.push(text)
    }
  }
  for (const match of html.matchAll(CONTACT_LINK_PATTERN)) {
    const href = match[1]?.trim() ?? ''
    const label = (match[2] ?? '').replace(/<[^>]*>/g, ' ')
    if (!CONTACT_WORDS.test(href) && !CONTACT_WORDS.test(label)) {
      continue
    }
    try {
      const url = new URL(href, base)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.toLowerCase().replace(/^www\./, '') === host) {
        add(url)
      }
    } catch {
      // Not a usable link.
    }
    if (found.length >= MAX_CONTACT_PAGES) {
      return found
    }
  }
  if (!found.length) {
    for (const path of CONTACT_FALLBACK_PATHS) {
      add(new URL(path, base))
    }
  }
  return found.slice(0, MAX_CONTACT_PAGES)
}

function cleanEmail(value: string) {
  const email = normalizeEmailAddress(value)
  if (!email || email.endsWith('.png') || email.endsWith('.jpg') || email.endsWith('.webp') || email.endsWith('.svg')) {
    return null
  }
  const host = email.split('@')[1] ?? ''
  if (IGNORED_EMAIL_HOSTS.some(ignored => host === ignored || host.endsWith(`.${ignored}`))) {
    return null
  }
  if (email.startsWith('noreply@') || email.startsWith('no-reply@')) {
    return null
  }
  return email
}

function cleanPhone(value: string) {
  const decoded = decodeURIComponent(value).trim()
  const digits = decoded.replace(/\D+/g, '')
  if (digits.length < 10) {
    return null
  }
  return decoded
}

const NAME_WINDOW = 300

// Words that say what kind of business it is, not which one. A page that only shares
// these with the name is not evidence that it is that business's page.
const GENERIC_NAME_WORDS = new Set([
  'martial', 'arts', 'academy', 'dojo', 'center', 'centre', 'studio', 'studios',
  'services', 'service', 'company', 'group', 'solutions', 'enterprises', 'professional', 'professionals',
  'landscaping', 'landscape', 'lawn', 'care', 'cleaning', 'cleaners', 'maid', 'maids', 'janitorial',
  'junk', 'removal', 'hauling', 'plumbing', 'plumber', 'drain', 'heating', 'cooling', 'air', 'hvac',
  'electric', 'electrical', 'electrician', 'roofing', 'roofers', 'painting', 'painters', 'construction',
  'contracting', 'contractors', 'handyman', 'remodeling', 'pest', 'control', 'auto', 'repair', 'detailing',
  'salon', 'beauty', 'fitness', 'utah', 'home', 'pros', 'pro',
])

export function businessNameTokens(businessName: string) {
  return businessName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(token => token.length >= 4 && !GENERIC_NAME_WORDS.has(token))
}

export const academyNameTokens = businessNameTokens

export type FoundEmail = { address: string, evidence: EmailEvidence }

export function extractPublicContacts(html: string, businessName = '') {
  const found = new Map<string, EmailEvidence>()
  const phones = new Set<string>()
  const tokens = businessNameTokens(businessName)
  const lower = html.toLowerCase()
  for (const match of html.matchAll(MAILTO_PATTERN)) {
    const email = cleanEmail(match[1] ?? '')
    if (email) {
      found.set(email, 'mailto')
    }
  }
  for (const match of html.matchAll(EMAIL_PATTERN)) {
    const at = match.index ?? 0
    // A match glued to another "@" is a malformed address, not a clean one.
    if (html[at - 1] === '@' || html[at + match[0].length] === '@') {
      continue
    }
    const email = cleanEmail(match[0] ?? '')
    if (!email || found.get(email) === 'mailto') {
      continue
    }
    const around = lower.slice(Math.max(0, at - NAME_WINDOW), at + match[0].length + NAME_WINDOW)
    const near = tokens.some(token => around.includes(token))
    if (near || !found.has(email)) {
      found.set(email, near ? 'near_name' : 'page')
    }
  }
  for (const match of html.matchAll(TEL_PATTERN)) {
    const phone = cleanPhone(match[1] ?? '')
    if (phone) {
      phones.add(phone)
    }
  }
  const candidates: FoundEmail[] = [...found].map(([address, evidence]) => ({ address, evidence }))
  return {
    emails: candidates.map(candidate => candidate.address),
    candidates,
    phones: [...phones],
  }
}

// Best address for a site: its own domain first, then a free-mail address with real
// evidence, then another business's address, then a free-mail address with none.
export function chooseSiteEmail(candidates: FoundEmail[], website: string) {
  const domain = registrableDomain(website)
  const rank = (candidate: FoundEmail) => {
    const host = candidate.address.split('@')[1] ?? ''
    if (domain && (host === domain || host.endsWith(`.${domain}`))) {
      return 0
    }
    if (isFreeMailAddress(candidate.address)) {
      return candidate.evidence === 'mailto' || candidate.evidence === 'near_name' ? 1 : 3
    }
    return 2
  }
  return [...candidates].sort((left, right) => rank(left) - rank(right))[0] ?? null
}

export function pageMentionsBusiness(html: string, businessName: string) {
  const text = html.toLowerCase()
  const tokens = businessNameTokens(businessName)
  if (!tokens.length) {
    return true
  }
  return tokens.some(token => text.includes(token))
}

export const pageMentionsAcademy = pageMentionsBusiness
