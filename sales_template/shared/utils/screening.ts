/** Website lead screening tiers. Nothing is dropped: spam is kept and hidden by default. */
export const LEAD_SCREENING_TIERS = ['real', 'suspicious', 'spam'] as const
export type LeadScreeningTier = typeof LEAD_SCREENING_TIERS[number]

export const LEAD_SCREENING_LABELS: Record<LeadScreeningTier, string> = {
  real: 'Real',
  suspicious: 'Suspicious',
  spam: 'Spam',
}

export function isLeadScreeningTier(value: unknown): value is LeadScreeningTier {
  return typeof value === 'string' && (LEAD_SCREENING_TIERS as readonly string[]).includes(value)
}

/** Parses the stored JSON reasons; anything unexpected becomes an empty list. */
export function parseScreeningReasons(value: string | null | undefined): string[] {
  if (!value) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export const LEAD_SCREENING_TONES: Record<LeadScreeningTier, 'success' | 'warning' | 'muted'> = {
  real: 'success',
  suspicious: 'warning',
  spam: 'muted',
}

export function leadScreeningLabel(value: string | null | undefined) {
  return isLeadScreeningTier(value) ? LEAD_SCREENING_LABELS[value] : 'Real'
}

export function leadScreeningTone(value: string | null | undefined) {
  return isLeadScreeningTier(value) ? LEAD_SCREENING_TONES[value] : 'success'
}
