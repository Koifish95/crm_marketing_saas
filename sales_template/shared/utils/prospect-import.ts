// Parses a pasted list of businesses: CSV, or rows copied from a spreadsheet (tabs).
// The first row names the columns; only "name" is required.

export const MAX_IMPORT_ROWS = 500

export type ProspectImportRow = {
  name: string
  website?: string
  email?: string
  phone?: string
  city?: string
  state?: string
  category?: string
  notes?: string
}

type ImportField = keyof ProspectImportRow

const HEADER_ALIASES: Record<string, ImportField> = {
  'name': 'name',
  'business': 'name',
  'business name': 'name',
  'company': 'name',
  'company name': 'name',
  'website': 'website',
  'web site': 'website',
  'site': 'website',
  'url': 'website',
  'email': 'email',
  'e-mail': 'email',
  'email address': 'email',
  'phone': 'phone',
  'phone number': 'phone',
  'telephone': 'phone',
  'city': 'city',
  'town': 'city',
  'state': 'state',
  'category': 'category',
  'trade': 'category',
  'type': 'category',
  'industry': 'category',
  'notes': 'notes',
  'note': 'notes',
}

function splitLine(line: string, delimiter: string) {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (char === delimiter) {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += char
    }
  }
  cells.push(cell.trim())
  return cells
}

// Joins physical lines while a quoted cell is still open, so a quoted line break stays in its cell.
function logicalLines(text: string) {
  const lines: string[] = []
  let pending = ''
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    pending = pending ? `${pending}\n${raw}` : raw
    const quotes = (pending.match(/"/g) ?? []).length
    if (quotes % 2 === 0) {
      lines.push(pending)
      pending = ''
    }
  }
  if (pending) {
    lines.push(pending)
  }
  return lines.filter(line => line.trim())
}

export function parseProspectImport(text: string) {
  const lines = logicalLines(text)
  const errors: string[] = []
  if (!lines.length) {
    return { rows: [] as ProspectImportRow[], errors: ['Paste at least a header row and one business.'] }
  }
  const delimiter = lines[0]!.includes('\t') ? '\t' : ','
  const header = splitLine(lines[0]!, delimiter).map(cell => HEADER_ALIASES[cell.toLowerCase().replace(/\s+/g, ' ').trim()] ?? null)
  if (!header.includes('name')) {
    return { rows: [], errors: ['The first row must name the columns, including "name" (or "business" / "company").'] }
  }
  const rows: ProspectImportRow[] = []
  lines.slice(1).forEach((line, index) => {
    const cells = splitLine(line, delimiter)
    const row: Partial<ProspectImportRow> = {}
    header.forEach((field, column) => {
      const value = cells[column]?.trim()
      if (field && value && !row[field]) {
        row[field] = value.slice(0, field === 'notes' ? 4000 : 300)
      }
    })
    if (!row.name) {
      errors.push(`Row ${index + 2} has no name and was skipped.`)
      return
    }
    rows.push(row as ProspectImportRow)
  })
  if (rows.length > MAX_IMPORT_ROWS) {
    errors.push(`Only the first ${MAX_IMPORT_ROWS} rows are imported at a time.`)
  }
  return { rows: rows.slice(0, MAX_IMPORT_ROWS), errors }
}
