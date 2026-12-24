import { defineEventHandler } from 'h3'
import { demoRequestSchema } from '~~/shared/demo-request'
import { forwardDemoRequest } from '../utils/lead-intake'
import { handlePublicLeadRequest } from '../utils/public-lead-route'

export default defineEventHandler(event => handlePublicLeadRequest(event, {
  schema: demoRequestSchema,
  invalidMessage: 'Check the demo request fields.',
  logTag: 'demo-request',
  forward: forwardDemoRequest,
}))
