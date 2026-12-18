// Business categories the prospect desk can search OpenStreetMap for. Each selector is one
// Overpass filter and the same test in code, so the query and the filter cannot drift apart.
// Patterns are plain alternations (valid as Overpass POSIX regex and as JavaScript RegExp).

export type CategorySelector = {
  key: string
  pattern: string
}

export type ProspectCategory = {
  id: string
  label: string
  selectors: CategorySelector[]
  // Shops are skipped unless the category is about shops.
  allowShop?: boolean
}

export const PROSPECT_CATEGORIES: ProspectCategory[] = [
  {
    id: 'landscaping',
    label: 'Landscaping and lawn care',
    selectors: [
      { key: 'craft', pattern: '^(gardener|landscaper)$' },
      { key: 'office', pattern: '^landscap' },
      { key: 'name', pattern: 'landscap|lawn care|lawn service|tree service|sprinkler' },
    ],
  },
  {
    id: 'cleaning',
    label: 'Cleaning',
    selectors: [
      { key: 'craft', pattern: '^(cleaning|window_cleaner)$' },
      { key: 'office', pattern: '^cleaning$' },
      { key: 'name', pattern: 'cleaning service|house cleaning|maid service|maids|janitorial|carpet clean|window clean|pressure wash' },
    ],
  },
  {
    id: 'junk_removal',
    label: 'Junk removal and hauling',
    selectors: [
      { key: 'office', pattern: '^moving_company$' },
      { key: 'name', pattern: 'junk|hauling|haul away|dumpster|removal' },
    ],
  },
  {
    id: 'plumbing',
    label: 'Plumbing',
    selectors: [
      { key: 'craft', pattern: '^plumber$' },
      { key: 'name', pattern: 'plumbing|plumber|drain' },
    ],
  },
  {
    id: 'hvac',
    label: 'Heating and air',
    selectors: [
      { key: 'craft', pattern: '^(hvac|heating_engineer)$' },
      { key: 'name', pattern: 'heating|air conditioning|hvac|furnace' },
    ],
  },
  {
    id: 'electrical',
    label: 'Electrical',
    selectors: [
      { key: 'craft', pattern: '^electrician$' },
      { key: 'name', pattern: 'electric(al)? (service|contractor)|electrician' },
    ],
  },
  {
    id: 'roofing',
    label: 'Roofing',
    selectors: [
      { key: 'craft', pattern: '^roofer$' },
      { key: 'name', pattern: 'roofing' },
    ],
  },
  {
    id: 'painting',
    label: 'Painting',
    selectors: [
      { key: 'craft', pattern: '^painter$' },
      { key: 'name', pattern: 'painting (co|company|service|contractor)|painters' },
    ],
  },
  {
    id: 'construction',
    label: 'Contractors and handyman',
    selectors: [
      { key: 'craft', pattern: '^(carpenter|builder|tiler|floorer|plasterer)$' },
      { key: 'office', pattern: '^contractor$' },
      { key: 'name', pattern: 'handyman|remodel|construction|contracting' },
    ],
  },
  {
    id: 'pest_control',
    label: 'Pest control',
    selectors: [
      { key: 'craft', pattern: '^pest_control$' },
      { key: 'name', pattern: 'pest control|exterminat' },
    ],
  },
  {
    id: 'auto',
    label: 'Auto repair and detailing',
    allowShop: true,
    selectors: [
      { key: 'shop', pattern: '^(car_repair|tyres)$' },
      { key: 'amenity', pattern: '^car_wash$' },
      { key: 'name', pattern: 'auto repair|detailing|collision' },
    ],
  },
  {
    id: 'beauty',
    label: 'Salons and beauty',
    allowShop: true,
    selectors: [
      { key: 'shop', pattern: '^(hairdresser|beauty|massage)$' },
    ],
  },
  {
    id: 'fitness',
    label: 'Gyms and fitness studios',
    selectors: [
      { key: 'leisure', pattern: '^fitness_centre$' },
      { key: 'name', pattern: 'fitness|crossfit|yoga|pilates' },
    ],
  },
  {
    id: 'martial_arts',
    label: 'Martial arts',
    selectors: [
      { key: 'sport', pattern: 'martial_arts|judo|karate|taekwondo|aikido|kendo|brazilian_jiu_jitsu|jiu_jitsu|kickboxing|muay_thai|kung_fu|wushu|hapkido|krav_maga|capoeira|boxing' },
      { key: 'amenity', pattern: '^dojo$' },
      { key: 'name', pattern: 'martial arts|dojo|jiu[- ]?jitsu|karate|taekwondo|tae kwon do|brazilian jiu' },
    ],
  },
]

export const PROSPECT_CATEGORY_IDS = PROSPECT_CATEGORIES.map(category => category.id)

// Local service businesses, the website + Sales package's market.
export const DEFAULT_PROSPECT_CATEGORIES = [
  'landscaping',
  'cleaning',
  'junk_removal',
  'plumbing',
  'hvac',
  'electrical',
  'roofing',
  'painting',
  'construction',
  'pest_control',
]

export function isProspectCategoryId(value: string) {
  return PROSPECT_CATEGORY_IDS.includes(value)
}

export function prospectCategory(id: string) {
  return PROSPECT_CATEGORIES.find(category => category.id === id) ?? null
}

export function prospectCategoryLabel(id: string | null | undefined) {
  return (id && prospectCategory(id)?.label) || id || ''
}

export function normalizeProspectCategories(value: unknown, fallback = DEFAULT_PROSPECT_CATEGORIES) {
  const requested = Array.isArray(value) ? value.map(item => String(item).trim()) : fallback
  const kept = [...new Set(requested.filter(isProspectCategoryId))]
  return kept.length ? kept : [...fallback]
}

function selectorMatches(selector: CategorySelector, tags: Record<string, string>) {
  const value = tags[selector.key]?.trim()
  return Boolean(value && new RegExp(selector.pattern, 'i').test(value))
}

// The first chosen category whose selectors match the element's tags.
export function matchProspectCategory(tags: Record<string, string>, categoryIds: string[]) {
  for (const id of categoryIds) {
    const category = prospectCategory(id)
    if (category?.selectors.some(selector => selectorMatches(selector, tags))) {
      return category
    }
  }
  return null
}

function overpassValue(pattern: string) {
  return pattern.replaceAll('\\', '\\\\').replaceAll('"', '\\"')
}

// One Overpass statement per tag key: every chosen category's patterns for that key are joined
// into one case-insensitive alternation. Each statement is a pass over the state, so ten
// categories cost three or four passes instead of thirty (the slow part is the name search).
export function overpassFiltersFor(categoryIds: string[]) {
  const patternsByKey = new Map<string, Set<string>>()
  for (const id of new Set(categoryIds)) {
    for (const selector of prospectCategory(id)?.selectors ?? []) {
      const patterns = patternsByKey.get(selector.key) ?? new Set<string>()
      patterns.add(selector.pattern)
      patternsByKey.set(selector.key, patterns)
    }
  }
  return [...patternsByKey].map(([key, patterns]) => {
    const list = [...patterns]
    const value = list.length === 1 ? list[0]! : list.map(pattern => `(${pattern})`).join('|')
    return `  nwr["${key}"~"${overpassValue(value)}",i](area.searchArea);`
  })
}
