// Sales settings pages (issue #12). Runs the page logic in app/utils/sales-settings.ts:
// grouping by task, unsaved-edit detection, field validation, the confirm list before
// consequential saves, and the masked mailbox password. Route and guard checks read the
// page files only because definePageMeta cannot run outside Nuxt.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { baseProspectDeskConfig, publicProspectDeskConfig } from '#shared/utils/prospect-desk'
import {
  addRecipient,
  groupSettingsByTask,
  hasUnsavedChanges,
  intakeConsequences,
  intakeErrors,
  letterheadErrors,
  logoFileError,
  prospectConsequences,
  prospectSettingsErrors,
  prospectSettingsPayload,
  draftAfterReload,
  focusIfLost,
  nextSubmitStep,
  screeningConsequences,
  screeningErrors,
  screeningPayload,
  sortedIntakeFields,
  statesFromText,
  statesToText,
  type IntakeDraft,
  type ProspectDraft,
} from '../../app/utils/sales-settings'
import { UNSAVED_LEAVE_MESSAGE, installUnsavedSettingsGuard } from '../../app/composables/useUnsavedSettingsGuard'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')

function savedDesk(overrides: Partial<ReturnType<typeof baseProspectDeskConfig>> = {}) {
  return publicProspectDeskConfig({ ...baseProspectDeskConfig(), enabled: true, mailboxPassword: 'synthetic-secret', ...overrides })
}

function deskDraft(saved = savedDesk()): ProspectDraft {
  return {
    statesText: statesToText(saved.practiceStates),
    form: { ...saved, targetCategories: [...saved.targetCategories], templates: saved.templates.map(t => ({ ...t })) as typeof saved.templates },
  }
}

function intakeDraft(): IntakeDraft {
  return {
    enabled: false,
    introText: 'Tell us about the job.',
    helpText: '',
    submitLabel: 'Send',
    thankYouText: 'Thanks.',
    unavailableText: 'Closed.',
    fields: [
      { id: 'email', label: 'Email', visible: true, required: true, order: 3, helpText: '' },
      { id: 'firstName', label: 'First name', visible: true, required: true, order: 1, helpText: '' },
    ],
  }
}

describe('settings index groups sections by operator task', () => {
  const sections = [
    { id: 'sales-access', title: 'Access', to: '/settings/access' },
    { id: 'sales-intake', title: 'Public intake', to: '/settings/intake' },
    { id: 'sales-lead-screening', title: 'Lead screening', to: '/settings/screening' },
    { id: 'sales-proposals', title: 'Proposal letterhead', to: '/settings/proposals' },
    { id: 'sales-prospects-settings', title: 'Prospect desk', to: '/settings/prospects' },
    { id: 'billing', title: 'Billing', to: '/settings/billing' },
  ]

  it('puts every registered section in exactly one task and keeps unknown ones', () => {
    const groups = groupSettingsByTask(sections)
    expect(groups.map(group => group.title)).toEqual([
      'Take in leads',
      'Find and contact businesses',
      'Send proposals',
      'Decide who can do what',
      'Other settings',
    ])
    expect(groups[0]!.sections.map(section => section.to)).toEqual(['/settings/intake', '/settings/screening'])
    expect(groups.flatMap(group => group.sections)).toHaveLength(sections.length)
  })

  it('drops empty tasks', () => {
    expect(groupSettingsByTask([sections[0]!]).map(group => group.key)).toEqual(['access'])
    expect(groupSettingsByTask([])).toEqual([])
  })
})

describe('unsaved edits', () => {
  it('keeps unsaved edits when the saved settings reload, for example after a logo upload', () => {
    const before = { businessName: 'Synthetic Co', footer: 'Old' }
    const reloaded = { businessName: 'Synthetic Co', footer: 'Old' }
    const edited = { businessName: 'Edited name', footer: 'Old' }
    expect(draftAfterReload(edited, before, reloaded)).toBe(edited)
    expect(draftAfterReload({ ...before }, before, { businessName: 'Server', footer: 'Old' })).toEqual({ businessName: 'Server', footer: 'Old' })
    expect(draftAfterReload(null, null, reloaded)).toBe(reloaded)
  })

  it('notices a change and its undo', () => {
    const saved = deskDraft()
    const draft = deskDraft()
    expect(hasUnsavedChanges(draft, saved)).toBe(false)
    draft.form.dailyCap += 1
    expect(hasUnsavedChanges(draft, saved)).toBe(true)
    draft.form.dailyCap -= 1
    expect(hasUnsavedChanges(draft, saved)).toBe(false)
    draft.form.templates[2].body += ' '
    expect(hasUnsavedChanges(draft, saved)).toBe(true)
  })

  it('every settings form page asks before leaving with unsaved edits and shows save status', () => {
    for (const page of ['intake', 'proposals', 'prospects', 'screening']) {
      const src = read(`app/pages/settings/${page}.vue`)
      expect(src, page).toContain('useUnsavedSettingsGuard(dirty)')
      expect(src, page).toContain('<SettingsSaveBar')
      expect(src, page).toContain('SalesLoading')
      expect(src, page).toContain('Try again')
    }
  })
})

describe('prospect desk settings', () => {
  it('accepts the saved defaults', () => {
    expect(prospectSettingsErrors(deskDraft())).toEqual({})
  })

  it('flags invalid input field by field', () => {
    const draft = deskDraft()
    draft.statesText = 'UT, ZZ, Idaho'
    draft.form.targetCategories = []
    draft.form.dailyCap = 51
    draft.form.sendStartHour = 18
    draft.form.sendEndHour = 9
    draft.form.secondTouchDays = 31
    draft.form.smtpPort = '' as never
    draft.form.templates[0].subject = 'Hello {{owner}}'
    draft.form.publicBaseUrl = 'example.com'
    const errors = prospectSettingsErrors(draft)
    expect(errors.practiceStates).toContain('ZZ, IDAHO')
    expect(errors.targetCategories).toBeTruthy()
    expect(errors.dailyCap).toBe('Use a number from 1 to 50.')
    expect(errors.sendEndHour).toBe('The window must end after it starts.')
    expect(errors.secondTouchDays).toBe('Use a number from 1 to 30.')
    expect(errors.thirdTouchDays).toBeUndefined()
    expect(errors.smtpPort).toBe('Enter a whole number.')
    expect(errors.template0).toContain('{{owner}}')
    expect(errors.template1).toBeUndefined()
    expect(errors.publicBaseUrl).toBeTruthy()
  })

  it('keeps every touch schedule the server accepts, including equal offsets', () => {
    for (const [second, third] of [[7, 7], [10, 3], [30, 2]]) {
      const draft = deskDraft(savedDesk({ secondTouchDays: second, thirdTouchDays: third }))
      expect(prospectSettingsErrors(draft), `${second}/${third}`).toEqual({})
      draft.form.dailyCap += 1
      expect(prospectSettingsErrors(draft), 'an unrelated edit still saves').toEqual({})
      const payload = prospectSettingsPayload(draft, '')
      expect(payload.secondTouchDays).toBe(second)
      expect(payload.thirdTouchDays).toBe(third)
    }
  })

  it('reads typed states the same way as before', () => {
    expect(statesFromText(' ut  id;nv ')).toEqual(['UT', 'ID', 'NV'])
    expect(statesFromText('All')).toEqual([])
    expect(statesFromText('')).toEqual([])
  })

  it('keeps the saved mailbox password when the field is blank, and never echoes masked fields', () => {
    const draft = deskDraft()
    const blank = prospectSettingsPayload(draft, '   ')
    expect(blank).not.toHaveProperty('mailboxPassword')
    expect(blank).not.toHaveProperty('passwordSet')
    expect(blank).not.toHaveProperty('senderPaused')
    expect(blank).not.toHaveProperty('sendingStarted')
    expect(prospectSettingsPayload(draft, 'new-synthetic').mailboxPassword).toBe('new-synthetic')
  })

  it('lists consequential changes for a second confirm click', () => {
    const saved = savedDesk({ dailyCap: 10 })
    expect(prospectConsequences(saved, deskDraft(saved), '')).toEqual([])
    const draft = deskDraft(saved)
    draft.form.enabled = false
    draft.form.dailyCap = 25
    draft.form.smtpHost = 'smtp.example.test'
    draft.form.templates[0].subject = 'New subject'
    const list = prospectConsequences(saved, draft, '')
    expect(list).toHaveLength(4)
    expect(list[0]).toContain('Turns Prospects off')
    expect(list[1]).toBe('Raises the daily send cap from 10 to 25.')
    // Lowering the cap or editing a plain label is not consequential.
    const safe = deskDraft(saved)
    safe.form.dailyCap = 5
    safe.form.opportunityLabel = 'Websites'
    expect(prospectConsequences(saved, safe, '')).toEqual([])
    expect(prospectConsequences(saved, deskDraft(saved), 'typed')[0]).toContain('Replaces the saved mailbox password')
  })
})

describe('lead screening settings', () => {
  const base = { zipPrefixes: '84, 83', states: 'UT', digestHour: 7, digestTimeZone: 'America/Denver', recipients: ['owner@example.test'] }

  it('accepts valid settings and builds the same body as before', () => {
    expect(screeningErrors(base)).toEqual({})
    expect(screeningPayload(base)).toEqual({
      serviceAreaZipPrefixes: ['84', '83'],
      serviceAreaStates: ['UT'],
      digestHour: 7,
      digestTimeZone: 'America/Denver',
      alertRecipients: ['owner@example.test'],
    })
  })

  it('flags invalid input', () => {
    const errors = screeningErrors({ ...base, zipPrefixes: '84, 8x1', states: 'U', digestHour: 24, digestTimeZone: 'Mars/Olympus' })
    expect(errors.zipPrefixes).toContain('8x1')
    expect(errors.states).toContain('U')
    expect(errors.digestHour).toBe('Use a number from 0 to 23.')
    expect(errors.digestTimeZone).toContain('Unknown time zone')
  })

  it('rejects state tokens the save would drop, so the saved area matches what was typed', () => {
    expect(screeningErrors({ ...base, states: 'UT, XX' }).states).toContain('XX')
    expect(screeningErrors({ ...base, states: 'Utah' }).states).toContain('Utah')
    expect(screeningErrors({ ...base, states: 'ut id' })).toEqual({})
    expect(screeningPayload({ ...base, states: 'ut, ID ut' }).serviceAreaStates).toEqual(['UT', 'ID'])
  })

  it('adds addresses lowercased, refuses bad, duplicate and eleventh addresses', () => {
    expect(addRecipient([], ' Owner@Example.TEST ')).toEqual({ recipients: ['owner@example.test'], error: '' })
    expect(addRecipient([], 'nope').error).toBe('Enter a valid email address.')
    expect(addRecipient(['a@example.test'], 'A@example.test').error).toContain('already on the list')
    const full = Array.from({ length: 10 }, (_, i) => `p${i}@example.test`)
    expect(addRecipient(full, 'new@example.test')).toEqual({ recipients: full, error: 'Up to 10 addresses.' })
  })

  it('asks before removing who gets lead emails', () => {
    expect(screeningConsequences(['a@example.test'], { ...base, recipients: ['a@example.test', 'b@example.test'] })).toEqual([])
    const list = screeningConsequences(['a@example.test', 'b@example.test'], { ...base, recipients: [] })
    expect(list[0]).toBe('Stops lead emails to a@example.test, b@example.test.')
    expect(list[1]).toContain('account default address')
  })
})

describe('public intake settings', () => {
  it('flags an empty button label, blank field label and a non-number order', () => {
    const draft = intakeDraft()
    expect(intakeErrors(draft)).toEqual({})
    draft.submitLabel = '  '
    draft.fields[0]!.label = ''
    draft.fields[1]!.order = 1.5
    const errors = intakeErrors(draft)
    expect(errors.submitLabel).toBeTruthy()
    expect(errors['field.email.label']).toBeTruthy()
    expect(errors['field.firstName.order']).toBe('Enter a whole number.')
  })

  it('confirms opening or closing the public page only', () => {
    const draft = intakeDraft()
    expect(intakeConsequences(false, draft)).toEqual([])
    draft.enabled = true
    expect(intakeConsequences(false, draft)[0]).toContain('Opens the public /inquire page')
    expect(intakeConsequences(true, { ...draft, enabled: false })[0]).toContain('keeps working')
  })

  it('shows fields in their form order', () => {
    expect(sortedIntakeFields(intakeDraft().fields).map(field => field.id)).toEqual(['firstName', 'email'])
  })
})

describe('proposal letterhead settings', () => {
  const base = { businessName: 'Synthetic Hauling Co', address: '', phone: '', email: '', website: '', footer: '' }

  it('requires a business name and a valid optional email', () => {
    expect(letterheadErrors(base)).toEqual({})
    expect(letterheadErrors({ ...base, businessName: ' ' }).businessName).toBeTruthy()
    expect(letterheadErrors({ ...base, email: 'office at example' }).email).toBeTruthy()
    expect(letterheadErrors({ ...base, footer: 'x'.repeat(4001) }).footer).toBe('Keep this to 4000 characters.')
  })

  it('accepts PNG and JPEG logos only', () => {
    expect(logoFileError({ type: 'image/png', size: 10 })).toBe('')
    expect(logoFileError({ type: 'image/jpeg', size: 10 })).toBe('')
    expect(logoFileError({ type: 'image/svg+xml', size: 10 })).toBe('Use a PNG or JPEG image.')
  })

  it('removes the logo only after a second confirm click', () => {
    const src = read('app/pages/settings/proposals.vue')
    expect(src).toContain('@click="confirmingRemove = true"')
    expect(src).toContain('Yes, remove logo')
    expect(src.indexOf('@click="removeLogo"')).toBeGreaterThan(src.indexOf('v-else'))
  })
})

describe('settings routes, guards and API calls are preserved', () => {
  it('keeps every settings page admin-only on the staff shell', () => {
    for (const page of ['index', 'access', 'intake', 'proposals', 'prospects', 'screening']) {
      const src = read(`app/pages/settings/${page}.vue`)
      expect(src, page).toContain('layout: \'internal\'')
      expect(src, page).toContain('middleware: [\'auth\', \'admin\']')
    }
  })

  it('keeps the same API endpoints', () => {
    expect(read('app/pages/settings/intake.vue')).toContain('\'/api/settings/intake\'')
    expect(read('app/pages/settings/prospects.vue')).toContain('\'/api/settings/prospects\'')
    const screening = read('app/pages/settings/screening.vue')
    expect(screening).toContain('\'/api/settings/lead-screening\'')
    expect(screening).toContain('\'/api/settings/lead-screening/test-email\'')
    const letterhead = read('app/pages/settings/proposals.vue')
    expect(letterhead).toContain('\'/api/settings/proposals\'')
    expect(letterhead).toContain('\'/api/settings/proposals/logo\'')
  })
})

describe('unsaved-edit guard', () => {
  function mountGuard(answer: boolean) {
    const dirty = { value: false }
    const calls = { leave: [] as Array<() => false | undefined>, mounted: [] as Array<() => void>, unmounted: [] as Array<() => void> }
    const listeners = new Set<(event: { preventDefault: () => void, returnValue: unknown }) => void>()
    const ask = vi.fn(() => answer)
    installUnsavedSettingsGuard(dirty, {
      onLeave: guard => calls.leave.push(guard),
      onMounted: hook => calls.mounted.push(hook),
      onUnmounted: hook => calls.unmounted.push(hook),
      ask,
      target: () => ({
        addEventListener: (_type, listener) => listeners.add(listener),
        removeEventListener: (_type, listener) => listeners.delete(listener),
      }),
    })
    const unload = () => {
      const event = { preventDefault: vi.fn(), returnValue: undefined as unknown }
      listeners.forEach(listener => listener(event))
      return event
    }
    return { dirty, calls, listeners, ask, unload, leave: () => calls.leave[0]!() }
  }

  it('lets in-app navigation through without asking when nothing changed', () => {
    const guard = mountGuard(false)
    expect(guard.leave()).toBeUndefined()
    expect(guard.ask).not.toHaveBeenCalled()
  })

  it('asks before leaving with unsaved edits and stays when the operator cancels', () => {
    const guard = mountGuard(false)
    guard.dirty.value = true
    expect(guard.leave()).toBe(false)
    expect(guard.ask).toHaveBeenCalledWith(UNSAVED_LEAVE_MESSAGE)
  })

  it('leaves with unsaved edits when the operator accepts', () => {
    const guard = mountGuard(true)
    guard.dirty.value = true
    expect(guard.leave()).toBeUndefined()
    expect(guard.ask).toHaveBeenCalledOnce()
  })

  it('blocks closing or reloading the tab only while edits are unsaved, and cleans up on unmount', () => {
    const guard = mountGuard(true)
    expect(guard.listeners.size).toBe(0)
    guard.calls.mounted.forEach(hook => hook())
    expect(guard.listeners.size).toBe(1)

    const clean = guard.unload()
    expect(clean.preventDefault).not.toHaveBeenCalled()
    expect(clean.returnValue).toBeUndefined()

    guard.dirty.value = true
    const blocked = guard.unload()
    expect(blocked.preventDefault).toHaveBeenCalledOnce()
    expect(blocked.returnValue).toBe('')

    guard.calls.unmounted.forEach(hook => hook())
    expect(guard.listeners.size).toBe(0)
  })
})

describe('save and confirm flow', () => {
  const consequences = ['Turns Prospects off.']

  it('sends invalid input back to the fields before any confirm step', () => {
    expect(nextSubmitStep({ errors: { dailyCap: 'Use a number from 1 to 50.' }, consequences, confirming: false })).toBe('fix')
    expect(nextSubmitStep({ errors: { dailyCap: 'x' }, consequences, confirming: true })).toBe('fix')
  })

  it('asks once for a consequential save, then saves on the second click', () => {
    let confirming = false
    const saves: string[] = []
    function clickSave() {
      const step = nextSubmitStep({ errors: {}, consequences, confirming })
      if (step === 'confirm') {
        confirming = true
      } else if (step === 'save') {
        saves.push('saved')
        confirming = false
      }
      return step
    }
    expect(clickSave()).toBe('confirm')
    expect(saves).toEqual([])
    // Keep editing closes the list without saving; the next click asks again.
    confirming = false
    expect(clickSave()).toBe('confirm')
    expect(clickSave()).toBe('save')
    expect(saves).toEqual(['saved'])
    expect(confirming).toBe(false)
  })

  it('saves plain edits straight away', () => {
    expect(nextSubmitStep({ errors: {}, consequences: [], confirming: false })).toBe('save')
  })
})

describe('focus when a confirm step closes', () => {
  const body = { tag: 'body' }

  it('moves focus to the next control when the focused button was removed', () => {
    const next = { focus: vi.fn() }
    expect(focusIfLost(next, { activeElement: body, body })).toBe(true)
    expect(focusIfLost(next, { activeElement: null, body })).toBe(true)
    expect(next.focus).toHaveBeenCalledTimes(2)
  })

  it('never takes focus the operator already moved, such as to an invalid field', () => {
    const next = { focus: vi.fn() }
    expect(focusIfLost(next, { activeElement: { tag: 'input' }, body })).toBe(false)
    expect(next.focus).not.toHaveBeenCalled()
  })

  it('does nothing when there is no control to focus', () => {
    expect(focusIfLost(null, { activeElement: body, body })).toBe(false)
  })

  it('wires the save row and the logo removal to hand focus on', () => {
    const bar = read('app/components/settings/SaveBar.vue')
    expect(bar).toContain('focusIfLost(bar.value?.querySelector')
    const letterhead = read('app/pages/settings/proposals.vue')
    expect(letterhead).toContain('removeQuestion.value?.focus()')
    expect(letterhead).toContain('?? logoInput.value, document)')
  })
})
