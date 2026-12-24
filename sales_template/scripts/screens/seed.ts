/** Fills the temporary database of a screens run. The runner sets DATABASE_URL and the folder. */
import process from 'node:process'
import { eq } from 'drizzle-orm'
import { seedDatabase } from '../../drizzle/seed'
import { createDb } from '../../server/database'
import { migrateDatabase } from '../../server/database/migrate'
import { salesOpportunities, users } from '../../server/database/schema'
import { addOpportunityLine } from '../../server/services/commercial'
import { createDraftProposal, issueProposal } from '../../server/services/proposals'
import { writeProspectDeskConfig } from '../../server/services/prospect-desk-settings'
import { createManualProspect } from '../../server/services/prospects'
import { ADMIN, BUSINESS, PROSPECTS } from './fixture.mjs'

const url = process.env.DATABASE_URL
if (!url) {
  throw new Error('DATABASE_URL is required.')
}
await migrateDatabase(url)
await seedDatabase(url)

const { client, db } = createDb(url)
const [admin] = await db.select().from(users).where(eq(users.email, ADMIN.email)).limit(1)
const [opportunity] = await db.select().from(salesOpportunities).limit(1)
if (!admin || !opportunity) {
  throw new Error('The seed left no admin or no opportunity.')
}

// The desk is on, but it has no mailbox, so it can show prospects and never send.
await writeProspectDeskConfig(db, {
  enabled: true,
  fromName: BUSINESS,
  postalAddress: '100 Example Street, Springfield, UT 84663',
}, admin.id)
for (const prospect of PROSPECTS) {
  await createManualProspect(db, { ...prospect, emailEvidence: 'manual', externalId: `screens:${prospect.name}` })
}

await addOpportunityLine(db, { opportunityId: opportunity.id, description: 'Seasonal care plan', quantity: 1, pricingType: 'monthly', unitPriceCents: 24900 })
const draft = await createDraftProposal(db, opportunity.id, admin.id)
await issueProposal(db, draft.proposal.id, admin.id)
client.close()
