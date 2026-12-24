import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'vue/compiler-sfc'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

// NodeTypes values from the Vue template AST.
const ELEMENT = 1
const ATTRIBUTE = 6
const DIRECTIVE = 7

type TemplateProp = { type: number, name: string, value?: { content: string }, exp?: { content: string } }
type TemplateNode = { type: number, props?: TemplateProp[], children?: TemplateNode[] }

const conditions = (node: TemplateNode) => (node.props ?? [])
  .filter(prop => prop.type === DIRECTIVE && ['if', 'else-if', 'else'].includes(prop.name))
  .map(prop => prop.exp ? `v-${prop.name}="${prop.exp.content}"` : `v-${prop.name}`)

/** First matching element, with every v-if / v-else-if / v-else on it and above it. */
function findWithConditions(node: TemplateNode, match: (node: TemplateNode) => boolean, above: string[] = []): { node: TemplateNode, conditions: string[] } | null {
  const here = [...above, ...conditions(node)]
  if (node.type === ELEMENT && match(node)) {
    return { node, conditions: here }
  }
  for (const child of node.children ?? []) {
    const found = findWithConditions(child, match, here)
    if (found) {
      return found
    }
  }
  return null
}

/** What the Reporting panel and the period select inside it are conditional on. */
function reportingPlacement(source: string) {
  const ast = parse(source).descriptor.template!.ast as unknown as TemplateNode
  const panel = findWithConditions(ast, node => !!node.props?.some(prop => prop.type === ATTRIBUTE && prop.name === 'title' && prop.value?.content === 'Reporting'))
  const period = panel && findWithConditions({ ...panel.node, props: [] }, node => !!node.props?.some(prop => prop.type === DIRECTIVE && prop.name === 'model' && prop.exp?.content === 'preset'), panel.conditions)
  return { panel: panel?.conditions, period: period?.conditions }
}

describe('Dashboard prioritizes daily work', () => {
  const src = read('app/pages/dashboard.vue')

  it('leads with overdue and due-today counts, including zero', () => {
    expect(src.indexOf('Overdue activities')).toBeLessThan(src.indexOf('title="Reporting"'))
    expect(src.indexOf('Due today')).toBeLessThan(src.indexOf('title="Reporting"'))
    expect(src).toContain('data.current.activities.overdue')
    expect(src).toContain('data.current.activities.dueToday')
    expect(src).toContain('Nothing overdue.')
    expect(src).toContain('Nothing due today.')
  })

  it('puts waiting new leads first, with Call and Text when a phone is on file', () => {
    expect(src.indexOf('New leads waiting')).toBeLessThan(src.indexOf('Overdue activities'))
    expect(src.indexOf('No new leads waiting for a first call.')).toBeLessThan(src.indexOf('title="Work today"'))
    expect(src).toContain('waitingLeadsPath')
    expect(src).toContain('/leads?stage=new&screening=real')
    expect(src).toContain('telHref(lead.phone)')
    expect(src).toContain('smsHref(lead.phone)')
    expect(src).toContain('canSeeLeads && data.waitingLeads')
    expect(src).toContain('minute: \'2-digit\'')
    expect(src).not.toContain('toLocaleString()')
  })

  it('links work items to the related record and keeps queue URLs', () => {
    expect(src).toContain('/activities?queue=overdue')
    expect(src).toContain('/activities?queue=due_today')
    expect(src).toContain('/opportunities/${activity.opportunityId}')
    expect(src).toContain('/leads/${activity.leadId}')
    expect(src).toContain('/opportunities/${opportunity.id}')
  })

  it('keeps date ranges, pipeline, revenue, source and campaign reports', () => {
    expect(src).toContain('REPORT_RANGE_PRESETS')
    expect(src).toContain('Custom range')
    expect(src).toContain('type="date"')
    expect(src).toContain('Open pipeline (one-time)')
    expect(src).toContain('Open pipeline (one-time)')
    expect(src).toContain('Open pipeline per month')
    expect(src).toContain('Where the work came from')
    expect(src).toContain('showMonthly')
    expect(src).not.toContain('Won MRR')
    expect(src).not.toContain('Open pipeline MRR')
    expect(src).toContain('Campaign performance')
    expect(src).toContain('Opportunities')
    expect(src).toContain('stat-grid')
    expect(src).toContain('SalesLoading')
    expect(src).toContain('Could not load the dashboard.')
  })

  it('keeps reporting period controls available when the dashboard request fails', () => {
    // Outside the error/loading/success chain, so a bad period that makes the
    // request 400 can still be changed.
    expect(reportingPlacement(src)).toEqual({ panel: [], period: [] })
  })

  it('the placement check sees a Reporting panel moved inside the success branch', () => {
    const inside = src.replace('<template v-else-if="data">', '<template v-else-if="data"><AppPanel title="Reporting"><select v-model="preset" /></AppPanel>')
    expect(inside).not.toBe(src)
    expect(reportingPlacement(inside)).toEqual({ panel: ['v-else-if="data"'], period: ['v-else-if="data"'] })
  })
})

describe('Activities operate as a queue', () => {
  const src = read('app/pages/activities/index.vue')

  it('keeps queue query values, Mine filter, and create action', () => {
    expect(src).toContain('ACTIVITY_QUEUE_QUERY_VALUES')
    expect(src).toContain('path: \'/activities\'')
    expect(src).toContain('mine')
    expect(src).toContain('Create activity')
    expect(src).toContain('Due today')
    expect(src).toContain('Overdue')
  })

  it('supports quick completion with follow-up and record links', () => {
    expect(src).toContain('SalesActivityComplete')
    expect(src).toContain('nextActivity: payload.next')
    expect(src).toContain('/opportunities/${activity.opportunityId}')
    expect(src).toContain('/leads/${activity.leadId}')
    expect(src).toContain('No activities in this queue')
    expect(src).toContain('SalesLoading')
  })

  it('does not show the empty queue state when the queue failed to load', () => {
    expect(src).toContain('<AppAlert v-if="error || errorMessage">')
    expect(src).toContain('v-else-if="!pending && !error && !activities?.length"')
    expect(src).not.toContain('v-else-if="!pending && !activities?.length"')
  })
})
