import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { CallRequestInput } from '../shared/call-request'
import { HELD_FOR_REVIEW_LINE, PITCH_MARK, SALES_STRONG_PITCH, markPitchWording, toLeadIntakePayload } from '../server/utils/lead-intake'

// The Sales screening rules, read (never changed) from the Sales source so a drift fails here.
const salesSource = readFileSync(
  fileURLToPath(new URL('../../sales_template/server/services/lead-screening.ts', import.meta.url)),
  'utf8',
).replace(/\r\n/g, '\n')

function regexLiteral(literal: string) {
  const end = literal.lastIndexOf('/')
  return new RegExp(literal.slice(1, end), literal.slice(end + 1))
}

function salesRuleList(name: string) {
  const start = salesSource.indexOf(`const ${name}`)
  const block = salesSource.slice(start, salesSource.indexOf('\n]\n', start))
  return [...block.matchAll(/\['([^']+)',\s*(\/.+\/[a-z]*)\],/g)].map(([, label, literal]) => [label!, regexLiteral(literal!)] as const)
}

const salesStrong = salesRuleList('STRONG_PITCH')
const salesLink = regexLiteral(/const LINK = (\/.+\/[a-z]*)\n/.exec(salesSource)![1]!)

/** Mirrors the order of `screenLead` for a new sender: strong pitch is Spam, a link is Suspicious. */
function salesTier(message: string) {
  if (salesStrong.some(([, pattern]) => pattern.test(message))) {
    return 'spam'
  }
  return salesLink.test(message) ? 'suspicious' : 'not spam'
}

const base: CallRequestInput = {
  firstName: 'Jordan',
  lastName: 'Reyes',
  email: 'jordan@example.test',
  businessName: 'Example Lawn Care',
  businessType: 'Landscaping or lawn care',
  message: 'We miss calls during jobs.',
}

describe('Sales spam screening', () => {
  it('keeps the copy of the Sales strong-pitch rules identical to Sales', () => {
    expect(salesStrong.length).toBeGreaterThan(0)
    expect(SALES_STRONG_PITCH.map(([label, pattern]) => [label, pattern.source, pattern.flags]))
      .toEqual(salesStrong.map(([label, pattern]) => [label, pattern.source, pattern.flags]))
  })

  it('leaves an ordinary request unmarked and not spam', () => {
    const { message } = toLeadIntakePayload(base)
    expect(message).not.toContain(PITCH_MARK)
    expect(message).not.toContain(HELD_FOR_REVIEW_LINE)
    expect(salesTier(message)).toBe('not spam')
  })

  it.each([
    'We need a website redesign and more leads.',
    'Looking at SEO and lead generation, maybe a receptionist or answering service.',
    'Could you set it up for us so we can try it first? We want new customers.',
    'Our website design is old. Is there funding or a line of credit option?',
  ])('holds a genuine inquiry as Suspicious, never Spam: %s', (text) => {
    expect(salesTier(text)).toBe('spam')
    const { message } = toLeadIntakePayload({ ...base, message: text })
    expect(salesTier(message)).toBe('suspicious')
    expect(message.startsWith(HELD_FOR_REVIEW_LINE)).toBe(true)
    // Nothing removed: taking the marks out gives back the visitor's words, spacing aside.
    const restored = message.replaceAll(PITCH_MARK, '')
    for (const word of text.split(/[\s-]+/)) {
      expect(restored).toContain(word.slice(1))
    }
  })

  it('also marks pitch wording in the business name', () => {
    const { message } = toLeadIntakePayload({ ...base, businessName: 'Wasatch SEO Cleaning', message: '' })
    expect(salesTier(message)).toBe('suspicious')
    expect(message).toContain(`Business: Wasatch S${PITCH_MARK}EO Cleaning`)
  })

  it('marks every phrase with one visible mark each', () => {
    expect(markPitchWording('a website redesign, SEO and lead-gen')).toBe(`a website${PITCH_MARK}redesign, S${PITCH_MARK}EO and lead${PITCH_MARK}gen`)
  })
})
