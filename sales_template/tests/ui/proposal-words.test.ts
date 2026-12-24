import { readFileSync } from 'node:fs'
import PDFDocument from 'pdfkit'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderProposalPdf } from '../../server/services/proposal-pdf'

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

  it('uses the same words on screen, with the monthly total only when there is one', () => {
    const template = readFileSync(new URL('../../app/components/ProposalDocumentView.vue', import.meta.url), 'utf8').split('<template>')[1]!
    expect(template).toMatch(/v-if="document\.mrrCents"\s+class="font-semibold"\s+>\s+Total per month/)
    expect(template).not.toMatch(/\bMRR\b|recurring/i)
  })
})
