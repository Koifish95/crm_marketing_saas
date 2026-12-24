import { canUseCrmRole, registerNavItems } from '@crm/core/shared/utils/nav'
import { registerSettingsSections } from '@crm/core/shared/utils/settings-registry'
import { prospectDeskNavEnabled } from './prospect-desk-nav'

function salesVisible(ctx: { role?: string, accessRights?: string[] }) {
  return canUseCrmRole(ctx.role) && (
    ctx.role === 'ADMIN' || Boolean(ctx.accessRights?.includes('VIEW_SALES'))
  )
}

registerNavItems([
  {
    id: 'sales-prospects',
    to: '/prospects',
    label: 'Prospects',
    match: '/prospects',
    order: 11,
    visible: ctx => salesVisible(ctx) && prospectDeskNavEnabled.value,
  },
  {
    id: 'sales-companies',
    to: '/companies',
    label: 'Companies',
    match: '/companies',
    order: 12,
    visible: salesVisible,
  },
  {
    id: 'sales-opportunities',
    to: '/opportunities',
    label: 'Opportunities',
    match: '/opportunities',
    order: 16,
    visible: salesVisible,
  },
  {
    id: 'sales-activities',
    to: '/activities',
    label: 'Activities',
    match: '/activities',
    order: 20,
    visible: salesVisible,
  },
  {
    id: 'sales-contacts',
    to: '/contacts',
    label: 'Contacts',
    match: '/contacts',
    order: 24,
    visible: salesVisible,
  },
  {
    id: 'sales-leads',
    to: '/leads',
    label: 'Leads',
    match: '/leads',
    order: 10.5,
    visible: salesVisible,
  },
  {
    id: 'sales-campaigns',
    to: '/campaigns',
    label: 'Campaigns',
    match: '/campaigns',
    order: 55,
    visible: salesVisible,
  },
  {
    id: 'sales-offers',
    to: '/offers',
    label: 'Offers',
    match: '/offers',
    order: 58,
    visible: salesVisible,
  },
  {
    id: 'sales-proposals',
    to: '/proposals',
    label: 'Proposals',
    match: '/proposals',
    order: 59,
    visible: salesVisible,
  },
])

registerSettingsSections([
  {
    id: 'sales-access',
    to: '/settings/access',
    title: 'Access',
    description: 'Sales Access Rights registered on CRM Core.',
    order: 10,
  },
  {
    id: 'sales-intake',
    to: '/settings/intake',
    title: 'Public intake',
    description: 'Enable or disable the public inquiry form and edit its configuration.',
    order: 20,
  },
  {
    id: 'sales-lead-screening',
    to: '/settings/screening',
    title: 'Lead screening',
    description: 'Service area and daily digest time for screening website leads into Real, Suspicious, and Spam.',
    order: 25,
  },
  {
    id: 'sales-proposals',
    to: '/settings/proposals',
    title: 'Proposal letterhead',
    description: 'Instance-configurable seller identity for Proposal PDFs. Optional logo. No theme CMS.',
    order: 30,
  },
  {
    id: 'sales-prospects-settings',
    to: '/settings/prospects',
    title: 'Prospect desk',
    description: 'Practice states, send cap, templates, and the mailbox for business outreach.',
    order: 40,
  },
])
