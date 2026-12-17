import { createError, defineEventHandler, readBody } from 'h3'
import { z } from 'zod'
import { useDb } from '../../database'
import { startProspectImport } from '../../services/prospect-runs'
import { MAX_IMPORT_ROWS, parseProspectImport } from '../../../shared/utils/prospect-import'
import { throwDomain } from '../../utils/api'
import { requireSalesAccess } from '../../utils/auth'

const field = z.string().trim().max(300).optional()

const importSchema = z.object({
  text: z.string().max(500_000).optional(),
  rows: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    website: field,
    email: field,
    phone: field,
    city: field,
    state: field,
    category: field,
    notes: z.string().trim().max(4000).optional(),
  })).max(MAX_IMPORT_ROWS).optional(),
  defaultState: z.string().trim().max(40).optional(),
})

// A pasted list (text, first row = column names) or explicit rows (the one-business form).
export default defineEventHandler(async (event) => {
  await requireSalesAccess(event, 'MANAGE_SALES')
  const parsed = importSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, message: 'Invalid import.' })
  }
  const fromText = parsed.data.text ? parseProspectImport(parsed.data.text) : { rows: [], errors: [] as string[] }
  const rows = [...(parsed.data.rows ?? []), ...fromText.rows]
  if (!rows.length) {
    throw createError({ statusCode: 400, message: fromText.errors[0] ?? 'There is no business to import.' })
  }
  try {
    const { run } = await startProspectImport(useDb(), rows, { defaultState: parsed.data.defaultState })
    return { run, rows: rows.length, warnings: fromText.errors }
  } catch (error) {
    throwDomain(error)
  }
})
