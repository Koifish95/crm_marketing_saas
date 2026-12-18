import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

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
    expect(src).toContain('Open pipeline MRR')
    expect(src).toContain('Source performance (current attribution)')
    expect(src).toContain('Campaign performance')
    expect(src).toContain('Opportunities')
    expect(src).toContain('stat-grid')
    expect(src).toContain('SalesLoading')
    expect(src).toContain('Could not load the dashboard.')
  })

  it('keeps reporting period controls available when the dashboard request fails', () => {
    const tpl = src.slice(src.indexOf('<template>'))
    const reporting = tpl.indexOf('title="Reporting"')
    const successOpen = tpl.indexOf('<template v-else-if="data">')
    const successClose = tpl.indexOf('</template>', successOpen)
    // Reporting panel sits outside the error/loading/success chain, so a bad
    // period that makes the request 400 can still be changed.
    expect(successClose).toBeGreaterThan(successOpen)
    expect(reporting).toBeGreaterThan(successClose)
    const reportsOpen = tpl.indexOf('<template v-if="data && !error">')
    expect(reportsOpen).toBeGreaterThan(reporting)
    expect(tpl.slice(successClose, reportsOpen)).toContain('v-model="preset"')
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
