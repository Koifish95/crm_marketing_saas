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
    description: 'See what each role can view and change.',
    order: 10,
  },
  {
    id: 'sales-intake',
    to: '/settings/intake',
    title: 'Public intake',
    description: 'Turn your inquiry form on or off, and choose its words and fields.',
    order: 20,
  },
  {
    id: 'sales-lead-screening',
    to: '/settings/screening',
    title: 'Lead screening',
    description: 'Choose who gets lead emails, the area you serve, and how website leads are sorted into Real, Suspicious, and Spam.',
    order: 25,
  },
  {
    id: 'sales-proposals',
    to: '/settings/proposals',
    title: 'Proposal letterhead',
    description: 'Your business name, contact details and logo, printed on every proposal.',
    order: 30,
  },
  {
    id: 'sales-prospects-settings',
    to: '/settings/prospects',
    title: 'Prospect desk',
    description: 'Which businesses to look for, the emails they get, the mailbox to send from, and the daily limit.',
    order: 40,
  },
])
