import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  filterProposals,
  formatProposalTimestamp,
  formatValidThrough,
  printProposalDocument,
  proposalDocumentPath,
  proposalFilterCounts,
  proposalFilterFromQuery,
  proposalRowDates,
  proposalStatusText,
  proposalStatusTone,
  revisionDownloads,
  revisionReviewState,
  revisionsNewestFirst,
  revisionTimeline,
} from '../../app/utils/proposal-desk'
import { addOpportunityLine, createOffer } from '../../server/services/commercial'
import {
  createDraftProposal,
  createProposalRevision,
  getOrRegeneratePdf,
  getProposalBundle,
  getProposalDocument,
  issueProposal,
  listProposalSummaries,
  markProposalSent,
} from '../../server/services/proposals'
import { createCompany, createOpportunity } from '../../server/services/sales'
import { users } from '../../server/database/schema'
import { openTestDatabase } from '../helpers/db'

// Synthetic fixture timestamps (UTC). 2026-12-03 18:00Z is Dec 3 in Denver.
const DEC_3 = Date.UTC(2026, 11, 3, 18)
const DEC_5 = Date.UTC(2026, 11, 5, 18)

describe('proposal list view helpers', () => {
  const rows = [
    { status: 'draft' },
    { status: 'issued' },
    { status: 'issued' },
    { status: 'accepted' },
    { status: 'declined' },
  ]

  it('reads the status filter from the query and ignores unknown values', () => {
    expect(proposalFilterFromQuery('issued')).toBe('issued')
    expect(proposalFilterFromQuery(['draft', 'issued'])).toBe('draft')
    expect(proposalFilterFromQuery('superseded')).toBe('all')
    expect(proposalFilterFromQuery(undefined)).toBe('all')
  })

  it('filters and counts by current revision status', () => {
    expect(filterProposals(rows, 'issued')).toHaveLength(2)
    expect(filterProposals(rows, 'all')).toHaveLength(5)
    expect(proposalFilterCounts(rows)).toEqual({ all: 5, draft: 1, issued: 2, accepted: 1, declined: 1 })
    expect(proposalFilterCounts([])).toEqual({ all: 0, draft: 0, issued: 0, accepted: 0, declined: 0 })
  })

  it('links to the revision document only when a revision id exists', () => {
    expect(proposalDocumentPath(4, 9)).toBe('/proposals/4/r/9')
    expect(proposalDocumentPath(4, null)).toBeNull()
  })

  it('shows Sent only for non-draft revisions and gives each status a tone', () => {
    expect(proposalStatusText('issued', DEC_5)).toBe('Issued · Sent')
    expect(proposalStatusText('issued', null)).toBe('Issued')
    expect(proposalStatusText('draft', DEC_5)).toBe('Draft')
    expect(proposalStatusTone('draft')).toBe('warning')
    expect(proposalStatusTone('accepted')).toBe('success')
    expect(proposalStatusTone('declined')).toBe('danger')
    expect(proposalStatusTone('mystery')).toBe('neutral')
  })

  it('formats stored timestamps and valid-through dates in business time', () => {
    expect(formatProposalTimestamp(DEC_3)).toBe('Dec 3, 2026')
    expect(formatProposalTimestamp(new Date(DEC_3).toISOString())).toBe('Dec 3, 2026')
    expect(formatProposalTimestamp(null)).toBeNull()
    expect(formatProposalTimestamp('not a date')).toBeNull()
    expect(formatValidThrough('2027-01-15')).toBe('Jan 15, 2027')
    expect(formatValidThrough('soon')).toBe('soon')
    expect(formatValidThrough(null)).toBeNull()
  })

  it('puts issued and sent dates first for issued rows, updated for drafts', () => {
    expect(proposalRowDates({
      status: 'issued',
      issuedAt: DEC_3,
      sentAt: DEC_5,
      updatedAt: DEC_5,
      validThrough: '2026-12-01',
      pastValidThrough: true,
    })).toEqual([
      { key: 'issued', label: 'Issued', value: 'Dec 3, 2026' },
      { key: 'sent', label: 'Sent', value: 'Dec 5, 2026' },
      { key: 'valid', label: 'Expired', value: 'Dec 1, 2026', overdue: true },
    ])
    expect(proposalRowDates({
      status: 'draft',
      issuedAt: null,
      sentAt: null,
      updatedAt: DEC_5,
      validThrough: null,
      pastValidThrough: false,
    })).toEqual([{ key: 'updated', label: 'Updated', value: 'Dec 5, 2026' }])
  })
})

describe('revision review helpers', () => {
  it('marks drafts editable and every issued state locked', () => {
    expect(revisionReviewState('draft', true)).toMatchObject({ locked: false, heading: 'Draft — not issued' })
    expect(revisionReviewState('issued', true)).toMatchObject({ locked: true, heading: 'Locked — issued snapshot' })
    expect(revisionReviewState('accepted', true)).toMatchObject({ locked: true, tone: 'success' })
    expect(revisionReviewState('superseded', false)).toMatchObject({ locked: true, heading: 'Locked — replaced by a later revision' })
    expect(revisionReviewState('issued', false).locked).toBe(true)
  })

  it('offers no downloads for drafts and the Opportunity downloads for issued revisions', () => {
    expect(revisionDownloads(2, { id: 5, status: 'draft', signedPdfPath: null })).toEqual([])
    expect(revisionDownloads(2, { id: 5, status: 'issued', signedPdfPath: null }).map(link => link.href))
      .toEqual(['/api/proposals/2/revisions/5/pdf'])
    expect(revisionDownloads(2, { id: 5, status: 'accepted', signedPdfPath: 'x/signed.pdf' })).toEqual([
      { key: 'pdf', label: 'Download PDF', href: '/api/proposals/2/revisions/5/pdf', newTab: false },
      { key: 'signed-view', label: 'View Signed PDF', href: '/api/proposals/2/revisions/5/signed?view=1', newTab: true },
      { key: 'signed', label: 'Download Signed PDF', href: '/api/proposals/2/revisions/5/signed', newTab: false },
    ])
  })

  it('lists lifecycle dates in order and orders revisions newest first', () => {
    expect(revisionTimeline({ id: 1, revision: 1, status: 'accepted', issuedAt: DEC_3, sentAt: null, acceptedAt: DEC_5 }))
      .toEqual([
        { key: 'issued', label: 'Issued', value: 'Dec 3, 2026' },
        { key: 'accepted', label: 'Accepted', value: 'Dec 5, 2026' },
      ])
    expect(revisionTimeline({ id: 1, revision: 1, status: 'draft', updatedAt: DEC_3 }))
      .toEqual([{ key: 'updated', label: 'Updated', value: 'Dec 3, 2026' }])
    expect(revisionsNewestFirst([{ revision: 1 }, { revision: 3 }, { revision: 2 }]).map(row => row.revision)).toEqual([3, 2, 1])
  })
})

describe('revision print control', () => {
  it('opens the print dialog of the given window once', () => {
    let calls = 0
    const target = {
      print: () => {
        calls += 1
      },
    }
    expect(printProposalDocument(target)).toBe(true)
    expect(calls).toBe(1)
  })

  it('does nothing where there is no print dialog', () => {
    expect(printProposalDocument(undefined)).toBe(false)
    expect(printProposalDocument({})).toBe(false)
    expect(printProposalDocument(null)).toBe(false)
  })
})

describe('proposal list and revision route against the service', () => {
  let handle: Awaited<ReturnType<typeof openTestDatabase>> | undefined
  let artifactDir: string | undefined

  beforeEach(() => {
    artifactDir = mkdtempSync(join(tmpdir(), 'sales-proposal-review-'))
    process.env.SALES_PROPOSALS_DIR = artifactDir
  })

  afterEach(async () => {
    await handle?.close()
    handle = undefined
    if (artifactDir) rmSync(artifactDir, { recursive: true, force: true })
    artifactDir = undefined
    delete process.env.SALES_PROPOSALS_DIR
  })

  it('gives each row the current revision id, so its direct link opens that revision', async () => {
    handle = await openTestDatabase()
    const db = handle.db
    const [admin] = await db.select().from(users).limit(1)
    const actor = admin!.id
    const company = await createCompany(db, { name: 'Fixture Hauling Co' })
    const opportunity = await createOpportunity(db, { accountId: company.id, name: 'Fixture route', ownerUserId: actor })
    const offer = await createOffer(db, { name: 'Fixture pickup', pricingType: 'one_time', defaultUnitPriceCents: 12500 })
    await addOpportunityLine(db, { opportunityId: opportunity.id, offerId: offer.id, quantity: 2 })

    const draft = await createDraftProposal(db, opportunity.id, actor)
    let [row] = await listProposalSummaries(db)
    expect(row).toMatchObject({ id: draft.proposal.id, revision: 1, revisionId: draft.current.id, status: 'draft', issuedAt: null })
    expect(row!.updatedAt).toBeTruthy()
    expect(revisionDownloads(row!.id, { id: row!.revisionId!, status: row!.status, signedPdfPath: null })).toEqual([])
    await expect(getOrRegeneratePdf(db, row!.id, row!.revisionId!)).rejects.toThrow(/Issue the Proposal/)

    await issueProposal(db, draft.proposal.id, actor)
    await markProposalSent(db, draft.proposal.id, actor)
    ;[row] = await listProposalSummaries(db)
    expect(row!.status).toBe('issued')
    expect(proposalRowDates(row!).map(date => date.key)).toEqual(['issued', 'sent'])
    const issuedRevisionId = row!.revisionId!
    const pdf = await getOrRegeneratePdf(db, row!.id, issuedRevisionId)
    expect(pdf.filename).toBe(`${row!.proposalNumber}-r1.pdf`)

    await createProposalRevision(db, draft.proposal.id, actor)
    ;[row] = await listProposalSummaries(db)
    expect(row).toMatchObject({ revision: 2, status: 'draft' })
    expect(row!.revisionId).not.toBe(issuedRevisionId)

    const document = await getProposalDocument(db, row!.id, row!.revisionId!)
    expect(document).toMatchObject({ revision: 2, status: 'draft' })

    const bundle = await getProposalBundle(db, row!.id)
    const old = bundle.revisions.find(item => item.id === issuedRevisionId)!
    expect(revisionReviewState(old.status, bundle.current.id === old.id).locked).toBe(true)
    expect(revisionReviewState(bundle.current.status, true).locked).toBe(false)
  })
})
