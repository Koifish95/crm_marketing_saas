import { defineEventHandler } from 'h3'
import { callRequestSchema } from '~~/shared/call-request'
import { forwardCallRequest } from '../utils/lead-intake'
import { handlePublicLeadRequest } from '../utils/public-lead-route'

export default defineEventHandler(event => handlePublicLeadRequest(event, {
  schema: callRequestSchema,
  invalidMessage: 'Check the call request fields.',
  logTag: 'call-request',
  forward: forwardCallRequest,
}))
