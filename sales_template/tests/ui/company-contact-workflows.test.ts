import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mailtoHref, telHref } from '../../shared/utils/lead-triage'
import { createContactSchema, patchContactSchema } from '../../shared/schemas/sales'
import {
  createActivity,
  createCompany,
  createContact,
  createNote,
  createOpportunity,
  getCompany,
  getContact,
  listActivities,
  listCompanies,
  listContacts,
  listNotes,
  listOpportunities,
  updateContact,
} from '../../server/services/sales'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
const companiesList = read('app/pages/companies/index.vue')
const companyDetail = read('app/pages/companies/[id].vue')
const contactsList = read('app/pages/contacts/index.vue')
const contactDetail = read('app/pages/contacts/[id].vue')

let dbHandle: Awaited<ReturnType<typeof openTestDatabase>> | undefined

afterEach(async () => {
  await dbHandle?.close()
  dbHandle = undefined
})

async function ownerId() {
  const [admin] = await dbHandle!.db.select().from(users).limit(1)
  return admin!.id
}

function catchBlock(source: string, fnName: string) {
  const start = source.indexOf(`async function ${fnName}`)
  expect(start).toBeGreaterThan(-1)
  const catchStart = source.indexOf('} catch', start)
  const finallyStart = source.indexOf('} finally', catchStart)
  return source.slice(catchStart, finallyStart)
}

describe('company and contact directories', () => {
  it('keeps the staff routes, guards, search and create actions', () => {
    expect(companiesList).toContain('middleware: [\'auth\', \'sales\']')
    expect(companyDetail).toContain('middleware: [\'auth\', \'sales\']')
    expect(contactsList).toContain('middleware: [\'auth\', \'sales\']')
    expect(contactDetail).toContain('middleware: [\'auth\', \'sales\']')
    expect(companiesList).toContain('await useFetch<Company[]>(\'/api/companies\', { query })')
    expect(contactsList).toContain('await useFetch<Contact[]>(\'/api/contacts\', { query })')
    expect(companiesList).toContain('placeholder="Search companies"')
    expect(contactsList).toContain('placeholder="Search people"')
    expect(companiesList).toContain('New company')
    expect(contactsList).toContain('New contact')
    expect(companiesList).toContain('await navigateTo(`/companies/${created.id}`)')
    expect(contactsList).toContain('await navigateTo(`/contacts/${created.id}`)')
    expect(companiesList).toContain('[overflow-wrap:anywhere]')
    expect(contactsList).toContain('[overflow-wrap:anywhere]')
  })

  it('shows loading, error with retry, filtered-empty and empty directory states', () => {
    expect(companiesList).toContain('<SalesLoading')
    expect(companiesList).toContain('Could not load companies.')
    expect(companiesList).toContain('@click="refresh()"')
    expect(companiesList).toContain('No matching companies')
    expect(companiesList).toContain('No companies yet')
    expect(companiesList).toContain('v-else-if="!error && !companies?.length"')
    expect(contactsList).toContain('<SalesLoading')
    expect(contactsList).toContain('Could not load contacts.')
    expect(contactsList).toContain('Could not load company choices.')
    expect(contactsList).toContain('@click="refreshCompanies()"')
    expect(contactsList).toContain('No matching contacts')
    expect(contactsList).toContain('No contacts yet')
    expect(contactsList).toContain('v-else-if="!error && !contacts?.length"')
  })

  it('previews missing contact and company fields instead of leaving blanks', () => {
    expect(companiesList).toContain('company.phone || \'No phone added\'')
    expect(companiesList).toContain('company.website || \'No website added\'')
    expect(contactsList).toContain('contact.title || \'No title added\'')
    expect(contactsList).toContain('contact.email || \'No email added\'')
    expect(contactsList).toContain('contact.phone || \'No phone added\'')
    expect(companyDetail).toContain('contact.title || \'No title added\'')
    expect(companyDetail).toContain('contact.email || contact.phone || \'No communication details\'')
    expect(contactDetail).toContain('contact.email || \'No email added\'')
    expect(contactDetail).toContain('contact.phone || \'No phone added\'')
    expect(contactDetail).toContain('contact?.title || \'No title added\'')
  })
})

describe('company and contact navigation in both directions', () => {
  it('links a company to its contacts, deals, activities and history', () => {
    expect(companyDetail).toContain('/contacts/${contact.id}')
    expect(companyDetail).toContain('/contacts?accountId=${id}')
    expect(companyDetail).toContain('Manage contacts')
    expect(companyDetail).toContain('/opportunities/${opportunity.id}')
    expect(companyDetail).toContain('/opportunities?accountId=${id}')
    expect(companyDetail).toContain('to="/activities"')
    expect(companyDetail).toContain('record-kind="company"')
    expect(companyDetail).toContain('to="/companies"')
    expect(companyDetail).toContain('Back to companies')
  })

  it('links a contact to communication, the company, deals and history', () => {
    expect(contactDetail).toContain('mailtoHref(contact.email)')
    expect(contactDetail).toContain('telHref(contact.phone)')
    expect(contactDetail).toContain('/companies/${contact.accountId}')
    expect(contactDetail).toContain('/opportunities/${deal.id}')
    expect(contactDetail).toContain('record-kind="contact"')
    expect(contactDetail).toContain('to="/contacts"')
    expect(contactDetail).toContain('Back to contacts')
    expect(contactsList).toContain('/contacts/${contact.id}')
    expect(contactsList).toContain('/companies/${contact.accountId}')
    expect(contactsList).toContain('to="/companies"')
  })

  it('keeps the company filter from Manage contacts as ?accountId=', () => {
    expect(contactsList).toContain('typeof route.query.accountId === \'string\' ? route.query.accountId : \'\'')
    expect(contactsList).toContain('accountId: accountId.value || undefined')
    expect(contactsList).toContain('createAccountId.value = accountId.value')
  })
})

describe('company and contact forms recover after a failed save', () => {
  it('keeps typed company create values when the request fails', () => {
    const failed = catchBlock(companiesList, 'create')
    expect(failed).toContain('errorMessage.value = err.data?.message || \'Could not create that company.\'')
    expect(failed).not.toContain('name.value = \'\'')
    expect(companiesList).toContain('v-model="name"')
    expect(companiesList).toMatch(/label="Name"\s+required/)
  })

  it('keeps typed contact create values and required names when the request fails', () => {
    const failed = catchBlock(contactsList, 'create')
    expect(failed).toContain('errorMessage.value = err.data?.message || \'Could not create that contact.\'')
    expect(failed).not.toContain('firstName.value = \'\'')
    expect(failed).not.toContain('lastName.value = \'\'')
    expect(contactsList).toMatch(/label="First name"\s+required/)
    expect(contactsList).toMatch(/label="Last name"\s+required/)
    expect(contactsList).toMatch(/label="Company"\s+required/)
  })

  it('leaves the edit form open and restores saved values when the editor is closed', () => {
    expect(companyDetail).toContain('function toggleDetails()')
    expect(companyDetail).toContain('fillForm(company.value)')
    expect(companyDetail).toContain('formError.value = err.data?.message || \'Could not save.\'')
    expect(catchBlock(companyDetail, 'save')).not.toContain('editingDetails.value = false')
    expect(contactDetail).toContain('function toggleEdit()')
    expect(contactDetail).toContain('fillForm(contact.value)')
    expect(contactDetail).toContain('formError.value = err.data?.message || \'Could not save.\'')
    expect(catchBlock(contactDetail, 'save')).not.toContain('editing.value = false')
    expect(contactDetail).toContain('v-if="contact && editing"')
    expect(companyDetail).toContain('v-if="company && editingDetails"')
  })
})

describe('missing contact fields and association rules', () => {
  it('accepts a contact with only the required company and names', () => {
    const parsed = createContactSchema.safeParse({
      accountId: 1,
      firstName: 'Robin',
      lastName: 'Fields',
    })
    expect(parsed.success).toBe(true)
    expect(createContactSchema.safeParse({ accountId: 1, firstName: '', lastName: 'Fields' }).success).toBe(false)
    expect(createContactSchema.safeParse({ firstName: 'Robin', lastName: 'Fields' }).success).toBe(false)
    expect(patchContactSchema.safeParse({ firstName: '   ' }).success).toBe(false)
    expect(mailtoHref(null)).toBe('')
    expect(mailtoHref('')).toBe('')
    expect(telHref('call me')).toBe('tel:')
  })

  it('stores blank optional contact fields as empty and lists that person on the company', async () => {
    dbHandle = await openTestDatabase()
    const company = await createCompany(dbHandle.db, { name: 'Juniper Field Services - Synthetic' })
    const created = await createContact(dbHandle.db, {
      accountId: company.id,
      firstName: 'Robin',
      lastName: 'Fields',
      email: '  ',
      phone: '',
      title: '',
    })
    expect(created.email).toBeNull()
    expect(created.phone).toBeNull()
    expect(created.title).toBeNull()
    const listed = await listContacts(dbHandle.db, { accountId: company.id, search: 'Robin' })
    expect(listed.map(row => row.id)).toEqual([created.id])
    const found = await listCompanies(dbHandle.db, { search: 'Juniper' })
    expect(found.some(row => row.id === company.id)).toBe(true)
  })

  it('moves a contact only to an existing company and keeps the same person on both records', async () => {
    dbHandle = await openTestDatabase()
    const first = await createCompany(dbHandle.db, { name: 'Willow Workshop - Synthetic' })
    const second = await createCompany(dbHandle.db, { name: 'Recovered Services - Synthetic' })
    const contact = await createContact(dbHandle.db, {
      accountId: first.id,
      firstName: 'Avery',
      lastName: 'Rivera',
      email: 'avery@juniper.example.test',
      phone: '+1 (555) 010-2041',
      title: 'Recovered title',
    })
    await expect(updateContact(dbHandle.db, contact.id, { accountId: 999999 })).rejects.toThrow(/Company not found/)
    expect((await getContact(dbHandle.db, contact.id)).accountId).toBe(first.id)

    const moved = await updateContact(dbHandle.db, contact.id, { accountId: second.id, title: 'Recovered title' })
    expect(moved.accountId).toBe(second.id)
    expect((await listContacts(dbHandle.db, { accountId: first.id })).some(row => row.id === contact.id)).toBe(false)
    expect((await listContacts(dbHandle.db, { accountId: second.id })).map(row => row.id)).toEqual([contact.id])
    expect((await getCompany(dbHandle.db, second.id)).id).toBe(second.id)
  })

  it('keeps linked deals, open activities and history on the company and contact', async () => {
    dbHandle = await openTestDatabase()
    const company = await createCompany(dbHandle.db, { name: 'Juniper Field Services - Synthetic' })
    const contact = await createContact(dbHandle.db, {
      accountId: company.id,
      firstName: 'Avery',
      lastName: 'Rivera',
      email: 'avery@juniper.example.test',
    })
    const opportunity = await createOpportunity(dbHandle.db, {
      accountId: company.id,
      primaryContactId: contact.id,
      name: 'Seasonal service agreement - Synthetic',
      ownerUserId: await ownerId(),
    })
    const activity = await createActivity(dbHandle.db, {
      accountId: company.id,
      contactId: contact.id,
      opportunityId: opportunity.id,
      type: 'call',
      description: 'Call Avery about the service schedule - Synthetic',
      dueAt: Date.parse('2026-12-19T18:24:26.000Z'),
      ownerUserId: await ownerId(),
    })
    await createNote(dbHandle.db, {
      recordKind: 'company',
      recordId: company.id,
      body: 'Introductory call complete.',
      authorUserId: await ownerId(),
    })
    await createNote(dbHandle.db, {
      recordKind: 'contact',
      recordId: contact.id,
      body: 'Prefers a brief call in the morning.',
      authorUserId: await ownerId(),
    })

    const companyDeals = await listOpportunities(dbHandle.db, { accountId: company.id })
    expect(companyDeals.some(row => row.id === opportunity.id && row.primaryContactId === contact.id)).toBe(true)
    expect((await listActivities(dbHandle.db, { contactId: contact.id, queue: 'open' })).map(row => row.id)).toEqual([activity.id])
    expect((await listNotes(dbHandle.db, 'company', company.id)).map(row => row.body)).toContain('Introductory call complete.')
    expect((await listNotes(dbHandle.db, 'contact', contact.id)).map(row => row.body)).toContain('Prefers a brief call in the morning.')
  })

  it('lists every deal that names the contact as primary, including a previous company', async () => {
    dbHandle = await openTestDatabase()
    const first = await createCompany(dbHandle.db, { name: 'Previous Co - Synthetic' })
    const second = await createCompany(dbHandle.db, { name: 'Current Co - Synthetic' })
    const contact = await createContact(dbHandle.db, {
      accountId: first.id,
      firstName: 'Avery',
      lastName: 'Rivera',
    })
    const previousDeal = await createOpportunity(dbHandle.db, {
      accountId: first.id,
      primaryContactId: contact.id,
      name: 'Previous company deal - Synthetic',
      ownerUserId: await ownerId(),
    })
    await updateContact(dbHandle.db, contact.id, { accountId: second.id })
    const currentDeal = await createOpportunity(dbHandle.db, {
      accountId: second.id,
      primaryContactId: contact.id,
      name: 'Current company deal - Synthetic',
      ownerUserId: await ownerId(),
    })
    const otherContact = await createContact(dbHandle.db, {
      accountId: second.id,
      firstName: 'Riley',
      lastName: 'Chen',
    })
    await createOpportunity(dbHandle.db, {
      accountId: second.id,
      primaryContactId: otherContact.id,
      name: 'Someone else deal - Synthetic',
      ownerUserId: await ownerId(),
    })

    const linked = await listOpportunities(dbHandle.db, { primaryContactId: contact.id })
    expect(linked.map(row => row.id).sort((left, right) => left - right)).toEqual([previousDeal.id, currentDeal.id].sort((left, right) => left - right))
    expect(linked.find(row => row.id === previousDeal.id)?.companyName).toBe('Previous Co - Synthetic')
    expect(linked.find(row => row.id === currentDeal.id)?.companyName).toBe('Current Co - Synthetic')
    expect((await listOpportunities(dbHandle.db, { accountId: second.id, primaryContactId: contact.id })).map(row => row.id)).toEqual([currentDeal.id])
  })

  it('keeps the opportunities list behind the same View Sales check and accepts a primary contact filter', () => {
    const handler = read('server/api/opportunities.get.ts')
    expect(handler).toContain('await requireSalesAccess(event, \'VIEW_SALES\')')
    expect(handler).toContain('primaryContactId: z.coerce.number().int().positive().optional()')
    expect(handler).toContain('listOpportunities(useDb()')
    expect(contactDetail).toContain('primaryContactId: String(id.value)')
    expect(contactDetail).toContain('dealCompanyName(deal)')
  })

  it('retries a failed company or contact panel without reloading the page', () => {
    expect(companyDetail).toContain('@click="refresh()"')
    expect(companyDetail).toContain('@click="refreshContacts()"')
    expect(companyDetail).toContain('@click="refreshOpps()"')
    expect(companyDetail).toContain('@click="refreshActivities()"')
    expect(contactDetail).toContain('@click="refresh()"')
    expect(contactDetail).toContain('@click="refreshCompanies()"')
    expect(contactDetail).toContain('@click="refreshOpps()"')
    expect(contactDetail).toContain('@click="refreshActivities()"')
  })

  it('does not change a saved contact when a later update names a missing company', async () => {
    dbHandle = await openTestDatabase()
    const company = await createCompany(dbHandle.db, { name: 'Form Recovery Co' })
    const contact = await createContact(dbHandle.db, {
      accountId: company.id,
      firstName: 'Taylor',
      lastName: 'Reed',
      title: 'Keep this title',
    })
    await expect(updateContact(dbHandle.db, contact.id, {
      accountId: 999999,
      firstName: 'Changed',
      title: 'Should not save',
    })).rejects.toThrow(/Company not found/)
    expect(await getContact(dbHandle.db, contact.id)).toMatchObject({
      accountId: company.id,
      firstName: 'Taylor',
      lastName: 'Reed',
      title: 'Keep this title',
    })
  })
})
