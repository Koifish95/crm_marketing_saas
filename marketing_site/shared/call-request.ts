import { z } from 'zod'
import { attributionSchema } from './demo-request'

export const businessTypes = [
  'Cleaning',
  'Landscaping or lawn care',
  'Plumbing',
  'Roofing',
  'Hauling or junk removal',
  'HVAC',
  'Electrical',
  'Painting',
  'Other local service',
] as const

const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(''))

export const callRequestSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter your first name.').max(80),
  lastName: z.string().trim().min(1, 'Enter your last name.').max(80),
  email: z.string().trim().email('Enter a valid email address.').max(200),
  phone: z.string().trim().max(40).refine(value => value === '' || value.replace(/\D+/g, '').length >= 7, 'Enter a phone number, or leave it blank.').optional(),
  businessName: z.string().trim().min(1, 'Enter the business name.').max(160),
  businessType: z.string().trim().min(1, 'Choose the type of business.').max(80),
  message: optionalText(2000),
  /** Generated once per form fill, so a retry after an error does not create a second lead. */
  requestId: z.string().regex(/^[A-Za-z0-9._~-]{8,64}$/).optional(),
  attribution: attributionSchema.optional(),
}).strict()

export type CallRequestInput = z.infer<typeof callRequestSchema>

export const callRequestFieldNames = ['firstName', 'lastName', 'email', 'phone', 'businessName', 'businessType', 'message'] as const
