export const companyName = 'Strategic Insights Consulting'
export const platformName = 'Nuxxion'
export const productName = 'Nuxxion Martial Arts'

export const companyLine = 'Nuxxion is developed and operated by Strategic Insights Consulting.'

/** Off until the owner approves the Terms and Privacy text. */
export const legalTextApproved = false

export const legalPagePaths = ['/privacy', '/terms'] as const

export const nav = [
  { label: 'Website + Sales', to: '/' },
  { label: 'Martial Arts', to: '/martial-arts' },
  { label: 'Product', to: '/product' },
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'About', to: '/about' },
] as const

export const localServicesSteps = [
  { title: 'A request comes in', text: 'A customer fills in the quote form on your website.' },
  { title: 'Spam is screened out', text: 'Each request is sorted as real, suspicious, or spam before it reaches you.' },
  { title: 'You get an email', text: 'Each real lead is emailed to you within a minute.' },
  { title: 'You follow up', text: 'The lead stays on your follow-up list until someone calls back.' },
] as const

export const localServicesFeatures = [
  { title: 'A website with a quote form', text: 'A site built for your business, with a quote form that sends each request straight into your lead list.' },
  { title: 'Spam screening', text: 'Incoming requests are screened. Real leads come to you right away, suspicious ones wait in a daily digest, and spam is kept out of your way.' },
  { title: 'An email for each real lead', text: 'Each real lead is emailed to you within a minute, so you can call back while the customer is still looking.' },
  { title: 'A follow-up list', text: 'Every lead and callback in one list, so you can see who still needs a call and nobody slips through.' },
  { title: 'Quotes and proposals', text: 'Turn a lead into an opportunity, put together a quote, and send a proposal from the same place.' },
  { title: 'Operated for you', text: 'We host the website and the CRM, keep backups, and apply updates.' },
] as const

export const workflow = [
  { title: 'Inquiry', text: 'Someone asks about training. Staff can enter the household, or the family can request a trial online when that page is turned on.' },
  { title: 'Household', text: 'The contact and each prospective member stay together. A guardian can hold more than one person, and an adult can be their own contact.' },
  { title: 'Trial', text: 'Each intro is its own scheduled attempt, tied to one person and one program.' },
  { title: 'Confirmation', text: 'A follow-up call is the work of confirming that the intro is still happening.' },
  { title: 'Attendance', text: 'Staff record attended, no-show, or cancelled. The household does not collapse into one person’s result.' },
  { title: 'Follow-up', text: 'Open calls show who still needs attention: confirmation, event follow-up, or a manual callback.' },
  { title: 'Joined or lost', text: 'Each person is marked joined or lost. Joined is a staff decision. Membership billing stays in the academy’s existing system.' },
] as const

export const outcomes = [
  {
    eyebrow: 'Follow-up',
    title: 'Know what needs attention',
    text: 'The dashboard and follow-up list show which households still need a call, which intros are coming up, and which people have already joined or been lost.',
  },
  {
    eyebrow: 'Households',
    title: 'Keep the family with the inquiry',
    text: 'A lead is a household, not a single name in a spreadsheet. Each prospective member has a program, a trial history, and their own joined or lost outcome.',
  },
  {
    eyebrow: 'Attribution',
    title: 'See what produces members',
    text: 'Campaigns, sources, and reports stay on the inquiry. Staff can see which effort produced the trial and which people joined, without treating that number as cash collected.',
  },
] as const

export const faqs = [
  {
    question: 'Does Nuxxion replace my gym-management software?',
    answer: 'No. Nuxxion Martial Arts is the acquisition workflow in front of the system you already use for billing, waivers, and day-to-day member operations.',
  },
  {
    question: 'Can families schedule trials online?',
    answer: 'Yes, when you turn on the public trial page. A family picks an available intro. That submission creates a new household. It does not silently merge with an existing one.',
  },
  {
    question: 'Can several family members stay under one household?',
    answer: 'Yes. The household holds the contact. Each prospective member is a separate person with a program, trial history, and their own joined or lost result.',
  },
  {
    question: 'Can I see where inquiries came from?',
    answer: 'Yes. Campaigns, events, and sources can be recorded on the household. Reports show which of those efforts produced trials and joins.',
  },
  {
    question: 'Does Nuxxion send texts or email?',
    answer: 'No. It does not send SMS, email, or WhatsApp. Staff make the confirmation and conversion calls themselves and record the outcome in the follow-up list.',
  },
  {
    question: 'What happens when someone joins?',
    answer: 'Staff mark that person joined and record the membership rate you choose to track. Nuxxion does not charge a card or create a membership. Billing continues in your existing system.',
  },
  {
    question: 'Is one academy’s data mixed with another’s?',
    answer: 'No. Each academy environment has its own database and files. Staff at one academy cannot open another academy’s records.',
  },
  {
    question: 'How do I get started?',
    answer: 'Request a demo. We review the academy and contact you to arrange a walkthrough. There is no self-service signup on this site.',
  },
] as const

export const pages = [
  { path: '/', title: 'Nuxxion · Website + Sales for local service businesses', description: 'A website with a quote form, plus a Sales CRM that screens out spam, emails you each real lead, keeps your follow-up list, and sends quotes and proposals.' },
  { path: '/martial-arts', title: 'Nuxxion Martial Arts', description: 'Turn more martial arts inquiries into members. Nuxxion Martial Arts is the acquisition CRM for trials, follow-up, and conversion.' },
  { path: '/product', title: 'Product', description: 'Nuxxion Martial Arts keeps inquiries, trials, follow-up, and joins in one operating workflow for martial arts academies.' },
  { path: '/how-it-works', title: 'How it works', description: 'From inquiry to trial, confirmation, attendance, follow-up, and joined or lost. The martial arts acquisition workflow in Nuxxion.' },
  { path: '/about', title: 'About', description: 'Nuxxion is software for practical acquisition work. Nuxxion Martial Arts is developed and operated by Strategic Insights Consulting.' },
  { path: '/demo', title: 'Request a demo', description: 'Request a walkthrough of Nuxxion Martial Arts. We will contact you to arrange it.' },
  { path: '/privacy', title: 'Privacy', description: 'Draft privacy notice for the Nuxxion marketing site and demo request form.' },
  { path: '/terms', title: 'Terms', description: 'Draft terms for the Nuxxion marketing site. Requesting a demo is not a customer agreement.' },
] as const

export function isLegalPage(path: string) {
  return (legalPagePaths as readonly string[]).includes(path)
}

export function publishedPages(approved = legalTextApproved) {
  return approved ? [...pages] : pages.filter(page => !isLegalPage(page.path))
}

export function legalLinksVisible(approved = legalTextApproved) {
  return approved
}

export function legalRobotsContent(approved = legalTextApproved) {
  return approved ? undefined : 'noindex'
}

export function trimSiteUrl(siteUrl: string) {
  return String(siteUrl).replace(/\/$/, '')
}

export function canonicalHref(siteUrl: string, path: string) {
  return `${trimSiteUrl(siteUrl)}${path}`
}

export function robotsTxt(siteUrl: string) {
  return `User-agent: *\nAllow: /\n\nSitemap: ${trimSiteUrl(siteUrl)}/sitemap.xml\n`
}

export function sitemapXml(siteUrl: string, approved = legalTextApproved) {
  const origin = trimSiteUrl(siteUrl)
  const urls = publishedPages(approved).map(page => `  <url><loc>${origin}${page.path}</loc></url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}
