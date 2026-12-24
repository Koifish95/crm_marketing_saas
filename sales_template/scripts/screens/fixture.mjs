/** Made-up data of a screens run. Fixed, so every run shows the same names. */
export const BUSINESS = 'Harborline Home Services'
export const ADMIN = { username: 'admin', email: 'admin@harborline.example' }

/** Sent through the website form endpoint, like a real website lead. */
export const WEBSITE_LEAD = {
  name: 'Dana Whitfield',
  email: 'dana@whitfield.example',
  phone: '801-555-0142',
  message: 'The gutters overflow at the back of the house. Could someone take a look this week?',
  service: 'Gutter repair',
  address: '12 Example Lane, Springfield, UT 84663',
  zip: '84663',
  timeline: 'This week',
}

export const PROSPECTS = [
  { name: 'Alder Creek Landscaping', city: 'Provo', state: 'UT', email: 'office@aldercreek.example', website: 'https://aldercreek.example' },
  { name: 'Brightwater Plumbing', city: 'Ogden', state: 'UT', email: 'hello@brightwater.example', website: 'https://brightwater.example' },
]

/** Typed into the public inquiry form by the journey. */
export const INQUIRY = {
  name: 'Jamie Ellison',
  email: 'jamie@ellison.example',
  phone: '801-555-0177',
  company: 'Ellison Property Group',
  message: 'We manage six small buildings and need one contractor for repairs.',
}

/** Every screen `--only` accepts, with the pictures it takes. */
export const SCREENS = {
  dashboard: ['dashboard'],
  leads: ['leads'],
  lead: ['lead'],
  convert: ['lead-convert', 'opportunity-from-lead'],
  prospects: ['prospects'],
  settings: ['settings'],
  proposal: ['proposal'],
  intake: ['intake-off-confirm', 'intake-on-confirm'],
  opportunity: ['opportunity-proposal-issued', 'opportunity-confirm-won'],
}

export const WIDTHS = [1440, 390]
