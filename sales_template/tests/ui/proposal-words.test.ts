import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { eq } from 'drizzle-orm'
import PDFDocument from 'pdfkit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { salesProposalRevisions, users } from '../../server/database/schema'
import { addOpportunityLine, createOffer } from '../../server/services/commercial'
import { renderProposalPdf } from '../../server/services/proposal-pdf'
import { createDraftProposal, createProposalRevision, getOrRegeneratePdf, getProposalDocument, issueProposal, markProposalSent } from '../../server/services/proposals'
import { absoluteArtifactPath } from '../../server/services/proposal-storage'
import { createCompany, createOpportunity } from '../../server/services/sales'
import { CURRENT_PRICE_WORDING, proposalMonthlyWords } from '../../shared/utils/proposals'
import { openTestDatabase } from '../helpers/db'

type ProposalDocument = Parameters<typeof renderProposalPdf>[0]

const setup = { description: 'Setup', quantity: 1, pricingType: 'one_time', unitPriceCents: 100000, offerName: null, oneTimeCents: 100000, mrrCents: 0 }
const care = { description: 'Care plan', quantity: 2, pricingType: 'monthly', unitPriceCents: 19900, offerName: null, oneTimeCents: 0, mrrCents: 39800 }

async function pdfText(lines: Array<typeof setup>) {
  const text = vi.spyOn(PDFDocument.prototype, 'text')
  await renderProposalPdf({
    proposalNumber: 'P-1',
    revision: 1,
    status: 'issued',
    title: 'House care',
    priceWording: CURRENT_PRICE_WORDING,
    lines,
    amountCents: lines.reduce((sum, line) => sum + line.oneTimeCents, 0),
    mrrCents: lines.reduce((sum, line) => sum + line.mrrCents, 0),
  } as unknown as ProposalDocument)
  return text.mock.calls.map(call => String(call[0])).join('\n')
}

describe('words on the customer proposal', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('says per month in the PDF and keeps the figures', async () => {
    const text = await pdfText([setup, care])
    expect(text).toContain('$199.00 each  ·  $398.00 per month')
    expect(text).toContain('One-time total  $1000.00')
    expect(text).toContain('Total per month  $398.00')
    expect(text).not.toMatch(/MRR|recurring/i)
  })

  it('leaves the monthly total out of the PDF when nothing is monthly', async () => {
    const text = await pdfText([setup])
    expect(text).toContain('One-time total  $1000.00')
    expect(text).not.toMatch(/per month/i)
  })

  it('uses the same words on screen as in the PDF', () => {
    expect(proposalMonthlyWords({ priceWording: CURRENT_PRICE_WORDING, mrrCents: 19900 }))
      .toEqual({ suffix: 'per month', totalLabel: 'Total per month', showTotal: true })
    expect(proposalMonthlyWords({ priceWording: CURRENT_PRICE_WORDING, mrrCents: 0 }).showTotal).toBe(false)
    const template = readFileSync(new URL('../../app/components/ProposalDocumentView.vue', import.meta.url), 'utf8').split('<template>')[1]!
    expect(template).toContain('${monthly.suffix}')
    expect(template).toMatch(/v-if="monthly\.showTotal"\s+class="font-semibold"\s+>\s+\{\{ monthly\.totalLabel \}\}/)
    expect(template).not.toMatch(/\bMRR\b|recurring/i)
  })
})

describe('proposals sent before the words changed', () => {
  let handle: Awaited<ReturnType<typeof openTestDatabase>> | undefined
  let artifactDir: string

  beforeEach(() => {
    artifactDir = mkdtempSync(join(tmpdir(), 'sales-proposal-words-'))
    process.env.SALES_PROPOSALS_DIR = artifactDir
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await handle?.close()
    handle = undefined
    rmSync(artifactDir, { recursive: true, force: true })
    delete process.env.SALES_PROPOSALS_DIR
  })

  async function sentProposal(pricingType: 'one_time' | 'monthly') {
    handle = await openTestDatabase()
    const db = handle.db
    const [admin] = await db.select().from(users).limit(1)
    const company = await createCompany(db, { name: 'Fixture Hauling Co' })
    const opportunity = await createOpportunity(db, { accountId: company.id, name: 'Fixture route', ownerUserId: admin!.id })
    const offer = await createOffer(db, { name: 'Fixture pickup', pricingType, defaultUnitPriceCents: 19900 })
    await addOpportunityLine(db, { opportunityId: opportunity.id, offerId: offer.id, quantity: 1 })
    const draft = await createDraftProposal(db, opportunity.id, admin!.id)
    await issueProposal(db, draft.proposal.id, admin!.id)
    await markProposalSent(db, draft.proposal.id, admin!.id)
    return { db, actor: admin!.id, proposalId: draft.proposal.id, revisionId: draft.current.id }
  }

  async function sentBeforeTheChange(pricingType: 'one_time' | 'monthly') {
    const sent = await sentProposal(pricingType)
    await sent.db.update(salesProposalRevisions).set({ priceWording: 'mrr' }).where(eq(salesProposalRevisions.id, sent.revisionId))
    return sent
  }

  async function rebuiltPdfText({ db, proposalId, revisionId }: Awaited<ReturnType<typeof sentProposal>>) {
    const [row] = await db.select().from(salesProposalRevisions).where(eq(salesProposalRevisions.id, revisionId))
    unlinkSync(absoluteArtifactPath(row!.generatedPdfPath!))
    const text = vi.spyOn(PDFDocument.prototype, 'text')
    await getOrRegeneratePdf(db, proposalId, revisionId)
    expect(text).toHaveBeenCalled()
    return text.mock.calls.map(call => String(call[0])).join('\n')
  }

  it('keep their words on screen and in a rebuilt PDF', async () => {
    const sent = await sentBeforeTheChange('monthly')
    const document = await getProposalDocument(sent.db, sent.proposalId, sent.revisionId)
    expect(proposalMonthlyWords(document)).toEqual({ suffix: 'MRR', totalLabel: 'Monthly recurring (MRR)', showTotal: true })
    const text = await rebuiltPdfText(sent)
    expect(text).toContain('$199.00 MRR')
    expect(text).toContain('Monthly recurring (MRR)  $199.00')
    expect(text).not.toMatch(/per month/i)
  })

  it('keep the $0 monthly total they were sent with', async () => {
    const sent = await sentBeforeTheChange('one_time')
    const document = await getProposalDocument(sent.db, sent.proposalId, sent.revisionId)
    expect(proposalMonthlyWords(document).showTotal).toBe(true)
    expect(await rebuiltPdfText(sent)).toContain('Monthly recurring (MRR)  $0.00')
  })

  it('get the new words only on a new revision', async () => {
    const sent = await sentBeforeTheChange('monthly')
    const next = await createProposalRevision(sent.db, sent.proposalId, sent.actor)
    expect((await getProposalDocument(sent.db, sent.proposalId, next.current.id)).priceWording).toBe(CURRENT_PRICE_WORDING)
    await issueProposal(sent.db, sent.proposalId, sent.actor)
    expect((await getProposalDocument(sent.db, sent.proposalId, next.current.id)).priceWording).toBe(CURRENT_PRICE_WORDING)
    expect((await getProposalDocument(sent.db, sent.proposalId, sent.revisionId)).priceWording).toBe('mrr')
  })

  it('a proposal issued now is rebuilt with the new words', async () => {
    const text = await rebuiltPdfText(await sentProposal('monthly'))
    expect(text).toContain('Total per month  $199.00')
    expect(text).not.toMatch(/MRR|recurring/i)
  })

  it('are marked with the old words by the migration', async () => {
    const file = join(tmpdir(), `sales-migrate-${randomUUID()}.sqlite`)
    const client = createClient({ url: `file:${file}` })
    const folder = new URL('../../drizzle/migrations/', import.meta.url)
    const apply = async (tag: string) => {
      for (const statement of readFileSync(new URL(`${tag}.sql`, folder), 'utf8').split('--> statement-breakpoint')) {
        if (statement.trim()) await client.execute(statement)
      }
    }
    try {
      const { entries } = JSON.parse(readFileSync(new URL('meta/_journal.json', folder), 'utf8')) as { entries: Array<{ tag: string }> }
      const target = '0015_sales_proposal_price_wording'
      for (const { tag } of entries.slice(0, entries.findIndex(entry => entry.tag === target))) {
        await apply(tag)
      }
      await client.execute('PRAGMA foreign_keys = OFF')
      await client.execute(`INSERT INTO sales_proposal_revisions (proposal_id, revision, status, title, sent_at, mrr_cents, created_at, updated_at) VALUES (1, 1, 'issued', 'Old', 1, 19900, 1, 1)`)
      await apply(target)
      const { rows } = await client.execute('SELECT price_wording, mrr_cents, status FROM sales_proposal_revisions')
      expect(rows[0]).toMatchObject({ price_wording: 'mrr', mrr_cents: 19900, status: 'issued' })
    } finally {
      client.close()
      try {
        unlinkSync(file)
      } catch {
        // Windows may keep a lock briefly.
      }
    }
  })
})
