import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hasLeadFilters,
  leadDateText,
  leadFiltersFromQuery,
  leadFiltersToQuery,
  lastLeadContact,
  leadContactStatusText,
  leadWaitingText,
  mailtoHref,
  shortMessage,
  smsHref,
  telHref,
} from '../../shared/utils/lead-triage'
import { LEADS_LIST_DESCRIPTION } from '../../app/utils/leads-list-copy'
import { convertLead, createLead, listLeads } from '../../server/services/sales'
import { submitPublicIntake, writePublicIntakeConfig } from '../../server/services/public-intake'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const list = read('app/pages/leads/index.vue')
const detail = read('app/pages/leads/[id].vue')

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

describe('lead list filters in the URL', () => {
  it('a plain /leads has no filters and keeps the default screening', () => {
    const filters = leadFiltersFromQuery({})
    expect(filters).toEqual({ search: '', stage: '', screening: 'visible', mine: false, deleted: 'hide' })
    expect(leadFiltersToQuery(filters)).toEqual({})
    expect(hasLeadFilters(filters)).toBe(false)
  })

  it('round-trips search, stage, screening and Mine so Back returns to the same results', () => {
    const query = { search: 'Avery', stage: 'contacted', screening: 'all', mine: 'true' }
    const filters = leadFiltersFromQuery(query)
    expect(filters).toEqual({ search: 'Avery', stage: 'contacted', screening: 'all', mine: true, deleted: 'hide' })
    expect(leadFiltersToQuery(filters)).toEqual(query)
    expect(hasLeadFilters(filters)).toBe(true)
  })

  it('ignores unknown or malformed values instead of sending them to the API', () => {
    const filters = leadFiltersFromQuery({ stage: 'won', screening: 'everything', mine: 'yes', search: ['a', 'b'] })
    expect(filters).toEqual({ search: 'a', stage: '', screening: 'visible', mine: false, deleted: 'hide' })
    expect(leadFiltersFromQuery({ search: 'x'.repeat(500) }).search).toHaveLength(200)
    expect(leadFiltersToQuery({ search: '   ', stage: '', screening: 'visible', mine: false, deleted: 'hide' })).toEqual({})
    expect(leadFiltersFromQuery({ deleted: 'only' }).deleted).toBe('only')
    expect(leadFiltersToQuery({ search: '', stage: '', screening: 'visible', mine: false, deleted: 'include' })).toEqual({ deleted: 'include' })
  })

  it('the list page reads and writes the route query and remembers it for the detail Back link', () => {
    expect(list).toContain('leadFiltersFromQuery(route.query)')
    expect(list).toContain('router.replace({ path: listRoutePath, query: leadFiltersToQuery(filters.value) })')
    expect(list).toContain('listPath.value = path')
    expect(detail).toContain('const listPath = useLeadListPath()')
    expect(detail).toMatch(/:to="listPath"[\s\S]*Back to leads/)
  })

  it('never writes list filters onto the page being opened', () => {
    // The page's own useRoute() stays on the list once navigation away starts.
    expect(list).toContain('const onList = () => router.currentRoute.value.path === listRoutePath')
    expect(list).toContain('onBeforeRouteLeave(() => clearTimeout(searchTimer))')
    expect(list).not.toMatch(/router\.replace\(\{ query/)
  })

  it('holds filter URL updates while the New lead drawer is open', () => {
    // SalesDrawer closes on any route change; a debounced search must not dismiss it.
    expect(list).toContain('if (onList() && !creating.value) {')
    expect(list).toMatch(/watch\(creating, \(open\) => \{\s*if \(!open\) \{\s*syncFilterQuery\(\)/)
  })

  it('stage filter buttons expose their state and the API gets the stage', () => {
    expect(list).toMatch(/role="group"\s+aria-label="Stage"/)
    expect(list).toContain(':aria-pressed="stage === option.value"')
    expect(list).toContain('stage: stage.value || undefined')
  })
})

describe('lead list states and creation', () => {
  it('the list description talks about inbound contact and outbound companies, not academies', () => {
    expect(LEADS_LIST_DESCRIPTION).toBe(
      'People who contacted you or came in from your website. If you are reaching out first, create a company, then a contact, then an opportunity.',
    )
    expect(LEADS_LIST_DESCRIPTION.toLowerCase()).not.toContain('academ')
    expect(list).toContain(':description="LEADS_LIST_DESCRIPTION"')
  })

  it('creation lives in a drawer opened from the header, not above the list', () => {
    expect(list).toContain('<SalesDrawer')
    expect(list).toContain('v-model:open="creating"')
    expect(list.indexOf('<SalesDrawer')).toBeGreaterThan(list.indexOf('<SalesRowGroup'))
    expect(list).not.toContain('<AppPanel title="New lead"')
    expect(list).toMatch(/@submit\.prevent="create"/)
    expect(list).toContain('await navigateTo(`/leads/${created.id}`)')
  })

  it('stops a lead with no way to reach them before calling the API', () => {
    const block = list.slice(list.indexOf('async function create'), list.indexOf('saving.value = true'))
    expect(block).toContain('!email.value.trim() && !phone.value.trim() && !reachabilityNote.value.trim()')
    expect(block).toContain('reachabilityInput.value?.focus()')
    expect(block).toMatch(/return\n/)
    expect(list).toContain(':aria-invalid="reachabilityMissing || undefined"')
  })

  it('shows loading, error with retry, filtered-empty and empty states', () => {
    expect(list).toContain('<SalesLoading')
    expect(list).toContain('Could not load leads.')
    expect(list).toContain('@click="refresh()"')
    expect(list).toContain('No leads match these filters')
    expect(list).toContain('@click="clearFilters"')
    expect(list).toContain('No leads yet')
  })

  it('rows show stage, screening, duplicate flag, owner and contact actions', () => {
    expect(list).toContain('leadStageLabel(lead.stage)')
    expect(list).toContain('v-if="lead.screening !== \'real\'"')
    expect(list).toContain('v-if="lead.possibleDuplicateLeadId"')
    expect(list).toContain('Deleted leads')
    expect(list).toContain('v-if="lead.deletedAt"')
    expect(list).toContain('ownerName(lead.ownerUserId)')
    expect(list).toContain(':href="mailtoHref(lead.email)"')
    expect(list).not.toContain('`mailto:${')
    expect(list).toContain(':href="telHref(lead.phone)"')
    expect(list).toContain('[overflow-wrap:anywhere]')
  })
})

describe('lead detail triage', () => {
  it('keeps Convert, stage, screening, save and history actions', () => {
    expect(detail).toMatch(/@click="convert"\s*>\s*Convert Lead/)
    expect(detail).toContain('Convert Lead')
    expect(detail).toContain('@click="setStage(stage)"')
    expect(detail).toContain('@click="moveScreening(tier)"')
    expect(detail).toContain('@submit.prevent="save"')
    expect(detail).toContain('<SalesHistory')
    expect(detail).toContain('await navigateTo(`/opportunities/${result.opportunity.id}`)')
  })

  it('puts name, waiting time, the request, contact links and call results in that order at the top', () => {
    const template = detail.slice(detail.indexOf('<template>'))
    const order = [
      'record-identity-name', 'data-testid="lead-contact-status"', '<LeadAskedFor',
      ':href="telHref(lead.phone)"', ':href="smsHref(lead.phone)"', ':href="mailtoHref(lead.email)"',
      'data-testid="lead-call-result"', 'title="Stage"', 'title="Screening"', 'title="Details and assignment"', '<SalesHistory',
    ].map(part => template.indexOf(part))
    expect(order.every(index => index > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(read('app/components/LeadAskedFor.vue')).toContain('v-if="lead.websiteMessage || jobDetails.length"')
    expect(detail).toContain('Converting creates ${makes}, and moves any open activities to the opportunity.')
    expect(detail).toContain('v-if="canManage"')
  })

  it('collapses the details form below desktop width and still shows unsaved changes', () => {
    const panel = detail.slice(detail.indexOf('title="Details and assignment"'))
    expect(detail).toContain('const detailsOpen = ref(false)')
    expect(panel).toContain(':class="{ \'max-lg:hidden\': !detailsOpen }"')
    expect(panel).toMatch(/v-if="dirty"\s+tone="warning"\s*>\s*Not saved/)
    expect(panel).toContain(':class="{ \'max-lg:hidden\': !detailsOpen && !dirty }"')
  })

  it('starts a fresh page for each lead, so nothing from the previous one stays on screen', () => {
    expect(detail).toContain('key: route => `lead-${String(route.params.id)}`')
  })

  it('shows reach-out actions and the first-response prompt for new leads', () => {
    expect(detail).toContain(':href="mailtoHref(lead.email)"')
    expect(detail).not.toContain('`mailto:${')
    expect(detail).toContain(':href="telHref(lead.phone)"')
    expect(detail).toContain('This also moves the lead to Contacted.')
    expect(detail).toContain(':aria-pressed="lead.stage === stage"')
  })

  it('renders the received date only after mount, in the browser time zone', () => {
    expect(detail).toContain('nowMs.value === null ? \'\' : leadDateText(lead.value?.createdAt)')
    expect(list).toContain('nowMs.value === null ? \'\' : leadDateText(lead.createdAt)')
  })

  it('shows the original capture when only a campaign was captured', () => {
    expect(detail).toContain('v-if="lead.capturedSourceName || lead.capturedCampaignName || lead.capturedTrackingLinkLabel"')
  })

  it('an already converted lead links to its records and offers no Convert', () => {
    expect(detail).toContain('title="Converted"')
    expect(detail).toContain('`/opportunities/${lead.convertedOpportunityId}`')
    expect(detail).toContain('This lead is now an opportunity, so its stage no longer changes.')
    expect(detail).toContain('v-if="lead && !converted && !deleted && canManage"')
    expect(detail).toContain('became an opportunity')
    expect(detail).toContain('Open the opportunity')
    expect(detail).toContain('if (formError.value.includes(\'became an opportunity\'))')
    expect(detail).toContain('v-if="lead?.convertedOpportunityId && formError.includes(\'became an opportunity\')"')
  })

  it('a converted lead can still correct owner, company, source, campaign and source detail', () => {
    const details = detail.slice(detail.indexOf('title="Details and assignment"'), detail.indexOf('Original captured:'))
    const field = (label: string) => {
      const start = details.indexOf(`label="${label}"`)
      const next = details.indexOf('<AppField', start + 1)
      return details.slice(start, next === -1 ? undefined : next)
    }
    for (const label of ['Owner', 'Submitted company name', 'Current source', 'Current campaign', 'Source detail']) {
      expect(field(label), label).toContain(':disabled="deleted"')
      expect(field(label), label).not.toContain('converted')
    }
    for (const label of ['Display name', 'Email', 'Phone', 'Reachability note']) {
      expect(field(label), label).toContain(':disabled="converted || deleted"')
    }
  })

  it('a deleted lead says Deleted, offers Restore, and locks history notes', () => {
    expect(detail).toContain('data-testid="lead-deleted-status"')
    expect(detail).toContain('Restore')
    expect(detail).toContain(':locked="deleted"')
  })

  it('the Owner select never shows blank, for unassigned or deactivated owners', () => {
    const select = detail.slice(detail.indexOf('<AppField label="Owner">'), detail.indexOf('label="Display name"'))
    expect(select).toMatch(/value=""\s+disabled\s*>\s*Unassigned/)
    expect(select).toMatch(/v-if="missingOwner"\s+:value="String\(missingOwner\.id\)"/)
    expect(detail).toContain('assignees.value?.some(person => person.id === ownerId)')
    expect(detail).toContain('(inactive)')
    // Re-sending a deactivated owner is refused, so it is sent only when changed.
    expect(detail).toContain('Number(ownerUserId.value) !== lead.value?.ownerUserId')
  })

  it('assignment comes first in the details form', () => {
    const form = detail.slice(detail.indexOf('title="Details and assignment"'))
    expect(form.indexOf('label="Owner"')).toBeLessThan(form.indexOf('label="Display name"'))
  })
})

describe('lead triage helpers', () => {
  it('formats waiting time and dates', () => {
    const now = Date.UTC(2026, 11, 18, 12)
    expect(leadWaitingText(new Date(now - 30 * 1000).toISOString(), now)).toBe('1 min')
    expect(leadWaitingText(new Date(now - 3 * 3600 * 1000).toISOString(), now)).toBe('3 h')
    expect(leadWaitingText(new Date(now - 5 * 86400 * 1000).toISOString(), now)).toBe('5 d')
    expect(leadWaitingText(null, now)).toBe('')
    expect(leadWaitingText('not a date', now)).toBe('')
    expect(leadWaitingText(new Date(now + 60000).toISOString(), now)).toBe('')
    expect(leadDateText('2026-12-01T12:00:00.000Z')).toMatch(/Dec \d+, 2026/)
    expect(leadDateText('nope')).toBe('')
  })

  it('builds mailto: links only for a single plain address', () => {
    expect(mailtoHref('person@example.com')).toBe('mailto:person@example.com')
    expect(mailtoHref(' person+tag@example.com ')).toBe('mailto:person%2Btag@example.com')
    expect(mailtoHref('person@example.com?bcc=other@example.com')).toBe('')
    expect(mailtoHref('person@example.com&cc=x@example.com')).toBe('')
    expect(mailtoHref('a@example.com,b@example.com')).toBe('')
    expect(mailtoHref('not an email')).toBe('')
    expect(mailtoHref('person@example.com#x')).toBe('')
    expect(mailtoHref(null)).toBe('')
  })

  it('builds a dialable tel: link', () => {
    expect(telHref('(801) 555-0100 ext')).toBe('tel:8015550100')
    expect(telHref('+1 801 555 0100')).toBe('tel:+18015550100')
  })

  it('shortens only long messages, at a word', () => {
    expect(shortMessage('')).toBeNull()
    expect(shortMessage('Two yards of gravel, please.')).toBeNull()
    expect(shortMessage('one two three four', 12)).toBe('one two…')
    expect(shortMessage('a\nb\nc', 240, 2)).toBe('a\nb…')
    expect(shortMessage('x'.repeat(300))).toBe(`${'x'.repeat(240)}…`)
  })

  it('finds the latest completed contact and ignores open work and tasks', () => {
    const row = (type: string, status: string, completedAt: string | null) => ({ type, status, outcome: null, completedAt })
    const older = row('call', 'completed', '2026-12-20T12:00:00Z')
    const newer = row('email', 'completed', '2026-12-22T12:00:00Z')
    expect(lastLeadContact([older, newer, row('call', 'open', null), row('task', 'completed', '2026-12-23T12:00:00Z')])).toBe(newer)
    expect(lastLeadContact([])).toBeNull()
    expect(lastLeadContact(null)).toBeNull()
  })

  it('always has a waiting or last-contact line, whatever the stage', () => {
    const now = Date.parse('2026-12-24T12:00:00Z')
    const createdAt = '2026-12-21T12:00:00Z'
    const call = { type: 'call', status: 'completed', outcome: 'no_answer', completedAt: '2026-12-22T12:00:00Z' }
    expect(leadContactStatusText({ stage: 'new', createdAt }, [], now)).toBe('Waiting 3 d for a first response')
    for (const stage of ['contacted', 'qualified', 'converted']) {
      expect(leadContactStatusText({ stage, createdAt }, [], now)).toBe('Came in 3 d ago. No contact recorded.')
      expect(leadContactStatusText({ stage, createdAt }, [call], now)).toBe('Last contacted Dec 22, 2026 (Call: No Answer)')
    }
    expect(leadContactStatusText({ stage: 'contacted', createdAt }, null, now)).toBe('Came in 3 d ago.')
  })

  it('builds a text sms: link', () => {
    expect(smsHref('(801) 555-0100 ext')).toBe('sms:8015550100')
  })
})

describe('lead list API behavior the page depends on', () => {
  it('combines stage, screening and search filters', async () => {
    dbHandle = await openTestDatabase()
    const owner = await ownerId()
    const first = await createLead(dbHandle.db, { displayName: 'Filter Avery', email: 'filter-avery@example.com', ownerUserId: owner })
    await createLead(dbHandle.db, { displayName: 'Filter Blake', phone: '801-555-0101', ownerUserId: owner, stage: 'contacted' })
    const contacted = await listLeads(dbHandle.db, { search: 'Filter', stage: 'contacted', screening: 'visible' })
    expect(contacted.map(row => row.displayName)).toEqual(['Filter Blake'])
    const fresh = await listLeads(dbHandle.db, { search: 'filter-avery', stage: 'new', screening: 'visible', ownerUserId: owner })
    expect(fresh.map(row => row.id)).toEqual([first.id])
  })

  it('rejects invalid input, flags intake duplicates, and refuses a second conversion', async () => {
    dbHandle = await openTestDatabase()
    await expect(createLead(dbHandle.db, { displayName: 'No Reach' })).rejects.toThrow(/phone, email, or reachability note/)
    await expect(createLead(dbHandle.db, { displayName: '   ', email: 'x@example.com' })).rejects.toThrow(/display name/)

    await writePublicIntakeConfig(dbHandle.db, { enabled: true }, await ownerId())
    for (const key of ['triage-dup-000001', 'triage-dup-000002']) {
      await submitPublicIntake(dbHandle.db, {
        idempotencyKey: key,
        values: { firstName: 'Triage', lastName: 'Twin', email: 'triage-twin@example.com' },
      })
    }
    const twins = await listLeads(dbHandle.db, { search: 'Triage Twin', screening: 'all' })
    expect(twins).toHaveLength(2)
    expect(twins.some(row => row.possibleDuplicateLeadId != null)).toBe(true)

    const lead = twins[0]!
    await convertLead(dbHandle.db, lead.id, await ownerId())
    await expect(convertLead(dbHandle.db, lead.id, await ownerId())).rejects.toThrow(/already converted/)
    const converted = await listLeads(dbHandle.db, { search: 'Triage Twin', stage: 'converted', screening: 'all' })
    expect(converted.map(row => row.id)).toEqual([lead.id])
  })
})
