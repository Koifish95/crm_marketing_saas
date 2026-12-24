// Behavior for the Sales settings pages (UI-4/6/8/9/10 settings routes, issue #12).
// Pure functions so the tests can run them without a browser. The server stays the
// authority: these checks only catch mistakes early and say what a save will change.
import { isUsStateCode, unknownTemplateTokens, type PublicProspectDeskConfig } from '#shared/utils/prospect-desk'

export type FieldErrors = Record<string, string>

/** Stable text form of a settings draft, for unsaved-change checks. */
export function settingsSnapshot(value: unknown) {
  return JSON.stringify(value ?? null)
}

export function hasUnsavedChanges(draft: unknown, saved: unknown) {
  return settingsSnapshot(draft) !== settingsSnapshot(saved)
}

/**
 * Draft to show after the saved settings reload. Unsaved edits are kept;
 * a draft with no edits follows the newly saved value.
 */
export function draftAfterReload<T>(draft: T | null, previousSaved: T | null, nextSaved: T): T {
  if (draft !== null && previousSaved !== null && hasUnsavedChanges(draft, previousSaved)) {
    return draft
  }
  return nextSaved
}

export type SubmitStep = 'fix' | 'confirm' | 'save'

/**
 * What the Save button does next: fix invalid fields first, then show the confirm list
 * once for a consequential save, then save (the second click or a plain save).
 */
export function nextSubmitStep(state: { errors: FieldErrors, consequences: string[], confirming: boolean }): SubmitStep {
  if (Object.keys(state.errors).length) {
    return 'fix'
  }
  if (state.consequences.length && !state.confirming) {
    return 'confirm'
  }
  return 'save'
}

export type Focusable = { focus: () => void }

/**
 * When a confirm step closes, the button that had focus is removed and focus falls back to
 * the page body. Hand it to the next control, but never take focus the operator moved.
 */
export function focusIfLost(next: Focusable | null | undefined, doc: { activeElement: unknown, body: unknown }) {
  if (!next || (doc.activeElement && doc.activeElement !== doc.body)) {
    return false
  }
  next.focus()
  return true
}

export function apiErrorMessage(caught: unknown, fallback: string) {
  const err = caught as { data?: { message?: string, statusMessage?: string }, statusMessage?: string }
  return err?.data?.message || err?.data?.statusMessage || fallback
}

export function savedAtLabel(date: Date) {
  return `Saved at ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

// ---------------------------------------------------------------- settings index

export type SettingsSectionLike = { id: string, title: string, description?: string, to: string }

export type SettingsTaskGroup = {
  key: string
  title: string
  description: string
  sections: SettingsSectionLike[]
}

const TASKS: Array<Omit<SettingsTaskGroup, 'sections'> & { ids: string[] }> = [
  { key: 'leads', title: 'Take in leads', description: 'What the public form asks, and who hears about each new lead.', ids: ['intake', 'screening'] },
  { key: 'prospects', title: 'Find and contact businesses', description: 'Who the prospect desk looks for, the mailbox, and how fast it sends.', ids: ['prospects'] },
  { key: 'proposals', title: 'Send proposals', description: 'The business details printed on every Proposal.', ids: ['proposals'] },
  { key: 'access', title: 'Decide who can do what', description: 'Access Rights that Sales checks on every page and action.', ids: ['access'] },
]

function sectionKey(section: SettingsSectionLike) {
  // Registry ids may be namespaced (for example `sales.intake`); the route is the stable part.
  return section.to.replace(/^\/settings\/?/, '') || section.id
}

/** Groups registered settings sections by the operator task they serve. Unknown sections are kept under "Other". */
export function groupSettingsByTask(sections: SettingsSectionLike[]): SettingsTaskGroup[] {
  const groups: SettingsTaskGroup[] = TASKS.map(({ ids: _ids, ...task }) => ({ ...task, sections: [] }))
  const other: SettingsSectionLike[] = []
  for (const section of sections) {
    const key = sectionKey(section)
    const index = TASKS.findIndex(task => task.ids.includes(key) || task.ids.includes(section.id))
    if (index === -1) {
      other.push(section)
    } else {
      groups[index]!.sections.push(section)
    }
  }
  if (other.length) {
    groups.push({ key: 'other', title: 'Other settings', description: 'Sections registered by other parts of the app.', sections: other })
  }
  return groups.filter(group => group.sections.length)
}

// ---------------------------------------------------------------- prospect desk

export type ProspectDraft = {
  form: PublicProspectDeskConfig
  statesText: string
}

/** Practice states as typed: two-letter codes separated by commas or spaces. Empty or "All" means every state. */
export function statesFromText(text: string) {
  const trimmed = text.trim()
  if (!trimmed || /^all$/i.test(trimmed)) {
    return []
  }
  return trimmed.split(/[\s,;]+/).map(code => code.toUpperCase()).filter(Boolean)
}

export function statesToText(states: string[]) {
  return states.length === 50 ? 'All' : states.join(', ')
}

function wholeNumberError(value: unknown, min: number, max: number) {
  const number = typeof value === 'number' ? value : Number(value)
  if (value === '' || value === null || value === undefined || !Number.isInteger(number)) {
    return 'Enter a whole number.'
  }
  if (number < min || number > max) {
    return `Use a number from ${min} to ${max}.`
  }
  return ''
}

export function prospectSettingsErrors(draft: ProspectDraft): FieldErrors {
  const { form } = draft
  const errors: FieldErrors = {}
  const unknownStates = statesFromText(draft.statesText).filter(code => !isUsStateCode(code))
  if (unknownStates.length) {
    errors.practiceStates = `Not a US state code: ${unknownStates.join(', ')}. Use two letters, for example UT.`
  }
  if (!form.targetCategories.length) {
    errors.targetCategories = 'Pick at least one business type.'
  }
  const ranges: Array<[keyof PublicProspectDeskConfig, number, number]> = [
    ['dailyCap', 1, 50],
    ['sendStartHour', 0, 23],
    ['sendEndHour', 1, 24],
    ['minutesBetweenSends', 1, 240],
    ['secondTouchDays', 1, 30],
    ['thirdTouchDays', 2, 60],
    ['bouncePauseLine', 1, 20],
    ['smtpPort', 1, 65535],
    ['imapPort', 1, 65535],
  ]
  for (const [key, min, max] of ranges) {
    const message = wholeNumberError(form[key], min, max)
    if (message) {
      errors[key] = message
    }
  }
  if (!errors.sendStartHour && !errors.sendEndHour && Number(form.sendEndHour) <= Number(form.sendStartHour)) {
    errors.sendEndHour = 'The window must end after it starts.'
  }
  // Each touch offset is checked on its own, as the server does. The send order already
  // requires the second touch before the last, so equal offsets stay a supported schedule.
  form.templates.forEach((template, index) => {
    const unknown = unknownTemplateTokens([template])
    if (unknown.length) {
      errors[`template${index}`] = `Only {{business}}, {{city}}, {{address}} and {{unsubscribe}} work. Remove ${unknown.join(', ')}.`
    }
  })
  if (form.publicBaseUrl.trim() && !/^https?:\/\/\S+$/i.test(form.publicBaseUrl.trim())) {
    errors.publicBaseUrl = 'Start with http:// or https://, or leave it empty.'
  }
  return errors
}

/**
 * The PATCH body. The saved mailbox password is never sent back to the browser, so a blank
 * password field means "keep the saved one": the field is left out and the server keeps it.
 */
export function prospectSettingsPayload(draft: ProspectDraft, password: string) {
  const { passwordSet: _passwordSet, senderPaused: _paused, senderPausedReason: _reason, sendingStarted: _started, ownerAlertsNeedAddress: _needAddress, ...form } = draft.form
  const body: Record<string, unknown> = {
    ...form,
    practiceStates: statesFromText(draft.statesText),
  }
  if (password.trim()) {
    body.mailboxPassword = password
  }
  return body
}

/** Changes that affect sending or who sees the desk. Listed before the save so the owner confirms them. */
export function prospectConsequences(saved: PublicProspectDeskConfig, draft: ProspectDraft, password: string) {
  const next = draft.form
  const list: string[] = []
  if (saved.enabled && !next.enabled) {
    list.push('Turns Prospects off. The Prospects page and menu item are hidden for everyone.')
  }
  if (!saved.enabled && next.enabled) {
    list.push('Turns Prospects on for this app.')
  }
  if (Number(next.dailyCap) > saved.dailyCap) {
    list.push(`Raises the daily send cap from ${saved.dailyCap} to ${next.dailyCap}.`)
  }
  if (
    next.smtpHost !== saved.smtpHost || Number(next.smtpPort) !== saved.smtpPort || next.smtpSecure !== saved.smtpSecure
    || next.imapHost !== saved.imapHost || Number(next.imapPort) !== saved.imapPort
    || next.mailboxUsername !== saved.mailboxUsername || password.trim()
  ) {
    list.push(saved.passwordSet && password.trim()
      ? 'Replaces the saved mailbox password and uses the mailbox details below for outreach.'
      : 'Changes the mailbox used to send outreach and read replies.')
  }
  if (settingsSnapshot(next.templates) !== settingsSnapshot(saved.templates)) {
    list.push('Changes the outreach email text used for the next emails sent.')
  }
  return list
}

// ---------------------------------------------------------------- lead screening

export type ScreeningDraft = {
  zipPrefixes: string
  states: string
  digestHour: number | string
  digestTimeZone: string
  recipients: string[]
}

export const EMAIL_PATTERN = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/

export function splitList(value: string) {
  return value.split(/[,\s]+/).map(item => item.trim()).filter(Boolean)
}

export function isKnownTimeZone(zone: string) {
  if (!zone.trim()) {
    return false
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone.trim() })
    return true
  } catch {
    return false
  }
}

export function screeningErrors(draft: ScreeningDraft): FieldErrors {
  const errors: FieldErrors = {}
  const badZips = splitList(draft.zipPrefixes).filter(prefix => !/^\d{1,5}$/.test(prefix))
  if (badZips.length) {
    errors.zipPrefixes = `ZIP prefixes are 1 to 5 digits. Fix ${badZips.join(', ')}.`
  }
  // Only US state codes survive the save, so anything else is rejected here instead of being dropped silently.
  const badStates = splitList(draft.states).filter(state => !isUsStateCode(state.toUpperCase()))
  if (badStates.length) {
    errors.states = `Not a US state code: ${badStates.join(', ')}. Use two letters, for example UT.`
  }
  const hour = wholeNumberError(draft.digestHour, 0, 23)
  if (hour) {
    errors.digestHour = hour
  }
  if (!isKnownTimeZone(draft.digestTimeZone)) {
    errors.digestTimeZone = 'Unknown time zone. Use a name like America/Denver.'
  }
  if (draft.recipients.length > 10) {
    errors.recipients = 'Up to 10 addresses.'
  }
  return errors
}

/** Result of typing an address into "Add an email address". */
export function addRecipient(recipients: string[], typed: string): { recipients: string[], error: string } {
  const address = typed.trim().toLowerCase()
  if (!EMAIL_PATTERN.test(address)) {
    return { recipients, error: 'Enter a valid email address.' }
  }
  if (recipients.includes(address)) {
    return { recipients, error: `${address} is already on the list.` }
  }
  if (recipients.length >= 10) {
    return { recipients, error: 'Up to 10 addresses.' }
  }
  return { recipients: [...recipients, address], error: '' }
}

export function screeningPayload(draft: ScreeningDraft) {
  return {
    serviceAreaZipPrefixes: splitList(draft.zipPrefixes),
    serviceAreaStates: [...new Set(splitList(draft.states).map(state => state.toUpperCase()))],
    digestHour: Number(draft.digestHour),
    digestTimeZone: draft.digestTimeZone.trim(),
    alertRecipients: draft.recipients,
  }
}

export function screeningConsequences(savedRecipients: string[], draft: ScreeningDraft) {
  const removed = savedRecipients.filter(address => !draft.recipients.includes(address))
  const list: string[] = []
  if (removed.length) {
    list.push(`Stops lead emails to ${removed.join(', ')}.`)
  }
  if (savedRecipients.length && !draft.recipients.length) {
    list.push('Leaves the list empty. Lead emails then go to the account default address, if there is one.')
  }
  return list
}

// ---------------------------------------------------------------- public intake

export type IntakeFieldDraft = {
  id: string
  label: string
  visible: boolean
  required: boolean
  order: number
  helpText: string
}

export type IntakeDraft = {
  enabled: boolean
  introText: string
  helpText: string
  submitLabel: string
  thankYouText: string
  unavailableText: string
  fields: IntakeFieldDraft[]
}

/** These three are always required; the server refuses to make them optional. */
export const LOCKED_INTAKE_FIELDS = ['firstName', 'lastName', 'email']

export function intakeErrors(draft: IntakeDraft): FieldErrors {
  const errors: FieldErrors = {}
  if (!draft.submitLabel.trim()) {
    errors.submitLabel = 'The button needs a label.'
  } else if (draft.submitLabel.trim().length > 80) {
    errors.submitLabel = 'Keep the button label to 80 characters.'
  }
  for (const key of ['introText', 'helpText', 'thankYouText', 'unavailableText'] as const) {
    if (draft[key].length > 2000) {
      errors[key] = 'Keep this to 2000 characters.'
    }
  }
  for (const field of draft.fields) {
    if (!field.label.trim()) {
      errors[`field.${field.id}.label`] = 'Every field needs a label.'
    }
    if (!Number.isInteger(Number(field.order)) || (field.order as unknown) === '') {
      errors[`field.${field.id}.order`] = 'Enter a whole number.'
    }
    if (field.helpText.length > 500) {
      errors[`field.${field.id}.helpText`] = 'Keep help to 500 characters.'
    }
  }
  return errors
}

export function intakeConsequences(savedEnabled: boolean, draft: IntakeDraft) {
  if (!savedEnabled && draft.enabled) {
    return ['Opens the public /inquire page. Anyone with the link can send you a lead.']
  }
  if (savedEnabled && !draft.enabled) {
    return ['Closes the public /inquire page. Your own website\'s lead form keeps working.']
  }
  return []
}

export function sortedIntakeFields(fields: IntakeFieldDraft[]) {
  return [...fields].sort((a, b) => Number(a.order) - Number(b.order))
}

// ---------------------------------------------------------------- proposal letterhead

export type LetterheadDraft = {
  businessName: string
  address: string
  phone: string
  email: string
  website: string
  footer: string
}

export function letterheadErrors(draft: LetterheadDraft): FieldErrors {
  const errors: FieldErrors = {}
  if (!draft.businessName.trim()) {
    errors.businessName = 'Enter the business or legal name printed on Proposals.'
  } else if (draft.businessName.trim().length > 200) {
    errors.businessName = 'Keep the name to 200 characters.'
  }
  if (draft.email.trim() && !EMAIL_PATTERN.test(draft.email.trim())) {
    errors.email = 'Enter a valid email address, or leave it empty.'
  }
  const limits: Array<[keyof LetterheadDraft, number]> = [['address', 800], ['phone', 80], ['email', 200], ['website', 200], ['footer', 4000]]
  for (const [key, max] of limits) {
    if (!errors[key] && draft[key].length > max) {
      errors[key] = `Keep this to ${max} characters.`
    }
  }
  return errors
}

export const LOGO_TYPES = ['image/png', 'image/jpeg']

export function logoFileError(file: { type: string, size: number }) {
  if (!LOGO_TYPES.includes(file.type)) {
    return 'Use a PNG or JPEG image.'
  }
  return ''
}
