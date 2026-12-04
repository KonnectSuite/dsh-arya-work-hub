// The browser half of the FrommConnect hub.
//
// One sidebar entry, one page. The page is a small application of its own: a
// service-call register with time and notes, a quote register drafted from the
// house template, and the setup screen that explains a broken dependency rather
// than failing silently.
//
// Loaded by the Harness web shell through `window.__ModuleLoader__`, so React
// comes from the shell's own copy and there is no build step.
window.__ModuleLoader__.load({
  id: '@aryacode/dsh-arya-work-hub',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const NS = 'frommconnect.panel'

    /* ------------------------------------------------------------ dictionary */

    // One dictionary, so a label is never spelled two ways. `t` falls back to the
    // key itself: a missing entry shows up in the page, which is louder than an
    // empty string and cheap to fix.
    const EN = {
      'meta.title': 'FrommConnect Hub',
      'nav': 'FrommConnect',
      'nav.home': 'Overview',
      'nav.calls': 'Service calls',
      'nav.quotes': 'Quotes',
      'nav.customers': 'Customers',
      'nav.lists': 'Lists',
      'nav.setup': 'Setup',

      'page.subtitle': 'Field service and quoting, one hub',

      'home.title': 'Overview',
      'home.openCalls': 'Open service calls',
      'home.draftQuotes': 'Quotes in draft',
      'home.hours': 'Hours logged (all time)',
      'home.customers': 'Customers',
      'home.recent': 'Recently touched',
      'home.recentEmpty': 'Nothing here yet. Start a service call or a quote.',
      'home.attention': 'Worth a look',
      'home.attentionEmpty': 'Nothing is waiting on you.',
      'home.noNotes': 'has no field notes yet',
      'home.openQuote': 'is still a draft',
      'home.legacy': 'Imported {n} record(s) from the previous version.',
      'home.newCall': 'New service call',
      'home.newQuote': 'New quote',

      'common.search': 'Search',
      'common.save': 'Save',
      'common.saving': 'Saving…',
      'common.saved': 'Saved',
      'common.unsaved': 'Unsaved changes',
      'common.cancel': 'Cancel',
      'common.delete': 'Delete',
      'common.rename': 'Rename',
      'common.close': 'Close',
      'common.open': 'Open',
      'common.add': 'Add',
      'common.remove': 'Remove',
      'common.back': 'All',
      'common.create': 'Create',
      'common.retry': 'Try again',
      'common.none': 'None',
      'common.optional': 'optional',
      'common.loading': 'Loading…',
      'common.error': 'Something went wrong',
      'common.empty': 'Nothing here yet.',
      'common.confirmDelete': 'Delete {id}? You can undo this for a few seconds.',
      'common.undo': 'Undo',
      'common.deleted': '{id} deleted',
      'common.restored': '{id} restored',
      'common.renamed': 'Renamed to {id}',
      'common.reveal': 'Show in folder',
      'common.preview': 'Preview',
      'common.warning': 'Warning',
      'common.never': 'never',
      'common.justNow': 'just now',

      'calls.title': 'Service calls',
      'calls.job': 'Job details',
      'calls.hint': 'Every visit, with the time it took and the notes it produced.',
      'calls.new': 'New service call',
      'calls.newHint': 'A record is created when you press Create, so a mis-click costs no number.',
      'calls.emptyTitle': 'No service calls yet.',
      'calls.emptyBody': 'Press New service call, name the customer and the site, and the call gets its number - the notes, the timer and the report all hang off it.',
      'calls.customer': 'Customer',
      'calls.site': 'Site',
      'calls.contact': 'Contact',
      'calls.serviceType': 'Service type',
      'calls.technician': 'Technician',
      'calls.status': 'Status',
      'calls.priority': 'Priority',
      'calls.opened': 'Opened',
      'calls.due': 'Due',
      'calls.dates': 'Service dates',
      'calls.datesHint': 'e.g. 2026-03-04, 2026-03-05',
      'calls.equipment': 'Equipment / asset',
      'calls.followUp': 'Follow-up',
      'calls.notes': 'Field notes',
      'calls.notesHint': 'Write it as you go. Everything here is what the report is built from.',
      'calls.addNote': 'Add note',
      'calls.notePlaceholder': 'What happened, what you measured, what you changed…',
      'calls.noNotes': 'No notes yet. Type one below and press Add note.',
      'calls.deleteNote': 'Delete note',
      'calls.polish': 'Polish with AI',
      'calls.polishing': 'Polishing…',
      'calls.polished': 'Polished sections',
      'calls.polishedHint': 'Edit anything the model got wrong. The report prints this text, not the raw notes.',
      'calls.repolish': 'Polish again',
      'calls.report': 'Generate service report',
      'calls.reporting': 'Building the PDF…',
      'calls.reportDone': 'Service report written',
      'calls.time': 'Time',
      'calls.timerStart': 'Start timer',
      'calls.timerStop': 'Stop timer',
      'calls.timerRunning': 'Running',
      'calls.category': 'Category',
      'calls.billable': 'Billable',
      'calls.nonBillable': 'Not billable',
      'calls.entries': 'Logged entries',
      'calls.noEntries': 'No time logged yet.',
      'calls.total': 'Total',
      'calls.export': 'Export time to CSV',
      'calls.exported': 'CSV written',
      'calls.intake': 'Intake',
      'calls.intakeHint': 'What the caller said when the job came in, kept separate from the visit notes.',
      'calls.intakeFrom': 'Caller',
      'calls.intakeOn': 'Received',
      'calls.intakeNotes': 'Intake notes',
      'calls.documents': 'Documents',

      'quotes.title': 'Quotes',
      'quotes.hint': 'Internal drafts built from the house template — not sent anywhere.',
      'quotes.new': 'New quote',
      'quotes.emptyTitle': 'No quotes yet.',
      'quotes.emptyBody': 'Press New quote, paste what the customer asked for, and the scope is drafted into the template.',
      'quotes.customer': 'Customer',
      'quotes.summary': 'Project summary',
      'quotes.summaryHint': 'A paragraph is enough: what the machine or line is, what is wrong or wanted, and any constraint you know of.',
      'quotes.draft': 'Draft with AI',
      'quotes.drafting': 'Drafting…',
      'quotes.status': 'Status',
      'quotes.value': 'Value',
      'quotes.project': 'Project',
      'quotes.intake': 'Intake',
      'quotes.intakeHint': 'Who asked, when, and what they said before this became a project — the raw request, kept apart from the polished scope.',
      'quotes.intakeFrom': 'Asked by',
      'quotes.intakeOn': 'Received',
      'quotes.intakeNotes': 'Request notes',
      'quotes.scope': 'Scope',
      'quotes.scopeShort': 'Scope (short)',
      'quotes.scopeProse': 'Solution paragraph',
      'quotes.summaryField': 'Summary',
      'quotes.title2': 'Quote title',
      'quotes.projectName': 'Project name',
      'quotes.technology': 'Technology',
      'quotes.licensing': 'Licensing',
      'quotes.activities': 'Activities',
      'quotes.activitiesHint': 'One per line; each becomes a bullet on the quote.',
      'quotes.provider': 'Our responsibilities',
      'quotes.customerResp': 'Customer responsibilities',
      'quotes.assumptions': 'Assumptions',
      'quotes.delivery': 'Delivery',
      'quotes.deliveryRemote': 'Remote days',
      'quotes.deliveryOnSite': 'On-site days',
      'quotes.commercial': 'Commercial',
      'quotes.paymentSchedule': 'Payment schedule',
      'quotes.terms': 'Terms',
      'quotes.billingEntity': 'Billing entity',
      'quotes.notes': 'Internal notes',
      'quotes.pricing': 'Internal pricing',
      'quotes.pricingHint': 'For your own comparison only. Nothing here is printed on the quote.',
      'quotes.item': 'Item',
      'quotes.qty': 'Qty',
      'quotes.unit': 'Unit',
      'quotes.unitPrice': 'Unit price',
      'quotes.lineTotal': 'Total',
      'quotes.render': 'Generate quote draft',
      'quotes.rendering': 'Filling the template…',
      'quotes.rendered': 'Quote draft written',
      'quotes.documents': 'Documents',

      'customers.title': 'Customers',
      'customers.hint': 'The name typed on a record links here automatically.',
      'customers.name': 'Customer',
      'customers.shortName': 'Short name',
      'customers.csdNumber': 'CSD number',
      'customers.paymentTerms': 'Payment terms',
      'customers.address': 'Address',
      'customers.addressLine1': 'Address line 1',
      'customers.addressLine2': 'Address line 2',
      'customers.city': 'City',
      'customers.state': 'State',
      'customers.zip': 'ZIP',
      'customers.country': 'Country',
      'customers.addressHint': 'One line, built from the parts above; this is what records and documents show.',
      'customers.notes': 'Notes',
      'customers.contacts': 'Contacts',
      'customers.contactName': 'Name',
      'customers.contactRole': 'Role',
      'customers.contactEmail': 'Email',
      'customers.contactPhone': 'Phone',
      'customers.new': 'New customer',
      'customers.addContact': 'Add contact',
      'customers.calls': 'Calls',
      'customers.quotes': 'Quotes',
      'customers.empty': 'No customers yet. One is created the first time you type a name on a record.',
      'customers.select': 'Pick a customer on the left.',
      'customers.noContacts': 'No contacts on this customer yet. Add the person who books the work below: type a name, then press Add contact.',
      'customers.delete': 'Delete customer',
      'customers.deleteTitle': 'Delete {name}?',
      'customers.deleteBody': 'The customer is removed here and on every workstation. This cannot be undone from the hub.',
    'customers.deleteOneContact': 'Its one contact goes with it.',
    'customers.deleteContacts': 'Its {count} contacts go with it.',
      'customers.deleteInUse': 'Still named on {records}. A record that still names this customer keeps it here — clear those records first.',
      'customers.contactDeleteTitle': 'Delete {name}?',
      'customers.contactDeleteBody': 'The contact is removed from this customer, here and on every workstation.',
      'customers.contactDeleteBlocked': 'A call or a quote still names this contact.',

      'lists.title': 'Lists',
      'lists.hint': 'These are the choices the forms offer. Renaming one updates every record that used it.',
      'lists.serviceType': 'Service types',
      'lists.quoteType': 'Quote types',
      'lists.timeCategory': 'Time categories',
      'lists.add': 'Add a value',
      'lists.inUse': 'used by {n} record(s)',
      'lists.billable': 'Billable',
      'lists.unused': 'not used',
      'lists.seeded': 'Defaults are seeded once; delete what you never use.',

      'setup.title': 'Setup',
      'setup.hint': 'What this plugin needs, and where it stands right now.',
      'setup.dependencies': 'Dependencies',
      'setup.depsSummary': '{ok} of {total} ready',
      'setup.settings': 'Settings',
      'setup.folders': 'Folders',
      'setup.templates': 'Templates',
      'setup.diagnostics': 'Check again',
      'setup.checking': 'Checking…',
      'setup.install': 'Install',
    'setup.installClient': 'Install psql',
      'setup.upgrade': 'Upgrade',
      'setup.redetect': 'Re-detect',
      'setup.restore': 'Restore',
      'setup.saved': 'Settings saved',
      'setup.paths': 'Data lives in',
      'setup.version': 'Version',
      'setup.openFolder': 'Open folder',
      'setup.legacy': 'Previous version records',
      'setup.browse': 'Browse…',
      'setup.noPicker': 'No folder chooser',
      'setup.testModel': 'Test model',
      'setup.noModel': 'No model',
      'setup.noModelBody': 'Polishing notes and drafting quotes need a chat model. Pick a provider and a model below, or leave both blank to follow the chat.',
      'setup.testDb': 'Test connection',
      'setup.listDb': 'List databases',
      'setup.listDbEmpty': 'The server answered with no databases.',
      'setup.dbOk': 'Connected.',
      'setup.dbFail': 'Not connected.',
      'setup.password': 'Password',
      'setup.passwordHint': 'Stored in this computer\'s credential store, never in settings.json.',
      'setup.passwordSet': 'A password is stored on this computer. Type a new one to replace it.',
      'setup.passwordUnsupported': 'This build has no credential store, so the password is asked for when it is used.',
      'setup.savePassword': 'Remember password',
      'setup.forgetPassword': 'Forget password',
      'setup.passwordSaved': 'Password saved',
      'setup.passwordCleared': 'Password forgotten',
      'setup.syncNow': 'Sync now',
  'setup.syncDone': 'In step with the server',
  'setup.syncFail': 'Not in step',
  'setup.syncCount': '{out} went out · {in} came in',
  'setup.syncServer': 'On the server: {list}',
  'setup.syncSkipped': '{n} record(s) could not be applied: this computer already holds a record with the same name. Rename or delete that one, then sync again.',
  'setup.syncReset': 'Re-send everything',
  'setup.syncResetHint': 'If the server is missing records this computer has, re-send them all. A row that already landed is simply overwritten by itself.',
  'setup.syncShort': 'The server holds {list}. Press Re-send everything to put them back.',
  'setup.syncNever': 'No exchange yet on this computer.',
  'setup.syncPending': 'Records are saved here first and travel to the server when it answers.',
      'setup.dbListHint': 'Test the connection and the server\'s databases, schemas and installed instances become suggestions in the fields above. They stay typeable: a database you have not created yet still has to be nameable.',
      'setup.dbLoaded': '{dbs} database(s) and {schemas} schema(s) loaded into the fields above.',

      'common.addNew': 'Add new…',
      'common.addNewHint': 'Type the name. It is added to the list and selected, and everything else you have typed stays where it is.',
      'common.added': '{name} added',

      'calls.timeManual': 'Add time by hand',
      'calls.timeManualHint': 'Forgot to start the timer? Enter the date and the times you were there; it lands in the same total as a timed visit.',
      'calls.timeDate': 'Date',
      'calls.timeStart': 'Start',
      'calls.timeEnd': 'End',
      'calls.timeAdd': 'Add time',
      'calls.timeUpdate': 'Save time',
      'calls.timeAdded': 'Time added',
      'calls.timeUpdated': 'Time updated',
      'calls.timeDeleted': 'Time entry removed',
      'calls.entryEdit': 'Edit this entry',
      'calls.entryDelete': 'Delete this entry',
      'calls.entryDuration': 'Duration',
      'calls.entryWhen': 'When',
      'calls.entriesEmptyTitle': 'No time on this call yet',
      'calls.entriesEmptyBody': 'Start the timer when you arrive, or add the visit by hand if you forgot.',

      'customers.firstName': 'First name',
      'customers.lastName': 'Last name',
      'customers.contactEdit': 'Edit contact',
      'customers.contactSaved': 'Contact saved',
      'customers.contactCancel': 'Cancel edit',
      'customers.noContactsTitle': 'No contacts yet',
      'customers.addressDetails': 'Address details',

      'lists.contactRole': 'Contact roles',

      'state.ok': 'ready',
      'state.missing': 'missing',
      'state.broken': 'broken',
      'state.outdated': 'outdated',
      'state.unknown': 'unknown',

      'error.title': 'The hub could not start',
      'error.hint': 'The page is loaded but the Host did not answer. Open Setup once the Host is back.',

      'toast.aiFailed': 'The model did not answer',
      'toast.noModel': 'No model is selected. Pick one in Setup.',
      'toast.noPython': 'No working Python interpreter. Open Setup for what was tried.',
      'toast.noTemplate': 'The template is missing. Restore it from Setup.',
      'toast.reportFailed': 'The report was not written',
      'toast.conflict': 'This record changed in another tab; it was reloaded.',
      'toast.saved': 'Saved',

      'common.open': 'Open list',
      'common.noMatches': 'Nothing matches that',
      'common.show': 'Show',
      'common.hide': 'Hide',

      'calls.pickCustomer': 'Search the customer register',
      'calls.newCustomer': 'Add this customer',
      'calls.pickContact': 'Search this customer\'s people',
      'calls.pickCustomerFirst': 'Pick a customer first',
      'calls.newContact': 'Add this contact',
      'calls.noContactsYet': 'No contacts on this customer yet — add the person who called',
      'calls.pickAsset': 'Search this customer\'s machines',
      'calls.newAsset': 'Add this machine',
      'calls.noAssetsYet': 'No machines on this customer yet — add the one they called about',
      'calls.assetNew': 'new',
      'calls.assetCall': 'call',
      'calls.assetLast': 'last {date}',
      'calls.assetNoHistory': 'No calls on this machine yet. This one will be the first.',
      'calls.serviceStart': 'Service start',
      'calls.serviceEnd': 'Service end',

      'customers.assets': 'Equipment / assets',
      'customers.assetsHint': 'The machines this customer keeps calling about. A call that names one adds to its history.',
      'customers.assetName': 'Machine',
      'customers.assetSpec': 'Make · model · serial',
      'customers.assetMake': 'Make',
      'customers.assetModel': 'Model',
      'customers.assetSerial': 'Serial',
      'customers.assetCalls': 'History',
      'customers.noAssetsTitle': 'No machines yet',
      'customers.noAssets': 'Add the equipment they call about, and each visit will stack up against it.',
      'customers.addAsset': 'Add machine',
      'customers.assetSaved': 'Machine saved',
      'customers.assetDeleteTitle': 'Delete {name}?',
      'customers.assetDeleteBody': 'The machine leaves the list. Its calls keep the name they were written with.',
      'customers.assetDeleteBlocked': 'That machine is still on a call',

      'lists.assets': 'Equipment / assets',
      'lists.assetsHint': 'Every machine on the register, by customer. Renaming one updates the calls that name it.',
      'lists.assetsEmpty': 'No machines on the register yet. They appear as calls name them.'
    }

    const t = key => (EN[key] !== undefined ? EN[key] : key)
    const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (all, key) => (values[key] !== undefined ? String(values[key]) : all))

// @mirror picklists:begin — the browser half cannot import from lib/, so these
// three rules are stated here as well. test/picklists.test.mjs evaluates this
// block and compares it with lib/picklists.js, so the two cannot drift apart.
    const ADD_NEW = '__add_new__'
    const cleanPick = (value, max = 140) => String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .trim()
    const pickFold = value => cleanPick(value).toLowerCase()
    function resolvePick(options = [], typed) {
      const value = cleanPick(typed)
      if (!value) return { ok: false, error: 'Type a name first.' }
      const wanted = pickFold(value)
      const hit = (Array.isArray(options) ? options : []).find(option => {
        const candidate = typeof option === 'string' ? option : option?.value
        const label = typeof option === 'string' ? option : option?.label
        return pickFold(candidate) === wanted || (label !== undefined && pickFold(label) === wanted)
      })
      if (hit) {
        const existing = typeof hit === 'string' ? hit : hit.value ?? hit.label
        return { ok: true, value: String(existing), created: false }
      }
      return { ok: true, value, created: true }
    }
    // The rows a picker shows for what has been typed so far. Matching runs
    // on any part of a label, so "gro" finds GROSFILLEX and "pack" finds
    // PACKAGING; the add-new row is not one of these, which is what keeps it
    // outside the scrolling area.
    function filterPicks(options = [], query = '') {
      // A row keeps its `id` (how a chosen record stays linked) and its
      // `meta` (the note on the right). Rebuilding it as {value,label} dropped
      // both, so picking an existing row saved a name with no link behind it.
      const list = (Array.isArray(options) ? options : []).map(option =>
        (typeof option === 'string'
          ? { value: option, label: option }
          : { ...option, value: String(option?.value ?? ''), label: option?.label ?? String(option?.value ?? '') }))
      const needle = pickFold(query)
      if (!needle) return list
      return list.filter(option => option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle))
    }
    // @mirror picklists:end

    // @mirror disclosure:begin — sections start closed; opening is opt-in.
    function initialDisclosure(ids = []) {
      const state = {}
      for (const id of Array.isArray(ids) ? ids : []) state[String(id)] = false
      return state
    }
    function toggleDisclosure(state, id) {
      const key = String(id)
      return { ...(state ?? {}), [key]: !(state ?? {})[key] }
    }
    function isOpen(state, id) {
      return (state ?? {})[String(id)] === true
    }
    // @mirror disclosure:end

    // @mirror dates:begin — a visit can span two days, so the screen shows a
    // start and an end while the record keeps its list. lib/dates.js is the
    // same code, and a test compares the two so they cannot drift apart.
    const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/
    const isIsoDate = value => DAY_ONLY.test(String(value ?? '').trim())
    const dayOf = value => {
      const match = String(value ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})/)
      return match ? match[1] : ''
    }
    function normaliseDates(list) {
      const out = []
      for (const item of Array.isArray(list) ? list : []) {
        const day = dayOf(item)
        if (day && !out.includes(day)) out.push(day)
      }
      return out
    }
    function dateRange(list) {
      const days = normaliseDates(list)
      if (!days.length) return { start: '', end: '', middle: [] }
      if (days.length === 1) return { start: days[0], end: '', middle: [] }
      return { start: days[0], end: days[days.length - 1], middle: days.slice(1, -1) }
    }
    function applyDateRange(list, which, value) {
      const { start, end, middle } = dateRange(list)
      const day = isIsoDate(value) ? String(value).trim() : ''
      const next = which === 'start' ? { start: day, end, middle } : { start, end: day, middle }
      return normaliseDates([next.start, ...next.middle, next.end])
    }
    // @mirror dates:end

    /** Local "YYYY-MM-DD" for a date input, without a UTC shift. */
    function todayValue(ms = Date.now()) {
      const date = new Date(ms)
      const pad = value => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    }

    /** A millisecond stamp as the two strings the manual form edits. */
    function stampFields(ms) {
      const date = new Date(Number(ms))
      if (Number.isNaN(date.getTime())) return { date: '', time: '' }
      const pad = value => String(value).padStart(2, '0')
      return {
        date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
        time: `${pad(date.getHours())}:${pad(date.getMinutes())}`
      }
    }

    /** A call's total, summed as milliseconds and rounded once. */
    function sumMinutes(entries) {
      if (!Array.isArray(entries)) return 0
      const ms = entries.reduce((sum, entry) => {
        const start = Number(entry?.startedAtMs ?? 0)
        const end = Number(entry?.endedAtMs ?? 0)
        return sum + Math.max(0, end - start)
      }, 0)
      return Math.round(ms / 60_000)
    }

    /* ------------------------------------------------------------------- css */

    // Shell tokens only: the plugin must follow the theme it is dropped into,
    // light or dark, without a second stylesheet per mode.
// One design language, expressed once.
    //
    // The rules this file follows, so a new screen cannot invent its own:
    //   * spacing on a 4 px rhythm (4/8/12/16/24/32); nothing in between;
    //   * one control height (32 px) for every input, select and button, so a
    //     row of them lines up without per-screen nudging;
    //   * one type scale: 11 meta, 12 label, 13 body, 15 row title, 19 page
    //     title, 23 number. No uppercase micro-labels anywhere;
    //   * colour comes from the host's own palette - the plugin has no theme of
    //     its own. The few values the host has no alias for (the olive accent,
    //     the four status tints, the shadows) are declared once below and again
    //     under the host's dark selector, so flipping AryaCode's appearance
    //     flips the hub with no control of its own and no reload.
    //   * depth is a hairline plus a light shadow, never a boxed grid; rows are
    //     separated by a divider that only shows on hover;
    //   * every number column is tabular, so digits line up down the page.
    const CSS = [
      '.fc-page{width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);font-size:13px;line-height:1.5;-webkit-font-smoothing:antialiased}',
      '.fc-page{--fc-accent:#a1945d;--fc-accent-ink:#6b6236;--fc-accent-soft:color-mix(in srgb,#a1945d 14%,transparent);--fc-accent-edge:color-mix(in srgb,#a1945d 30%,transparent);--fc-ok-ink:#1c7a46;--fc-ok-soft:color-mix(in srgb,#1f8b4c 10%,transparent);--fc-ok-edge:color-mix(in srgb,#1f8b4c 30%,transparent);--fc-warn-ink:#8a5c00;--fc-warn-soft:color-mix(in srgb,#b57d10 12%,transparent);--fc-warn-edge:color-mix(in srgb,#b57d10 34%,transparent);--fc-error-ink:#a8342a;--fc-error-soft:color-mix(in srgb,#c0392b 10%,transparent);--fc-error-edge:color-mix(in srgb,#c0392b 30%,transparent);--fc-busy-ink:#1f4fa8;--fc-busy-soft:color-mix(in srgb,#2f6feb 10%,transparent);--fc-busy-edge:color-mix(in srgb,#2f6feb 30%,transparent);--fc-shadow-1:0 1px 2px rgba(15,18,22,.04);--fc-shadow-2:0 2px 6px rgba(15,18,22,.07);--fc-shadow-bar:0 4px 16px rgba(15,18,22,.10);--fc-shadow-pop:0 8px 24px rgba(15,18,22,.14);--fc-shadow-dialog:0 16px 48px rgba(15,18,22,.24);--fc-ctl-h:32px;--fc-r-ctl:8px;--fc-r-card:10px;--fc-row-hover:color-mix(in srgb,var(--dsw-alias-label-primary,#1a1a1a) 4%,transparent)}',
      'body[data-ds-dark-theme] .fc-page{--fc-accent-ink:#e6dcb4;--fc-accent-soft:color-mix(in srgb,#a1945d 22%,transparent);--fc-accent-edge:color-mix(in srgb,#a1945d 44%,transparent);--fc-ok-ink:#7ddcA4;--fc-ok-soft:color-mix(in srgb,#2ea86a 22%,transparent);--fc-ok-edge:color-mix(in srgb,#2ea86a 44%,transparent);--fc-warn-ink:#f0c063;--fc-warn-soft:color-mix(in srgb,#c8901c 22%,transparent);--fc-warn-edge:color-mix(in srgb,#c8901c 44%,transparent);--fc-error-ink:#f08d81;--fc-error-soft:color-mix(in srgb,#d9544a 22%,transparent);--fc-error-edge:color-mix(in srgb,#d9544a 44%,transparent);--fc-busy-ink:#9ec3ff;--fc-busy-soft:color-mix(in srgb,#4b86f0 22%,transparent);--fc-busy-edge:color-mix(in srgb,#4b86f0 44%,transparent);--fc-shadow-1:0 1px 2px rgba(0,0,0,.30);--fc-shadow-2:0 2px 8px rgba(0,0,0,.38);--fc-shadow-bar:0 4px 16px rgba(0,0,0,.45);--fc-shadow-pop:0 8px 24px rgba(0,0,0,.55);--fc-shadow-dialog:0 16px 48px rgba(0,0,0,.65);--fc-row-hover:color-mix(in srgb,#fff 6%,transparent)}',
      '.fc-page,.fc-page *{box-sizing:border-box}',
      '@media (prefers-reduced-motion:reduce){.fc-btn,.fc-row,.fc-nav button,.fc-icon,.fc-acc-head{transition:none}}',

      // ---- frame
      '.fc-top{display:flex;align-items:center;gap:12px;padding:12px clamp(16px,2.4vw,28px);border-bottom:1px solid var(--dsw-alias-border-l1,#ececec);background:var(--dsw-alias-bg-base,#fff)}',
      '[data-platform="win32"] .fc-top{padding-top:calc(12px + var(--dsh-frame-top-clearance,0px))}',
      '.fc-top h1{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em;line-height:1.2}',
      '.fc-top p{margin:2px 0 0;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-top .fc-actions{margin:0}',
      '.fc-shell{flex:1;display:grid;grid-template-columns:208px minmax(0,1fr);min-height:0}',
      '@media (max-width:820px){.fc-shell{grid-template-columns:1fr}.fc-nav{display:none}}',
      '.fc-nav{border-right:1px solid var(--dsw-alias-border-l1,#ececec);padding:12px 10px;display:flex;flex-direction:column;gap:2px;overflow:auto;background:var(--dsw-alias-bg-base,#fff)}',
      '.fc-nav button{position:relative;display:flex;align-items:center;gap:9px;width:100%;text-align:left;padding:7px 9px;border:0;border-radius:8px;background:none;color:var(--dsw-alias-label-secondary,#5f5f5f);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;transition:background .12s ease,color .12s ease}',
      '.fc-nav button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045));color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-nav button[aria-current="page"]{background:var(--dsw-alias-interactive-bg-active,rgba(0,0,0,.055));color:var(--dsw-alias-label-primary,#1a1a1a);font-weight:600;box-shadow:inset 2px 0 0 var(--fc-accent)}',
      '.fc-nav .fc-count{margin-left:auto;min-width:20px;text-align:center;font-size:11px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#5f5f5f);background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.05));border-radius:999px;padding:1px 6px}',
      '.fc-main{min-width:0;overflow:auto;padding:24px clamp(16px,2.6vw,32px) 64px;scroll-behavior:smooth}',
      '.fc-main>div{width:100%;max-width:1180px;margin:0 auto}',

      // ---- type scale
      '.fc-main h2{margin:0;font-size:19px;font-weight:600;letter-spacing:-.015em;line-height:1.25}',
      '.fc-main h3{margin:0;font-size:13px;font-weight:600;letter-spacing:-.005em;line-height:1.35}',
      '.fc-lede{margin:4px 0 20px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-secondary,#5f5f5f);max-width:74ch}',
      '.fc-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px}',
      '.fc-title h2{margin:0}',
      '.fc-crumbs{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f);margin:0 0 10px}',
      '.fc-crumbs button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-decoration:underline;text-underline-offset:2px}',
      '.fc-crumbs button:hover{color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-hint{margin:2px 0 12px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-status{font-size:12px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-mono{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:11.5px;letter-spacing:-.01em}',
      '.fc-num{font-variant-numeric:tabular-nums}',
      '.fc-nowrap{white-space:nowrap}',
      '.fc-spacer{flex:1}',

      // ---- surfaces: hairline + light shadow, never a boxed grid
      '.fc-card{border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:var(--fc-r-card);background:var(--dsw-alias-bg-base,#fff);padding:2px;margin:0 0 16px;box-shadow:var(--fc-shadow-1)}',
      '.fc-section{border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:var(--fc-r-card);padding:16px;margin:0 0 16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--fc-shadow-1)}',
      '.fc-section>header{display:flex;align-items:center;gap:10px;margin:0 0 12px;min-height:24px}',
      '.fc-section>header h3{margin:0}',
      '.fc-card-head{display:flex;align-items:center;gap:10px;margin:0 0 10px}',
      '.fc-card-head h3{margin:0}',

      // ---- controls: one component, whichever wrapper it sits in
      '.fc-input{font:inherit;font-size:13px;line-height:1.45;height:var(--fc-ctl-h);min-height:var(--fc-ctl-h);padding:0 10px;border-radius:var(--fc-r-ctl);border:1px solid var(--dsw-alias-border-l2,#dcdcdc);background:var(--dsw-alias-bg-base,#fff);color:inherit;min-width:0;width:100%;transition:border-color .12s ease,box-shadow .12s ease,background .12s ease}',
      '.fc-input:hover{border-color:var(--dsw-alias-border-l3,#c9c9c9)}',
      '.fc-input:focus,.fc-input:focus-visible{outline:0;border-color:var(--dsw-alias-state-business-primary,#2f6feb);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6feb) 18%,transparent)}',
      '.fc-input:disabled,.fc-input[readonly]{background:var(--dsw-alias-bg-layer-1,#f7f7f8);color:var(--dsw-alias-label-secondary,#5f5f5f);cursor:default}',
      'textarea.fc-input{height:auto;min-height:96px;padding:9px 10px;line-height:1.6;resize:vertical}',
      'select.fc-input{appearance:none;padding-right:28px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 15px) calc(50% + 1px),calc(100% - 10px) calc(50% + 1px);background-size:5px 5px,5px 5px;background-repeat:no-repeat}',
      '.fc-field{display:flex;flex-direction:column;gap:6px;min-width:0}',
      '.fc-field>span{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-field>.fc-status{font-weight:400;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-field.wide{grid-column:1/-1}',
      '.fc-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(196px,1fr));gap:16px 14px}',
      '.fc-fields.cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}',
      '.fc-fields.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}',
      '@media (max-width:820px){.fc-fields.cols-3,.fc-fields.cols-4{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media (max-width:560px){.fc-fields.cols-3,.fc-fields.cols-4{grid-template-columns:1fr}}',
      '.fc-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}',
      '.fc-actions.tight{margin-top:0}',
      '.fc-inline{display:flex;gap:8px;align-items:center;min-width:0}',
      '.fc-inline input{flex:1;min-width:0}',
      '.fc-combo{display:flex;flex:1 1 auto;min-width:0}',
      '.fc-combo>input{width:100%}',

      // ---- buttons
      '.fc-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:var(--fc-ctl-h);border:1px solid var(--dsw-alias-border-l2,#dcdcdc);background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;font-size:12.5px;font-weight:500;padding:0 12px;border-radius:var(--fc-r-ctl);cursor:pointer;white-space:nowrap;transition:background .12s ease,border-color .12s ease,filter .12s ease}',
      '.fc-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));border-color:var(--dsw-alias-border-l3,#cfcfcf)}',
      '.fc-btn.primary{background:var(--dsw-alias-state-business-primary,#2f6feb);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff);box-shadow:var(--fc-shadow-1)}',
      '.fc-btn.primary:hover{filter:brightness(1.07)}',
      '.fc-btn.ghost{border-color:transparent;background:none;box-shadow:none;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-btn.ghost:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-btn.danger{color:var(--dsw-alias-state-error-primary,#c0392b)}',
      '.fc-btn:disabled{opacity:.45;cursor:not-allowed;filter:none}',
      '.fc-btn:focus-visible,.fc-icon:focus-visible,.fc-nav button:focus-visible,.fc-acc-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2f6feb);outline-offset:2px}',
      '.fc-icon{display:inline-flex;width:28px;height:28px;align-items:center;justify-content:center;border:0;border-radius:7px;background:none;color:var(--dsw-alias-label-secondary,#5f5f5f);cursor:pointer;padding:0;transition:background .12s ease,color .12s ease}',
      '.fc-icon:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#1a1a1a)}',

      // ---- pills
      '.fc-chip{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:500;line-height:1.7;padding:1px 9px;border-radius:999px;border:1px solid transparent;white-space:nowrap}',
      '.fc-chip.fc-ok{color:var(--fc-ok-ink);background:var(--fc-ok-soft);border-color:var(--fc-ok-edge)}',
      '.fc-chip.fc-warn{color:var(--fc-warn-ink);background:var(--fc-warn-soft);border-color:var(--fc-warn-edge)}',
      '.fc-chip.fc-error{color:var(--fc-error-ink);background:var(--fc-error-soft);border-color:var(--fc-error-edge)}',
      '.fc-chip.fc-busy{color:var(--fc-busy-ink);background:var(--fc-busy-soft);border-color:var(--fc-busy-edge)}',
      '.fc-chip.fc-idle{color:var(--dsw-alias-label-secondary,#5f5f5f);background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.045));border-color:var(--dsw-alias-border-l2,#e0e0e0)}',
      '.fc-chipstatic{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,#dedede);background:var(--dsw-alias-bg-base,#fff)}',
      '.fc-chipstatic button{border:0;background:none;color:var(--dsw-alias-label-secondary,#5f5f5f);cursor:pointer;padding:0;display:inline-flex;border-radius:4px}',
      '.fc-chipstatic button:hover{color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-chiprow{display:flex;flex-wrap:wrap;gap:8px}',
      '.fc-ok{color:var(--fc-ok-ink)}',
      '.fc-warn{color:var(--fc-warn-ink)}',
      '.fc-error{color:var(--fc-error-ink)}',
      '.fc-idle{color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-busy{color:var(--fc-busy-ink)}',

      // ---- tables: hairline dividers, sticky head, hover
      '.fc-table{width:100%;border-collapse:collapse;font-size:12.5px}',
      '.fc-table thead th{position:sticky;top:0;z-index:2;text-align:left;font-weight:500;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f);padding:8px;border-bottom:1px solid var(--dsw-alias-border-l2,#e6e6e6);background:var(--dsw-alias-bg-base,#fff);white-space:nowrap}',
      '.fc-table td{padding:9px 8px;border-bottom:1px solid var(--dsw-alias-border-l3,#f0f0f0);vertical-align:middle}',
      '.fc-table tbody tr{transition:background .1s ease}',
      '.fc-table tbody tr:hover td{background:var(--fc-row-hover)}',
      '.fc-table tr:last-child td{border-bottom:0}',
      '.fc-table td.fc-num,.fc-table .fc-money{font-variant-numeric:tabular-nums;text-align:right}',

      // ---- registers
      '.fc-rows{display:flex;flex-direction:column}',
      '.fc-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;min-height:52px;padding:8px 12px;border:0;border-radius:8px;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:background .1s ease}',
      '.fc-row+.fc-row{border-top:1px solid var(--dsw-alias-border-l3,#f0f0f0)}',
      '.fc-row:hover{background:var(--fc-row-hover)}',
      '.fc-row:hover+.fc-row,.fc-row:hover{border-top-color:transparent}',
      '.fc-row:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#2f6feb);outline-offset:-2px}',
      '.fc-row[aria-selected="true"]{background:var(--fc-accent-soft);box-shadow:inset 2px 0 0 var(--fc-accent)}',
      '.fc-row.with-id{grid-template-columns:96px minmax(0,1fr) auto auto}',
      '@media (max-width:760px){.fc-row.with-id{grid-template-columns:minmax(0,1fr) auto}.fc-row.with-id .fc-row-id{display:none}}',
      '.fc-row .fc-row-main{min-width:0;display:block}',
      '.fc-row b{display:block;font-size:13px;font-weight:600;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fc-row .fc-row-main>span{display:block;margin-top:1px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fc-row .fc-actions{display:flex;align-items:center;gap:6px;margin:0;flex-wrap:nowrap}',
      '.fc-row-id{font-family:var(--dsh-font-mono,ui-monospace,SFMono-Regular,monospace);font-size:11px;letter-spacing:-.02em;color:var(--dsw-alias-label-secondary,#5f5f5f);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fc-row-actions{display:flex;gap:2px;align-items:center;opacity:.55;transition:opacity .12s ease}',
      '.fc-row:hover .fc-row-actions,.fc-row:focus-within .fc-row-actions{opacity:1}',
      '.fc-reg-row{grid-template-columns:28px minmax(0,1fr)}',
      '.fc-avatar{width:28px;height:28px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;background:var(--fc-accent-soft);color:var(--fc-accent-ink);border:1px solid var(--fc-accent-edge)}',
      '.fc-reg-meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;white-space:normal;overflow:visible}',
      '.fc-tag{font-size:11px;padding:1px 7px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.05));color:var(--dsw-alias-label-secondary,#5f5f5f);white-space:nowrap;font-variant-numeric:tabular-nums}',

      // ---- empty states and loading
      '.fc-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:40px 16px;text-align:center;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-empty .fc-empty-icon{display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.04));color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-empty b{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary,#1a1a1a)}',
      '.fc-empty p{margin:0;font-size:12.5px;line-height:1.55;max-width:46ch}',
      '.fc-skeleton{display:flex;flex-direction:column;gap:8px;padding:8px 0}',
      '.fc-skeleton span{display:block;height:12px;border-radius:6px;background:linear-gradient(90deg,var(--dsw-alias-bg-layer-2,rgba(0,0,0,.05)) 25%,var(--dsw-alias-bg-layer-1,#f4f4f5) 37%,var(--dsw-alias-bg-layer-2,rgba(0,0,0,.05)) 63%);background-size:400% 100%;animation:fc-shimmer 1.4s ease-in-out infinite}',
      '@keyframes fc-shimmer{0%{background-position:100% 50%}100%{background-position:0 50%}}',
      '@media (prefers-reduced-motion:reduce){.fc-skeleton span{animation:none}}',

      // ---- accordions: detail that starts closed
      '.fc-acc{border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:var(--fc-r-card);margin:0 0 16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--fc-shadow-1);overflow:hidden}',
      '.fc-acc-head{display:flex;align-items:center;gap:10px;width:100%;padding:12px 16px;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:background .12s ease}',
      '.fc-acc-head:hover{background:var(--fc-row-hover)}',
      '.fc-acc-head h3{margin:0;font-size:13px;font-weight:600}',
      '.fc-acc-head .fc-status{font-size:12px}',
      '.fc-acc-chevron{display:inline-flex;transition:transform .15s ease;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-acc.is-open .fc-acc-chevron{transform:rotate(90deg)}',
      '.fc-acc-body{padding:0 16px 16px}',

      // ---- search
      '.fc-search{display:flex;align-items:center;gap:6px;height:var(--fc-ctl-h);border:1px solid var(--dsw-alias-border-l2,#dcdcdc);border-radius:var(--fc-r-ctl);padding:0 10px;background:var(--dsw-alias-bg-base,#fff);min-width:220px;transition:border-color .12s ease,box-shadow .12s ease}',
      '.fc-search:hover{border-color:var(--dsw-alias-border-l3,#c9c9c9)}',
      '.fc-search:focus-within{border-color:var(--dsw-alias-state-business-primary,#2f6feb);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6feb) 18%,transparent)}',
      '.fc-search input{border:0;background:none;font:inherit;font-size:12.5px;padding:0;width:100%;color:inherit;outline:0}',

      // ---- notes and time
      '.fc-note{border-left:2px solid var(--dsw-alias-border-l2,#e5e5e5);padding:2px 0 2px 12px;margin:0 0 12px}',
      '.fc-note header{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-note p{margin:4px 0 0;font-size:13px;white-space:pre-wrap;line-height:1.6}',
      '.fc-note .fc-icon{width:22px;height:22px}',
      '.fc-timer{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.fc-clock{font-family:var(--dsh-font-mono,ui-monospace,monospace);font-size:22px;font-variant-numeric:tabular-nums;letter-spacing:-.02em}',
      '.fc-manual{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;align-items:end;padding:12px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,#f7f7f8);margin-top:12px}',
      '.fc-manual .fc-field>span{font-size:11.5px}',
      '.fc-list{display:flex;flex-direction:column;gap:4px}',

      // ---- documents, banners, dialogs
      '.fc-doc{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l3,#f0f0f0);font-size:12.5px}',
      '.fc-doc:last-child{border-bottom:0}',
      '.fc-doc b{font-weight:500;font-size:12.5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.fc-banner{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:10px;border:1px solid var(--fc-warn-edge);background:var(--fc-warn-soft);margin:0 0 16px}',
      '.fc-banner p{margin:2px 0 0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-banner b{font-size:12.5px}',
      '.fc-warnings{margin:8px 0 16px;padding:10px 12px;border-radius:10px;background:var(--fc-warn-soft);border:1px solid var(--fc-warn-edge);font-size:12px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-warnings li{margin:2px 0}',
      '.fc-toasts{position:fixed;right:16px;bottom:16px;display:flex;flex-direction:column;gap:8px;z-index:60;max-width:360px}',
      '.fc-toast{border:1px solid var(--dsw-alias-border-l2,#e2e2e2);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--fc-shadow-pop);padding:10px 12px;font-size:12.5px;display:flex;gap:8px;align-items:flex-start}',
      '.fc-toast b{display:block;font-weight:600}',
      '.fc-toast p{margin:2px 0 0;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#5f5f5f);white-space:pre-wrap}',
      '.fc-dialog{position:fixed;inset:0;background:rgba(15,18,22,.45);display:flex;align-items:center;justify-content:center;z-index:70;padding:24px}',
      '.fc-dialog-box{background:var(--dsw-alias-bg-base,#fff);border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:14px;width:min(560px,100%);padding:20px;box-shadow:var(--fc-shadow-dialog)}',
      '.fc-dialog-box h3{margin:0 0 8px;font-size:15px}',
      '.fc-viewer{position:fixed;inset:0;background:rgba(15,18,22,.6);z-index:80;display:flex;flex-direction:column;padding:18px}',
      '.fc-viewer-bar{display:flex;align-items:center;gap:8px;color:#fff;font-size:12.5px;margin-bottom:8px}',
      '.fc-viewer iframe{flex:1;width:100%;border:0;border-radius:10px;background:#fff}',

      // ---- setup detail rows
      '.fc-probe{display:flex;flex-direction:column;gap:4px;border-radius:10px;padding:10px 12px;font-size:12px;background:var(--dsw-alias-bg-layer-1,#f7f7f8)}',
      '.fc-probe.ok{border-left:3px solid var(--dsw-alias-state-success-primary,#2f7d4f)}',
      '.fc-probe.bad{border-left:3px solid var(--dsw-alias-state-error-primary,#b4423a)}',
      '.fc-probe p{margin:0;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-db{margin-top:12px;padding-top:12px;border-top:1px dashed var(--dsw-alias-border-l2,#e6e6e6);display:flex;flex-direction:column;gap:10px}',
      '.fc-password{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:end;margin-top:12px;padding-top:12px;border-top:1px dashed var(--dsw-alias-border-l2,#e6e6e6)}',
      '.fc-kv{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;font-size:12px;margin:0}',
      '.fc-kv dt{color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-kv dd{margin:0}',

      // ---- layout helpers
      '.fc-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(164px,1fr));gap:12px;margin:0 0 24px}',
      '.fc-tile{border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:var(--fc-r-card);padding:14px 16px;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--fc-shadow-1);transition:border-color .12s ease,box-shadow .12s ease}',
      '.fc-tile:hover{border-color:var(--dsw-alias-border-l2,#dcdcdc);box-shadow:var(--fc-shadow-2)}',
      '.fc-tile b{display:block;font-size:23px;font-weight:600;line-height:1.15;letter-spacing:-.02em;font-variant-numeric:tabular-nums}',
      '.fc-tile span{display:block;margin-top:4px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
      '.fc-split{display:grid;grid-template-columns:minmax(210px,280px) minmax(0,1fr);gap:20px;align-items:start}',
      '.fc-split.even{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:stretch}',
      '@media (max-width:900px){.fc-split{grid-template-columns:1fr}}',
              // The record picker: bounded rows that scroll, an add-new row that does
        // not, and a caret that says there is a list behind the field.
        '.fc-picker{position:relative;display:block;width:100%}',
        '.fc-picker-field{position:relative;display:block}',
        '.fc-picker-field .fc-input{padding-right:30px}',
        '.fc-picker-caret{position:absolute;right:3px;top:50%;transform:translateY(-50%);width:24px;height:24px;display:flex;align-items:center;justify-content:center;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary,#5f5f5f);cursor:pointer}',
        '.fc-picker-caret:hover{background:rgba(15,18,22,.06)}',
        '.fc-caret{width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid currentColor}',
        '.fc-picker-pop{position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:45;display:flex;flex-direction:column;max-height:288px;border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(15,18,22,.16);overflow:hidden}',
        '.fc-picker-scroll{max-height:236px;overflow-y:auto;overscroll-behavior:contain;padding:4px}',
        '.fc-picker-row{display:flex;align-items:center;gap:8px;width:100%;padding:7px 8px;border:0;border-radius:6px;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}',
        '.fc-picker-row.is-active{background:rgba(15,18,22,.06)}',
        '.fc-picker-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.fc-picker-meta{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary,#5f5f5f);white-space:nowrap}',
        '.fc-picker-empty{display:block;padding:12px 10px;font-size:12px;color:var(--dsw-alias-label-secondary,#5f5f5f)}',
        '.fc-picker-addrow{display:flex;align-items:center;gap:6px;width:100%;padding:9px 10px;border:0;border-top:1px solid var(--dsw-alias-border-l1,#ececec);background:none;font:inherit;font-size:12.5px;color:var(--fc-accent,#2563eb);text-align:left;cursor:pointer}',
        '.fc-picker-addrow:hover{background:rgba(15,18,22,.04)}',
        '.fc-picker-add{display:flex;align-items:center;gap:6px;padding:8px;border-top:1px solid var(--dsw-alias-border-l1,#ececec)}',
        '.fc-picker-add .fc-input{flex:1}',
        '.fc-asset-history{margin-top:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:8px}',
        '.fc-asset-line{display:flex;align-items:center;gap:8px;font-size:12px}',
        '.fc-asset-line b{font-weight:600}',
        '.fc-asset-calls{display:flex;flex-direction:column;gap:2px;margin-top:6px}',
        '.fc-asset-call{display:flex;align-items:center;gap:10px;padding:5px 4px;border:0;border-radius:6px;background:none;font:inherit;font-size:12px;color:inherit;text-align:left;cursor:pointer}',
        '.fc-asset-call:hover{background:rgba(15,18,22,.05)}',
        '.fc-link{border:0;background:none;padding:0;font:inherit;font-size:12px;color:var(--fc-accent,#2563eb);cursor:pointer}',
'.fc-sticky{position:sticky;top:0;z-index:5;background:var(--dsw-alias-bg-base,#fff);padding-bottom:8px}',
      '@media (min-width:1440px){.fc-main{padding-left:36px;padding-right:36px}}',
      '@media (max-width:520px){.fc-main{padding:16px 12px 56px}.fc-tiles{grid-template-columns:1fr 1fr}}',

      // ---- save bar
      '.fc-savebar{position:sticky;bottom:0;z-index:20;display:flex;align-items:center;gap:10px;padding:10px 12px;margin:0 0 16px;border:1px solid var(--dsw-alias-border-l1,#ececec);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);box-shadow:var(--fc-shadow-bar)}',
      '.fc-savebar.is-dirty{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6feb) 40%,var(--dsw-alias-border-l2,#e6e6e6));box-shadow:var(--fc-shadow-bar),0 0 0 3px color-mix(in srgb,var(--dsw-alias-state-business-primary,#2f6feb) 12%,transparent)}'
    ].join('\n')

    /* ---------------------------------------------------------------- routes */

    // Document-relative on purpose: the shell serves the app under a base URI and
    // an absolute path would break the moment that base changes.
    const ROUTES = {
      state: 'api/frommconnect.state',
      settings: 'api/frommconnect.settings',
      records: 'api/frommconnect.records',
      record: 'api/frommconnect.record',
      rename: 'api/frommconnect.rename',
      note: 'api/frommconnect.note',
      delete: 'api/frommconnect.delete',
      timer: 'api/frommconnect.timer',
      customers: 'api/frommconnect.customers',
      contacts: 'api/frommconnect.contacts',
      assets: 'api/frommconnect.assets',
      lookups: 'api/frommconnect.lookups',
      stats: 'api/frommconnect.stats',
      document: 'api/frommconnect.document',
      polish: 'api/frommconnect.polish',
      report: 'api/frommconnect.report',
      quoteGenerate: 'api/frommconnect.quote.generate',
      quoteRender: 'api/frommconnect.quote.render',
      timeExport: 'api/frommconnect.time.export',
      file: 'api/frommconnect.file',
      diagnostics: 'api/frommconnect.diagnostics',
      options: 'api/frommconnect.options',
      browse: 'api/frommconnect.browse',
      secret: 'api/frommconnect.secret',
      action: 'api/frommconnect.action'
    }

    async function api(path, { method = 'GET', body } = {}) {
      const response = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
        cache: 'no-store',
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      const type = response.headers.get('content-type') || ''
      const payload = type.includes('json') ? await response.json().catch(() => null) : null
      if (!response.ok) {
        const error = new Error(payload?.error || `Request failed (${response.status})`)
        error.code = payload?.code
        error.status = response.status
        throw error
      }
      return payload
    }

    const fileLink = name => `${ROUTES.file}?name=${encodeURIComponent(name)}`
    const baseName = value => String(value || '').split(/[\\/]/).pop() || ''

    /* --------------------------------------------------------------- text */

    const MINUTE = 60_000

    function formatMinutes(total) {
      const minutes = Math.max(0, Math.round(Number(total) || 0))
      if (minutes < 60) return `${minutes}m`
      const hours = Math.floor(minutes / 60)
      return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
    }

    function formatElapsed(ms) {
      const total = Math.max(0, Math.floor(ms / 1000))
      const hours = Math.floor(total / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    }

    function formatDay(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
    }

    // A time entry needs the clock as well as the day: three short entries on
    // one afternoon are otherwise three identical rows.
    function formatStamp(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return `${formatDay(value)} ${date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
    }

    function formatWhen(value) {
      if (!value) return t('common.never')
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      const diff = Date.now() - date.getTime()
      if (diff < 60_000) return t('common.justNow')
      if (diff < 3_600_000) return `${Math.floor(diff / MINUTE)}m ago`
      if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
      return formatDay(value)
    }

    function formatBytes(bytes) {
      const size = Number(bytes) || 0
      if (size < 1024) return `${size} B`
      if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} kB`
      return `${(size / 1024 / 1024).toFixed(1)} MB`
    }

    const money = cents => `${(Math.round(Number(cents) || 0) / 100).toFixed(2)}`

    // Statuses come out of the database as `open`, `draft`, `in-progress`; a chip
    // reading "in-progress" in lower case looks like a bug.
    const titleWord = value => {
      const text = String(value ?? '').replace(/[_-]+/g, ' ').trim()
      return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
    }

    const countOf = (n, word) => `${n} ${word}${Number(n) === 1 ? '' : 's'}`
    // A row that carries role=button has to answer Space as well as Enter,
    // because that is what a real button does.
    const rowKey = run => event => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault()
        run()
      }
    }
    const initials = value => String(value || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('')

    // Dates reach the page as a list, as JSON text, or as a comma list
    // depending on how old the row is.
    const toDateList = value => {
      if (Array.isArray(value)) return value.map(item => String(item ?? '').trim()).filter(Boolean)
      const text = String(value ?? '').trim()
      if (!text) return []
      if (text.startsWith('[')) {
        try {
          const parsed = JSON.parse(text)
          if (Array.isArray(parsed)) return parsed.map(item => String(item ?? '').trim()).filter(Boolean)
        } catch {
          // not JSON after all — fall through to the comma form
        }
      }
      return text.split(',').map(part => part.trim()).filter(Boolean)
    }

    const toLines = text => String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)

    /* --------------------------------------------------------------- icons */

    const PATHS = {
      home: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z',
      wrench: 'M14.5 5.5a3.5 3.5 0 0 1-4.6 4.5L5 15v4h4l5-4.9a3.5 3.5 0 0 0 4.5-4.6l-2.2 2.2-2.4-.6-.6-2.4Z',
      file: 'M13 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8Zm0 0v5h5M9 13h6M9 17h4',
      users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7 0a2.5 2.5 0 1 0 0-5M3 20c0-3 2.7-5 6-5s6 2 6 5m1-5c2.8.2 5 2.1 5 5',
      list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
      gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7.3 7.3 0 0 0-2-1.2L14.6 3h-4l-.4 2.4a7.3 7.3 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7.3 7.3 0 0 0 2 1.2l.4 2.4h4l.4-2.4a7.3 7.3 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.07-.4.1-.8.1-1.2Z',
      search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5.2-1.8L21 21',
      plus: 'M12 5v14M5 12h14',
      trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13',
      pencil: 'M4 20h4l10-10-4-4L4 16Zm10-14 4 4',
      clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2',
      play: 'M8 5l11 7-11 7Z',
      stop: 'M7 7h10v10H7Z',
      sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9ZM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9Z',
      x: 'M6 6l12 12M18 6 6 18',
      check: 'M4 12.5 9 18 20 6',
      chevronLeft: 'M15 5l-7 7 7 7',
      chevronRight: 'M9 5l7 7-7 7',
      folder: 'M3 7a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z',
      download: 'M12 4v11m0 0 4-4m-4 4-4-4M4 19h16',
      alert: 'M12 4 2.5 20h19ZM12 10v4m0 3h.01',
      external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
      refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
      plug: 'M9 3v6M15 3v6M6.5 9h11v3a5.5 5.5 0 0 1-11 0Zm5.5 8.5V21'
    }

    function Icon({ name, size = 15 }) {
      const path = PATHS[name]
      if (!path) return null
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true'
      }, h('path', { d: path }))
    }

    /* ------------------------------------------------------------- the mark */

    // Traced from branding/logo-mark.png rather than hand-drawn: the chevron and
    // the bolt are the company's own artwork, and an approximation reads as a
    // different logo at sidebar size. Same paths as icon.svg.
    const CHEVRON = 'M 496.43 39.15 L 957.98 499.79 L 790.73 662.15 L 490.37 366.32 L 195.85 660.85 L 33.68 502.63 Z'
    const BOLT = 'M 470.06 470.86 L 660.33 470.86 L 570.87 616.68 L 693.21 616.68 L 379.88 796.12 L 446.7 668.99 L 336.29 668.99 Z'

    function Mark({ size = 20 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 1000 1000', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: CHEVRON, fill: '#9C9EA1' }),
        h('path', { d: BOLT, fill: 'var(--fc-accent)' }))
    }

    /* ---------------------------------------------------------- primitives */

    function Button({ children, onClick, kind = '', disabled, title, icon, ...rest }) {
      return h('button', {
        type: 'button', className: `fc-btn ${kind}`.trim(), onClick, disabled, title, ...rest
      }, icon ? h(Icon, { name: icon }) : null, children)
    }

    function IconButton({ name, label, onClick, tone = '' }) {
      return h('button', {
        type: 'button', className: `fc-icon ${tone}`.trim(), title: label, 'aria-label': label,
        onClick: event => { event.stopPropagation(); onClick(event) }
      }, h(Icon, { name }))
    }

    function Chip({ state, children }) {
      const tone = state === 'ok' || state === 'complete' || state === 'accepted' ? 'fc-ok'
        : state === 'missing' || state === 'error' ? 'fc-error'
          : state === 'broken' || state === 'outdated' || state === 'scheduled' ? 'fc-warn'
            : state === 'in-progress' || state === 'sent' ? 'fc-busy' : 'fc-idle'
      return h('span', { className: `fc-chip ${tone}` }, children ?? titleWord(state))
    }

    function Field({ label, hint, wide, children }) {
      return h('label', { className: `fc-field${wide ? ' wide' : ''}` },
        h('span', null, label),
        children,
        hint ? h('span', { className: 'fc-status' }, hint) : null)
    }

    function TextInput({ value, onChange, placeholder, type = 'text', ...rest }) {
      // autoComplete is off on purpose: an empty date field can be filled by
      // the browser and the change fires, which writes a date nobody typed
      // into the record. Nothing here is worth autofilling.
      return h('input', {
        type, value: value ?? '', placeholder, autoComplete: 'off', ...rest,
        // One control definition for the whole hub: the look never depends on
        // which card a box happens to sit in.
        className: `fc-input${rest.className ? ` ${rest.className}` : ''}`,
        onChange: event => onChange(event.target.value)
      })
    }

    function TextArea({ value, onChange, placeholder, rows = 4 }) {
      return h('textarea', {
        value: value ?? '', rows, placeholder, autoComplete: 'off',
        className: 'fc-input',
        onChange: event => onChange(event.target.value)
      })
    }

    // A text box that offers what the server said, without trapping the
    // operator in it: a database that does not exist yet still has to be
    // nameable, so this is a datalist rather than a select.
    function ComboInput({ id, value, options, onChange, placeholder }) {
      const listId = `${id}-list`
      return h('span', { className: 'fc-combo' },
        h('input', {
          type: 'text',
          value: value ?? '',
          placeholder,
          autoComplete: 'off',
          className: 'fc-input',
          list: options?.length ? listId : undefined,
          onChange: event => onChange(event.target.value)
        }),
        options?.length
          ? h('datalist', { id: listId }, options.map(option => h('option', { key: option, value: option })))
          : null)
    }

    function Select({ value, onChange, options, blank, addLabel }) {
      // A record can carry a value that is no longer on the list (an old
      // service type, a type deleted from the setup sheet). Without an option
      // for it the control silently shows the blank one.
      const current = value === undefined || value === null ? '' : String(value)
      const list = (options ?? []).map(option => ({ value: String(option.value ?? option), label: option.label ?? option }))
      const missing = current && !list.some(option => option.value === current)
      if (missing) list.unshift({ value: current, label: current })
      // The add-new row is last, where a person looks after reading the list and
      // not finding what they need.
      if (addLabel) list.push({ value: ADD_NEW, label: `+ ${addLabel}` })
      return h('select', {
        className: 'fc-input', value: current,
        onChange: event => onChange(event.target.value)
      },
        blank === undefined ? null : h('option', { value: '' }, blank),
        list.map(option => h('option', { key: option.value, value: option.value }, option.label)))
    }

    /**
     * A dropdown that can grow without leaving the form.
     *
     * Choosing the add-new row swaps the control for one text box: type the
     * name, press Add, and the value is created, selected and the list refreshed
     * — the rest of the record is untouched. A name that is already on the list
     * (in any spelling) selects that entry instead of creating a second one.
     */
    function Picklist({ value, onChange, options, blank, addLabel, onCreate, disabled }) {
      const [adding, setAdding] = useState(false)
      const [typed, setTyped] = useState('')
      const [busy, setBusy] = useState(false)
      const list = options ?? []

      const commit = async () => {
        const picked = resolvePick(list, typed)
        if (!picked.ok) return
        setBusy(true)
        try {
          if (picked.created && onCreate) await onCreate(picked.value)
          onChange(picked.value)
          setAdding(false)
          setTyped('')
        } finally {
          setBusy(false)
        }
      }

      if (!adding) {
        return h(Select, {
          value, options: list, blank, addLabel: addLabel ?? t('common.addNew'), disabled,
          onChange: next => {
            if (next === ADD_NEW) setAdding(true)
            else onChange(next)
          }
        })
      }
      return h('span', { className: 'fc-inline' },
        h('input', {
          className: 'fc-input', value: typed, autoFocus: true, placeholder: addLabel ?? t('common.addNew'),
          onChange: event => setTyped(event.target.value),
          onKeyDown: event => {
            if (event.key === 'Enter') { event.preventDefault(); commit() }
            if (event.key === 'Escape') { setAdding(false); setTyped('') }
          }
        }),
        h(Button, { kind: 'primary', disabled: busy || !typed.trim(), onClick: commit }, t('common.add')),
        h(IconButton, { name: 'x', label: t('common.cancel'), onClick: () => { setAdding(false); setTyped('') } }))
    }

    /**
     * A record picker that stays usable when the list is long.
     *
     * The customer field used to be a text box with a browser datalist behind
     * it. That popup belongs to the browser: it cannot be scrolled to the end,
     * it has nowhere to put an "add new" row, and with a full register the
     * last names were simply out of reach. This one is part of the page.
     *
     *   * the rows scroll inside a fixed height, so the entry after the last
     *     visible one is one wheel away rather than missing;
     *   * the add-new row sits below the scroll area and never moves;
     *   * typing filters on any part of a name, not just the first letters.
     *
     * Key to Close, the list closes and nothing is picked. Choosing a row that
     * is already selected is a no-op, not a duplicate.
     */
    function RecordPicker({ value, options, onChange, onCreate, placeholder, addLabel, createLabel, disabled, emptyHint }) {
      const [open, setOpen] = useState(false)
      const [query, setQuery] = useState('')
      const [adding, setAdding] = useState(false)
      const [typed, setTyped] = useState('')
      const [busy, setBusy] = useState(false)
      const [active, setActive] = useState(0)
      const box = useRef(null)
      const rows = filterPicks(options ?? [], query)
      const current = String(value ?? '')

      useEffect(() => {
        if (!open) return undefined
        const away = event => { if (box.current && !box.current.contains(event.target)) setOpen(false) }
        document.addEventListener('mousedown', away)
        return () => document.removeEventListener('mousedown', away)
      }, [open])

      const pick = option => {
        onChange(option.value, option)
        setOpen(false)
        setQuery('')
        setAdding(false)
      }

      const create = async () => {
        const wanted = cleanPick(typed)
        if (!wanted) return
        // A name the list already has is that row, not a second copy of it.
        const existing = (options ?? []).find(option =>
          pickFold(option.label ?? option.value) === pickFold(wanted) || pickFold(option.value) === pickFold(wanted))
        if (existing) { pick(existing); setTyped(''); return }
        if (!onCreate) return
        setBusy(true)
        try {
          const made = await onCreate(wanted)
          if (made) pick(made)
          setTyped('')
          setAdding(false)
        } finally {
          setBusy(false)
        }
      }

      return h('span', { className: 'fc-picker', ref: box },
        h('span', { className: 'fc-picker-field' },
          h('input', {
            className: 'fc-input',
            value: open ? query : current,
            placeholder: placeholder ?? '',
            autoComplete: 'off',
            disabled,
            role: 'combobox',
            'aria-expanded': open ? 'true' : 'false',
            onFocus: () => { if (!disabled) { setOpen(true); setQuery('') } },
            onClick: () => { if (!disabled) setOpen(true) },
            onChange: event => { setQuery(event.target.value); setOpen(true); setActive(0) },
            onKeyDown: event => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(index + 1, Math.max(rows.length - 1, 0))) }
              else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(index - 1, 0)) }
              else if (event.key === 'Enter') { event.preventDefault(); if (open && rows[active]) pick(rows[active]) }
              else if (event.key === 'Escape') { setOpen(false); setQuery('') }
            }
          }),
          h('button', {
            type: 'button', className: 'fc-picker-caret', disabled,
            'aria-label': open ? t('common.close') : t('common.open'),
            onClick: event => { event.stopPropagation(); setOpen(next => !next); setQuery('') }
          }, h('span', { className: 'fc-caret' }))),
        open ? h('span', { className: 'fc-picker-pop' },
          h('span', { className: 'fc-picker-scroll', role: 'listbox' },
            rows.length
              ? rows.map((option, index) => h('button', {
                key: option.value + '|' + index, type: 'button', role: 'option',
                'aria-selected': option.value === current ? 'true' : 'false',
                className: 'fc-picker-row' + (index === active ? ' is-active' : ''),
                onMouseEnter: () => setActive(index),
                onClick: () => pick(option)
              },
                h('span', { className: 'fc-picker-label' }, option.label),
                option.meta ? h('span', { className: 'fc-picker-meta' }, option.meta) : null))
              : h('span', { className: 'fc-picker-empty' }, emptyHint ?? t('common.noMatches'))),
          // Outside the scroll area on purpose: this row is the reason the
          // picker exists, so a long list must never push it out of reach.
          adding
            ? h('span', { className: 'fc-picker-add' },
              h('input', {
                className: 'fc-input', value: typed, autoFocus: true, autoComplete: 'off',
                placeholder: createLabel ?? addLabel ?? t('common.addNew'),
                onChange: event => setTyped(event.target.value),
                onKeyDown: event => {
                  if (event.key === 'Enter') { event.preventDefault(); create() }
                  if (event.key === 'Escape') { setAdding(false); setTyped('') }
                }
              }),
              h(Button, { kind: 'primary', disabled: busy || !typed.trim(), onClick: create }, t('common.add')),
              h(IconButton, { name: 'x', label: t('common.cancel'), onClick: () => { setAdding(false); setTyped('') } }))
            : h('button', {
              type: 'button', className: 'fc-picker-addrow',
              onClick: () => { setAdding(true); setTyped(query) }
            }, h(Icon, { name: 'plus', size: 12 }), h('span', null, addLabel ?? t('common.addNew'))))
        : null)
    }

    /**
     * What came before on this machine: the count, the last visit, and the
     * calls themselves. "This binder has been down four times" is worth
     * knowing before the technician walks in, so it is one line under the
     * asset field and one click from the list of visits.
     */
    function AssetHistory({ assetId, open, onExpand, onOpenRecord }) {
      const detail = useLoader(
        () => (assetId ? api(ROUTES.assets + '?history=' + encodeURIComponent(assetId)) : Promise.resolve(null)),
        [assetId]
      )
      if (!assetId) return null
      if (detail.loading && !detail.value) return h('p', { className: 'fc-hint' }, t('common.loading'))
      if (detail.error || !detail.value) return null
      const summary = detail.value.summary ?? {}
      const calls = detail.value.calls ?? []
      if (!summary.count) return h('p', { className: 'fc-hint' }, t('calls.assetNoHistory'))
      return h('div', { className: 'fc-asset-history' },
        h('div', { className: 'fc-asset-line' },
          h('b', null, countOf(summary.count, t('calls.assetCall'))),
          summary.lastService ? h('span', null, fill(t('calls.assetLast'), { date: summary.lastService })) : null,
          h('span', { className: 'fc-spacer' }),
          h('button', { type: 'button', className: 'fc-link', onClick: onExpand }, open ? t('common.hide') : t('common.show'))),
        open ? h('div', { className: 'fc-asset-calls' }, calls.map(call => h('button', {
          key: call.id, type: 'button', className: 'fc-asset-call', onClick: () => onOpenRecord?.(call.id)
        },
          h('span', { className: 'fc-mono' }, call.number),
          h('span', null, (call.serviceDates ?? []).join(', ') || call.openedOn || '—'),
          h(Chip, { state: call.status })))) : null)
    }

    function Empty({ children }) {
      return h('div', { className: 'fc-empty' }, children ?? t('common.empty'))
    }

    function Banner({ title, children, icon = 'alert' }) {
      return h('div', { className: 'fc-banner' },
        h('span', { className: 'fc-warn' }, h(Icon, { name: icon, size: 16 })),
        h('div', null, h('b', { style: { fontSize: '12px' } }, title), children ? h('p', null, children) : null))
    }

    function Warnings({ items }) {
      if (!items?.length) return null
      return h('ul', { className: 'fc-warnings' }, items.map((item, index) => h('li', { key: index }, item)))
    }


    /**
     * A section whose detail starts closed.
     *
     * Used where the content is reassurance rather than the thing you opened the
     * page to do — a dependency report you read once, the folders data lives in.
     * The summary line stays visible so a problem is never hidden behind a
     * disclosure.
     */
    function Accordion({ id, title, summary, tone, open, onToggle, actions, children }) {
      return h('section', { className: `fc-acc${open ? ' is-open' : ''}` },
        h('button', {
          type: 'button', className: 'fc-acc-head', 'aria-expanded': open ? 'true' : 'false',
          'aria-controls': `fc-acc-${id}`,
          onClick: () => onToggle(id)
        },
          h('span', { className: 'fc-acc-chevron' }, h(Icon, { name: 'chevronRight', size: 14 })),
          h('h3', null, title),
          summary ? h('span', { className: `fc-chip ${tone ?? 'fc-idle'}` }, summary) : null,
          h('span', { className: 'fc-spacer' }),
          actions ?? null),
        open ? h('div', { className: 'fc-acc-body', id: `fc-acc-${id}` }, children) : null)
    }

    /** A list with nothing in it: say what it is, and what to do about it. */
    function EmptyState({ icon = 'list', title, body, action }) {
      return h('div', { className: 'fc-empty' },
        h('span', { className: 'fc-empty-icon' }, h(Icon, { name: icon, size: 18 })),
        title ? h('b', null, title) : null,
        body ? h('p', null, body) : null,
        action ? h('div', { className: 'fc-actions', style: { justifyContent: 'center' } }, action) : null)
    }

    /** The shape of a list while it loads, so the page never looks broken. */
    function Skeleton({ rows = 3, wide = 100 }) {
      return h('div', { className: 'fc-skeleton', 'aria-hidden': 'true' },
        Array.from({ length: rows }, (unused, index) =>
          h('span', { key: index, style: { width: `${wide - index * 12}%` } })))
    }

    /* --------------------------------------------------------------- hooks */

    function useLoader(load, deps) {
      const [value, setValue] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const loadRef = useRef(load)
      loadRef.current = load
      useEffect(() => {
        let alive = true
        setLoading(true)
        loadRef.current()
          .then(next => { if (alive) { setValue(next); setError(null) } })
          .catch(caught => { if (alive) setError(caught) })
          .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps)
      return { value, error, loading, setValue }
    }

    function useToasts() {
      const [items, setItems] = useState([])
      const close = useCallback(id => setItems(list => list.filter(item => item.id !== id)), [])
      const push = useCallback(toast => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        setItems(list => [...list.slice(-3), { id, ...toast }])
        const life = toast.life ?? (toast.action ? 9000 : 4500)
        setTimeout(() => close(id), life)
        return id
      }, [close])
      return { items, push, close }
    }

    /**
     * One record, edited in place and autosaved.
     *
     * Saves are debounced; each save sends the whole record so the Host has one
     * shape to validate. A save that finishes after a newer edit is ignored by
     * comparing a sequence number rather than trusting arrival order.
     */
    function useRecord(kind, id, toast, onChanged) {
      const [record, setRecord] = useState(null)
      const [error, setError] = useState(null)
      const [status, setStatus] = useState('idle')
      const ref = useRef(null)
      const timer = useRef(null)
      const seq = useRef(0)

      const load = useCallback(async () => {
        try {
          const payload = await api(`${ROUTES.record}?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`)
          ref.current = payload.record
          setRecord(payload.record)
          setError(null)
        } catch (caught) {
          setError(caught)
        }
      }, [kind, id])

      useEffect(() => {
        ref.current = null
        setRecord(null)
        load()
      }, [load])

      useEffect(() => () => clearTimeout(timer.current), [])

      const flush = useCallback(async next => {
        const mine = ++seq.current
        setStatus('saving')
        try {
          const payload = await api(ROUTES.record, { method: 'POST', body: { kind, record: next } })
          if (mine !== seq.current) return
          ref.current = payload.record
          setRecord(payload.record)
          setStatus('saved')
          onChanged?.()
        } catch (caught) {
          if (mine !== seq.current) return
          setStatus('error')
          toast.push({ tone: 'error', title: t('error.title'), description: caught.message })
        }
      }, [kind, onChanged, toast])

      const apply = useCallback(mutator => {
        const previous = ref.current
        if (!previous) return
        const next = typeof mutator === 'function' ? mutator(previous) : { ...previous, ...mutator }
        ref.current = next
        setRecord(next)
        setStatus('dirty')
        clearTimeout(timer.current)
        timer.current = setTimeout(() => flush(next), 550)
      }, [flush])

      const save = useCallback(async () => {
        clearTimeout(timer.current)
        if (ref.current) await flush(ref.current)
      }, [flush])

      const replace = useCallback(next => {
        ref.current = next
        setRecord(next)
        setStatus('saved')
      }, [])

      return { record, error, status, apply, save, reload: load, replace }
    }

    /* ------------------------------------------------------------- surfaces */

    function ToastHost({ toasts, close }) {
      if (!toasts.items.length) return null
      return h('div', { className: 'fc-toasts' }, toasts.items.map(item =>
        h('div', { key: item.id, className: 'fc-toast' },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('b', { className: item.tone === 'error' ? 'fc-error' : '' }, item.title),
            item.description ? h('p', null, item.description) : null,
            item.action ? h('div', { className: 'fc-actions' },
              h(Button, {
                kind: 'ghost',
                onClick: async () => {
                  close(item.id)
                  try { await item.action.run() } catch (caught) { toasts.push({ tone: 'error', title: t('common.error'), description: caught.message }) }
                }
              }, item.action.label)) : null),
          h(IconButton, { name: 'x', label: t('common.close'), onClick: () => close(item.id) }))))
    }

    function Dialog({ title, children, onClose, footer }) {
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', { className: 'fc-dialog', onMouseDown: event => { if (event.target === event.currentTarget) onClose() } },
        h('div', { className: 'fc-dialog-box' },
          h('h3', null, title),
          children,
          footer ? h('div', { className: 'fc-actions' }, footer) : null))
    }

    function PdfViewer({ url, name, onClose }) {
      return h('div', { className: 'fc-viewer' },
        h('div', { className: 'fc-viewer-bar' },
          h('b', null, name),
          h('span', { className: 'fc-spacer' }),
          h('a', { className: 'fc-btn', href: url, target: '_blank', rel: 'noreferrer' }, h(Icon, { name: 'external' }), 'New tab'),
          h(Button, { kind: 'ghost', onClick: onClose }, h(Icon, { name: 'x' }), t('common.close'))),
        h('iframe', { src: url, title: name }))
    }

    /* ---------------------------------------------------------- shared bits */

    function SearchBox({ value, onChange, placeholder }) {
      return h('div', { className: 'fc-search' },
        h('span', { className: 'fc-idle' }, h(Icon, { name: 'search', size: 14 })),
        h('input', { value: value ?? '', placeholder: placeholder ?? t('common.search'), onChange: event => onChange(event.target.value) }))
    }

    // A render error inside this page would otherwise take the shell's main
    // slot down to an empty panel with no explanation.
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      render() {
        if (!this.state.error) return this.props.children
        return h('div', { className: 'fc-section' },
          h(Banner, { title: t('error.title') }),
          h('p', { className: 'fc-hint' }, t('error.hint')),
          h('pre', { className: 'fc-mono', style: { whiteSpace: 'pre-wrap' } }, String(this.state.error.stack || this.state.error)),
          h('div', { className: 'fc-actions' },
            h(Button, { kind: 'primary', onClick: () => this.setState({ error: null }) }, t('common.retry'))))
      }
    }

    function SaveState({ status }) {
      const label = status === 'dirty' ? t('common.unsaved')
        : status === 'saving' ? t('common.saving')
          : status === 'saved' ? t('common.saved')
            : status === 'error' ? t('common.error') : ''
      if (!label) return null
      const tone = status === 'error' ? 'fc-error' : status === 'saved' ? 'fc-ok' : 'fc-idle'
      return h('span', { className: `fc-status ${tone}` }, label)
    }

    function Documents({ record, toast, onChanged }) {
      const groups = record?.files ?? []
      const [preview, setPreview] = useState(null)
      if (!groups.length) return h(Empty, null, t('common.empty'))
      const reveal = async path => {
        try {
          const payload = await api(ROUTES.document, { method: 'POST', body: { path } })
          toast.push({ title: payload.message ?? t('common.reveal') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }
      return h('div', null,
        preview ? h(PdfViewer, { url: fileLink(baseName(preview)), name: baseName(preview), onClose: () => setPreview(null) }) : null,
        groups.map(group => h('div', { key: group.base, className: 'fc-doc' },
          h('span', { className: 'fc-idle' }, h(Icon, { name: 'file', size: 14 })),
          h('b', { title: group.out }, group.base),
          h('span', { className: 'fc-spacer' }),
          (group.files ?? []).map(file => h(Button, {
            key: file.path,
            kind: 'ghost',
            onClick: () => (file.kind === 'pdf' ? setPreview(file.path) : reveal(file.path))
          }, file.kind.toUpperCase())),
          h(IconButton, { name: 'folder', label: t('common.reveal'), onClick: () => reveal((group.files?.[0] ?? {}).path) }),
          h(IconButton, {
            name: 'x',
            label: t('common.delete'),
            onClick: async () => {
              try {
                await api(ROUTES.document, { method: 'POST', body: { action: 'forget', number: record.id, base: group.base } })
                onChanged?.()
                toast.push({ title: t('common.deleted', { id: group.base }) })
              } catch (caught) {
                toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
              }
            }
          }))))
    }

    function RecordActions({ kind, id, onOpen, onRename, onDelete }) {
      return h('div', { className: 'fc-row-actions' },
        h(IconButton, { name: 'pencil', label: t('common.rename'), onClick: () => onRename(id) }),
        h(IconButton, { name: 'trash', label: t('common.delete'), tone: 'fc-error', onClick: () => onDelete(id) }))
    }

    /* ------------------------------------------------------------ overview */

    function HomeView({ state, open, onOpenRecord }) {
      const stats = state?.stats ?? {}
      const [recent, setRecent] = useState([])
      useEffect(() => {
        let alive = true
        Promise.all([
          api(`${ROUTES.records}?kind=call`),
          api(`${ROUTES.records}?kind=quote`)
        ]).then(([calls, quotes]) => {
          if (!alive) return
          const merged = [
            ...(calls.records ?? []).map(record => ({ ...record, kind: 'call' })),
            ...(quotes.records ?? []).map(record => ({ ...record, kind: 'quote' }))
          ].sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))).slice(0, 6)
          setRecent(merged)
        }).catch(() => {})
        return () => { alive = false }
      }, [stats.calls, stats.quotes])

      const attention = []
      for (const record of recent) {
        if (record.kind === 'call') {
          if (record.status !== 'complete' && !(record.noteEntries ?? []).length) {
            attention.push(h('div', { key: record.id, className: 'fc-status' },
              h('b', null, record.id), ' ', record.customer || '—', ' ', t('home.noNotes')))
            if (attention.length >= 3) break
          }
        }
      }

      const tiles = [
        [stats.callsOpen ?? 0, t('home.openCalls'), () => open('calls')],
        [stats.quotesDraft ?? 0, t('home.draftQuotes'), () => open('quotes')],
        [formatMinutes(stats.minutes ?? 0), t('home.hours'), () => open('calls')],
        [stats.customers ?? 0, t('home.customers'), () => open('customers')]
      ]

      return h('div', null,
        h('h2', null, t('home.title')),
        state?.legacyImport?.imported ? h(Banner, { title: fill(t('home.legacy'), { n: state.legacyImport.imported }) }) : null,
        h('div', { className: 'fc-tiles' }, tiles.map(([value, label, onClick]) =>
          h('button', {
            key: label, type: 'button', className: 'fc-tile',
            'aria-label': `${value} ${label}`,
            style: { textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }, onClick
          },
            h('b', null, value), h('span', null, label)))),
        h('div', { className: 'fc-split even' },
          h('div', { className: 'fc-card' },
            h('div', { className: 'fc-card-head' }, h('h3', null, t('home.attention'))),
            attention.length ? h('div', { className: 'fc-list' }, attention) : h('p', { className: 'fc-hint', style: { margin: 0 } }, t('home.attentionEmpty'))),
          h('div', { className: 'fc-card' },
            h('div', { className: 'fc-card-head' }, h('h3', null, t('home.recent'))),
            recent.length ? h('div', { className: 'fc-rows' }, recent.map(record =>
              h('button', { key: record.id, type: 'button', className: 'fc-row', onClick: () => onOpenRecord(record.kind, record.id) },
                h('span', { className: 'fc-row-main' },
                  h('b', null, `${record.id} · ${record.customer || t('common.none')}`),
                  h('span', null, record.kind === 'call'
                    ? [record.site, record.serviceType, formatWhen(record.updatedAt)].filter(Boolean).join(' · ')
                    : [record.projectName, record.status, formatWhen(record.updatedAt)].filter(Boolean).join(' · '))),
                h('span', { className: 'fc-idle' }, h(Icon, { name: record.kind === 'call' ? 'wrench' : 'file', size: 14 })))))
              : h('div', { className: 'fc-empty' },
                h('p', { className: 'fc-hint', style: { margin: '0 0 12px' } }, t('home.recentEmpty')),
                h('div', { className: 'fc-actions', style: { justifyContent: 'center' } },
                  h(Button, { kind: 'primary', icon: 'wrench', onClick: () => open('calls', null, true) }, t('home.newCall')),
                  h(Button, { kind: 'ghost', icon: 'plus', onClick: () => open('quotes', null, true) }, t('home.newQuote')))))))
    }

    /* -------------------------------------------------------- service calls */

    function CallsView({ state, toast, open, bump, revision, startCreating }) {
      const [query, setQuery] = useState('')
      const [creating, setCreating] = useState(Boolean(startCreating))
      const [draft, setDraft] = useState({ customer: '', site: '', serviceType: '' })
      const [busy, setBusy] = useState(false)
      const [renaming, setRenaming] = useState(null)
      const list = useLoader(() => api(`${ROUTES.records}?kind=call${query ? `&search=${encodeURIComponent(query)}` : ''}`), [query, revision, state?.stats?.calls])
      const records = list.value?.records ?? []
      const customers = useLoader(() => api(ROUTES.customers), [revision])

      const create = async () => {
        setBusy(true)
        try {
          const payload = await api(ROUTES.record, { method: 'POST', body: { kind: 'calls', record: { ...draft } } })
          setCreating(false)
          setDraft({ customer: '', site: '', serviceType: '' })
          bump()
          open('calls', payload.record.id)
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const addServiceType = async name => {
        try {
          await api(ROUTES.lookups, { method: 'POST', body: { domain: 'service_type', value: name } })
          bump()
          toast.push({ title: fill(t('common.added'), { name }) })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const remove = async id => {
        try {
          const payload = await api(ROUTES.delete, { method: 'POST', body: { kind: 'calls', id } })
          bump()
          toast.push({
            title: fill(t('common.deleted'), { id }),
            action: {
              label: t('common.undo'),
              run: async () => {
                await api(ROUTES.record, { method: 'POST', body: { kind: 'calls', record: payload.record } })
                bump()
                toast.push({ title: fill(t('common.restored'), { id }) })
              }
            }
          })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      return h('div', null,
        h('h2', null, t('calls.title')),
        h('p', { className: 'fc-lede' }, t('calls.hint')),
        h('div', { className: 'fc-actions', style: { marginBottom: '12px' } },
          h(SearchBox, { value: query, onChange: setQuery }),
          h('span', { className: 'fc-spacer' }),
          h(Button, { kind: 'primary', icon: 'plus', onClick: () => setCreating(value => !value) }, t('calls.new'))),
        creating ? h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('calls.new')), h('span', { className: 'fc-status' }, t('calls.newHint'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('calls.customer') },
              h(RecordPicker, {
                value: draft.customer,
                placeholder: t('calls.pickCustomer'),
                createLabel: t('calls.newCustomer'),
                options: (customers.value?.customers ?? []).map(entry => ({
                  value: entry.name, label: entry.name, id: entry.id,
                  meta: entry.csdNumber ? 'CSD ' + entry.csdNumber : ''
                })),
                onChange: (name, option) => setDraft(current => ({ ...current, customer: name, customerId: option?.id ?? null })),
                onCreate: async name => {
                  const made = await api(ROUTES.customers, { method: 'POST', body: { customer: { name } } })
                  bump()
                  return { value: made.customer.name, label: made.customer.name, id: made.customer.id }
                }
              })),
            h(Field, { label: t('calls.site') },
              h(TextInput, { value: draft.site, onChange: value => setDraft(current => ({ ...current, site: value })) })),
            h(Field, { label: t('calls.serviceType') },
              h(Picklist, {
                value: draft.serviceType,
                onChange: value => setDraft(current => ({ ...current, serviceType: value })),
                blank: t('common.none'),
                options: (state?.lookups?.service_type ?? []).map(entry => ({ value: entry.value, label: entry.label })),
                onCreate: addServiceType
              }))),
          h('div', { className: 'fc-actions' },
            h(Button, { kind: 'primary', disabled: busy, onClick: create }, busy ? t('common.loading') : t('common.create')),
            h(Button, { kind: 'ghost', onClick: () => setCreating(false) }, t('common.cancel')))) : null,
        list.loading ? h(Skeleton, { rows: 4 })
          : list.error ? h(Banner, { title: t('common.error') }, list.error.message)
            : records.length ? h('div', { className: 'fc-card', style: { padding: '6px 7px' } },
              h('div', { className: 'fc-rows' }, records.map(record =>
                h('div', {
                  key: record.id, className: 'fc-row with-id', role: 'button', tabIndex: 0,
                  onClick: () => open('calls', record.id),
                  onKeyDown: rowKey(() => open('calls', record.id))
                },
                  h('span', { className: 'fc-row-id' }, record.id),
                  h('span', { className: 'fc-row-main' },
                    h('b', null, record.customer || t('common.none')),
                    h('span', null, [
                      record.site,
                      record.serviceType,
                      countOf((record.noteEntries ?? []).length, 'note'),
                      formatMinutes(record.totalMinutes ?? 0),
                      formatWhen(record.updatedAt)
                    ].filter(Boolean).join(' · '))),
                  h('span', { className: 'fc-actions tight' },
                    h(Chip, { state: record.status }),
                    h(RecordActions, { kind: 'calls', id: record.id, onOpen: open, onRename: setRenaming, onDelete: remove }))))))
              : h(EmptyState, {
                icon: 'wrench',
                title: t('calls.emptyTitle'),
                body: t('calls.emptyBody'),
                action: h(Button, { kind: 'primary', icon: 'plus', onClick: () => setCreating(true) }, t('calls.new'))
              }),
        renaming ? h(RenameDialog, {
          kind: 'calls',
          id: renaming,
          onClose: () => setRenaming(null),
          onDone: next => { setRenaming(null); bump(); toast.push({ title: fill(t('common.renamed'), { id: next }) }) },
          toast
        }) : null)
    }

    function RenameDialog({ kind, id, onClose, onDone, toast }) {
      const [value, setValue] = useState(id)
      const [busy, setBusy] = useState(false)
      const submit = async () => {
        setBusy(true)
        try {
          const payload = await api(ROUTES.rename, { method: 'POST', body: { kind, id, to: value } })
          onDone(payload.record?.id ?? value)
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }
      return h(Dialog, {
        title: `${t('common.rename')} ${id}`,
        onClose,
        footer: [
          h(Button, { key: 'cancel', kind: 'ghost', onClick: onClose }, t('common.cancel')),
          h(Button, { key: 'ok', kind: 'primary', disabled: busy || !value.trim(), onClick: submit }, t('common.save'))
        ]
      }, h(Field, { label: t('common.rename') },
        h(TextInput, { value, onChange: setValue, autoFocus: true, onKeyDown: event => { if (event.key === 'Enter') submit() } })))
    }

function TimerPanel({ record, state, toast, reload }) {
      const categories = state?.timeCategories ?? []
      const [category, setCategory] = useState(record.timer?.category ?? categories[0]?.id ?? '')
      const [now, setNow] = useState(Date.now())
      const running = Boolean(record.timer?.startedAtMs)

      const blankForm = () => ({ index: null, date: todayValue(), start: '', end: '', category: '', notes: '' })
      const [form, setForm] = useState(blankForm)
      const [busy, setBusy] = useState(false)

      useEffect(() => {
        if (!running) return undefined
        const id = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(id)
      }, [running])

      const send = async action => {
        try {
          await api(ROUTES.timer, { method: 'POST', body: { kind: 'call', id: record.id, action, category } })
          await reload()
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const entries = record.timeEntries ?? []
      const categoryLabel = id => categories.find(entry => entry.id === id)?.label ?? id

      // A forgotten start is the reason this form exists: date, in, out, Add.
      // The end may be earlier than the start — that is a night call, not input
      // to reject — so the arithmetic lives on the Host, where the record is.
      const submitManual = async () => {
        setBusy(true)
        try {
          await api(ROUTES.timer, {
            method: 'POST',
            body: {
              kind: 'call',
              id: record.id,
              action: 'manual',
              index: form.index,
              date: form.date,
              start: form.start,
              end: form.end,
              category: form.category || category || categories[0]?.id || '',
              notes: form.notes
            }
          })
          const wasEditing = form.index !== null
          setForm(blankForm())
          await reload()
          toast.push({ title: wasEditing ? t('calls.timeUpdated') : t('calls.timeAdded') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const removeEntry = async index => {
        try {
          await api(ROUTES.timer, { method: 'POST', body: { kind: 'call', id: record.id, action: 'entry-delete', index } })
          if (form.index === index) setForm(blankForm())
          await reload()
          toast.push({ title: t('calls.timeDeleted') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const editEntry = (entry, index) => {
        const began = stampFields(entry.startedAtMs)
        const finished = stampFields(entry.endedAtMs)
        setForm({ index, date: began.date, start: began.time, end: finished.time, category: entry.category, notes: entry.notes ?? '' })
      }

      const addCategory = async name => {
        try {
          await api(ROUTES.lookups, { method: 'POST', body: { domain: 'time_category', value: name } })
          toast.push({ title: fill(t('common.added'), { name }) })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      // The same reading the Host applies, shown before it is saved: an end at
      // or before the start runs past midnight.
      const preview = (() => {
        if (!form.start || !form.end) return '—'
        const minutes = value => {
          const [hours, mins] = String(value).split(':').map(Number)
          return (hours * 60) + mins
        }
        let span = minutes(form.end) - minutes(form.start)
        if (span <= 0) span += 24 * 60
        return formatMinutes(span)
      })()

      const total = sumMinutes(entries)
      const live = running ? Math.max(0, now - record.timer.startedAtMs) / MINUTE : 0
      const canSubmit = Boolean(form.date && form.start && form.end) && !busy

      return h('div', null,
        h('div', { className: 'fc-timer' },
          running
            ? h('span', { className: 'fc-clock' }, formatElapsed(live * MINUTE))
            : h('span', { className: 'fc-clock fc-idle' }, '00:00:00'),
          running
            ? h(Button, { kind: 'primary', icon: 'stop', onClick: () => send('stop') }, t('calls.timerStop'))
            : h(Button, { icon: 'play', onClick: () => send('start') }, t('calls.timerStart')),
          h('span', { className: 'fc-field', style: { minWidth: '170px' } },
            h(Select, {
              value: running ? record.timer.category : category,
              onChange: setCategory,
              options: categories.map(entry => ({ value: entry.id, label: entry.label }))
            })),
          h('span', { className: 'fc-spacer' }),
          h('span', { className: 'fc-status' }, `${t('calls.total')}: `),
          h('b', { className: 'fc-num', style: { fontSize: '13px' } }, formatMinutes(total + (running ? live : 0)))),

        h('div', { className: 'fc-manual' },
          h('div', { style: { gridColumn: '1 / -1' } },
            h('h3', null, form.index === null ? t('calls.timeManual') : t('calls.entryEdit')),
            h('p', { className: 'fc-hint', style: { margin: '2px 0 0' } }, t('calls.timeManualHint'))),
          h(Field, { label: t('calls.timeDate') },
            h(TextInput, { type: 'date', value: form.date, onChange: value => setForm(current => ({ ...current, date: value })) })),
          h(Field, { label: t('calls.timeStart') },
            h(TextInput, { type: 'time', value: form.start, onChange: value => setForm(current => ({ ...current, start: value })) })),
          h(Field, { label: t('calls.timeEnd') },
            h(TextInput, { type: 'time', value: form.end, onChange: value => setForm(current => ({ ...current, end: value })) })),
          h(Field, { label: t('calls.category') },
            h(Picklist, {
              value: form.category || category,
              options: categories.map(entry => ({ value: entry.id, label: entry.label })),
              onChange: value => setForm(current => ({ ...current, category: value })),
              onCreate: addCategory
            })),
          h('div', { className: 'fc-field' },
            h('span', null, t('calls.entryDuration')),
            h('b', { className: 'fc-num', style: { fontSize: '13px', lineHeight: '32px' } }, preview)),
          h('div', { className: 'fc-actions', style: { marginTop: 0 } },
            h(Button, { kind: 'primary', icon: form.index === null ? 'plus' : 'check', disabled: !canSubmit, onClick: submitManual },
              busy ? t('common.saving') : (form.index === null ? t('calls.timeAdd') : t('calls.timeUpdate'))),
            form.index === null ? null : h(Button, { kind: 'ghost', onClick: () => setForm(blankForm()) }, t('common.cancel')))),

        entries.length ? h('table', { className: 'fc-table', style: { marginTop: '12px' } },
          h('thead', null, h('tr', null,
            h('th', null, t('calls.entryWhen')),
            h('th', null, t('calls.category')),
            h('th', null, t('calls.billable')),
            h('th', { className: 'fc-num' }, t('calls.entryDuration')),
            h('th', null, ''))),
          h('tbody', null, entries.map((entry, index) => h('tr', { key: entry.id ?? index },
            h('td', { className: 'fc-nowrap fc-num' }, formatStamp(entry.startedAt)),
            h('td', null, categoryLabel(entry.category)),
            h('td', null, entry.billable
              ? h('span', { className: 'fc-chip fc-ok' }, t('calls.billable'))
              : h('span', { className: 'fc-chip fc-idle' }, t('calls.nonBillable'))),
            h('td', { className: 'fc-num' }, formatMinutes((entry.endedAtMs - entry.startedAtMs) / MINUTE)),
            h('td', { style: { width: '76px' } },
              h('span', { className: 'fc-inline', style: { justifyContent: 'flex-end' } },
                h(IconButton, { name: 'pencil', label: t('calls.entryEdit'), onClick: () => editEntry(entry, index) }),
                h(IconButton, { name: 'trash', label: t('calls.entryDelete'), tone: 'fc-error', onClick: () => removeEntry(index) })))))))
          : h(EmptyState, {
            icon: 'clock',
            title: t('calls.entriesEmptyTitle'),
            body: t('calls.entriesEmptyBody')
          }))
    }    function NotesPanel({ record, toast, reload }) {
      const [text, setText] = useState('')
      const [busy, setBusy] = useState(false)
      const add = async () => {
        if (!text.trim()) return
        setBusy(true)
        try {
          await api(ROUTES.note, { method: 'POST', body: { id: record.id, text } })
          setText('')
          await reload()
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }
      const entries = record.noteEntries ?? []
      return h('div', null,
        entries.length ? h('div', null, entries.map(entry => h('div', { key: entry.id, className: 'fc-note' },
          h('header', null,
            h(Icon, { name: 'clock', size: 12 }),
            h('span', null, formatWhen(entry.at)),
            h('span', { className: 'fc-spacer' }),
            h('button', {
              type: 'button', className: 'fc-icon', title: t('calls.deleteNote'),
              onClick: async () => {
                try {
                  await api(ROUTES.note, { method: 'POST', body: { id: record.id, action: 'delete', noteId: entry.id } })
                  await reload()
                } catch (caught) {
                  toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
                }
              }
            }, h(Icon, { name: 'trash', size: 12 }))),
          h('p', null, entry.text ?? entry.body)))) : h('p', { className: 'fc-hint' }, t('calls.noNotes')),
        h('div', { style: { marginTop: '8px' } },
          h(TextArea, {
            value: text,
            rows: 3,
            placeholder: t('calls.notePlaceholder'),
            onChange: setText,
            onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) add() }
          }),
          h('div', { className: 'fc-actions' },
            h(Button, { kind: 'primary', disabled: busy || !text.trim(), onClick: add }, t('calls.addNote')))))
    }

    const POLISH_KEYS = ['issueSummary', 'troubleshootingSteps', 'findings', 'correctiveAction', 'recommendations']
    const SECTION_LABELS = {
      issueSummary: 'Issue summary',
      troubleshootingSteps: 'Initial troubleshooting steps',
      findings: 'Findings and engineering assessment',
      correctiveAction: 'Corrective action taken',
      recommendations: 'Recommendations / next steps'
    }

    function PolishedPanel({ record, apply, toast }) {
      const [busy, setBusy] = useState(false)
      const polished = record.polished ?? {}

      const run = async () => {
        setBusy(true)
        try {
          const payload = await api(ROUTES.polish, {
            method: 'POST',
            body: {
              id: record.id,
              notes: record.notes,
              customer: record.customer,
              serviceType: record.serviceType,
              equipment: record.equipment
            }
          })
          apply(current => ({ ...current, polished: { ...(current.polished ?? {}), ...payload.sections } }))
          toast.push({ title: t('calls.polished') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('toast.aiFailed'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const set = (key, value) => apply(current => ({ ...current, polished: { ...(current.polished ?? {}), [key]: value } }))

      return h('div', { className: 'fc-section' },
        h('header', null,
          h('h3', null, t('calls.polished')),
          h('span', { className: 'fc-spacer' }),
          h(Button, { icon: 'sparkle', disabled: busy || !(record.noteEntries ?? []).length, onClick: run },
            busy ? t('calls.polishing') : (polished.issueSummary ? t('calls.repolish') : t('calls.polish')))),
        h('p', { className: 'fc-hint' }, t('calls.polishedHint')),
        h('div', { className: 'fc-fields' }, POLISH_KEYS.map(key =>
          h(Field, { key, label: SECTION_LABELS[key], wide: true },
            h(TextArea, { rows: key === 'issueSummary' ? 2 : 4, value: polished[key] ?? '', onChange: value => set(key, value) })))))
    }

    function CallEditor({ id, state, toast, back, open, bump }) {
      const { record, error, status, apply, reload } = useRecord('calls', id, toast, bump)
      const [busy, setBusy] = useState('')
      const [warnings, setWarnings] = useState([])
      const [customerRev, setCustomerRev] = useState(0)
      const [contactRev, setContactRev] = useState(0)
      const [assetRev, setAssetRev] = useState(0)
      const [showHistory, setShowHistory] = useState(false)
      // The customer register is the list the picker shows, so a name chosen
      // here is the same spelling that links the record to that customer.
      const customers = useLoader(() => api(ROUTES.customers), [customerRev])
      // People and machines are scoped to the customer on the call: with no
      // customer there is no list to offer, and the field says so.
      const customerId = record?.customerId ?? null
      const contacts = useLoader(
        () => (customerId ? api(ROUTES.contacts + '?customer=' + encodeURIComponent(customerId)) : Promise.resolve(null)),
        [customerId, contactRev]
      )
      const assets = useLoader(
        () => (customerId ? api(ROUTES.assets + '?customer=' + encodeURIComponent(customerId)) : Promise.resolve(null)),
        [customerId, assetRev]
      )

      if (error) return h('div', null, h(Banner, { title: t('common.error') }, error.message))
      if (!record) return h('p', { className: 'fc-status' }, t('common.loading'))

      const set = (key, value) => apply(current => ({ ...current, [key]: value }))

      const contactOptions = (contacts.value?.contacts ?? []).map(contact => ({
        value: contact.name, label: contact.name, id: contact.id, meta: contact.role ?? ''
      }))
      const assetOptions = (assets.value?.assets ?? []).map(asset => ({
        value: asset.name, label: asset.name, id: asset.id,
        meta: asset.callCount ? countOf(asset.callCount, t('calls.assetCall')) : t('calls.assetNew')
      }))

      // A person or a machine created from inside the call belongs to the
      // customer on the call: both are made under that customer and selected
      // on the spot, without leaving what has been typed behind.
      const createContactFor = async name => {
        if (!customerId) return null
        try {
          const made = await api(ROUTES.contacts, { method: 'POST', body: { contact: { customerId, name } } })
          setContactRev(value => value + 1)
          bump()
          return { value: made.contact.name, label: made.contact.name, id: made.contact.id }
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
          return null
        }
      }

      const createAssetFor = async name => {
        if (!customerId) return null
        try {
          const made = await api(ROUTES.assets, { method: 'POST', body: { asset: { customerId, name } } })
          setAssetRev(value => value + 1)
          bump()
          return { value: made.asset.name, label: made.asset.name, id: made.asset.id }
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
          return null
        }
      }

      // Adding a service type from inside the call: the list learns the value and
      // the call keeps it, without a trip through Setup.
      const addServiceType = async name => {
        try {
          await api(ROUTES.lookups, { method: 'POST', body: { domain: 'service_type', value: name } })
          bump()
          toast.push({ title: fill(t('common.added'), { name }) })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const report = async () => {
        setBusy('report')
        try {
          await reload()
          const payload = await api(ROUTES.report, { method: 'POST', body: { id: record.id } })
          setWarnings(payload.warnings ?? [])
          await reload()
          toast.push({ title: t('calls.reportDone'), description: (payload.files ?? []).map(file => baseName(file.path)).join(', ') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('toast.reportFailed'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const exportTime = async () => {
        try {
          const payload = await api(ROUTES.timeExport, { method: 'POST', body: {} })
          toast.push({ title: t('calls.exported'), description: baseName(payload.path ?? '') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      return h('div', null,
        h('div', { className: 'fc-crumbs' },
          h('button', { type: 'button', onClick: back }, t('nav.calls')),
          h('span', null, '/'),
          h('span', { className: 'fc-mono' }, record.id)),
        h('div', { className: 'fc-title' },
          h('h2', null, record.id),
          h(Chip, { state: record.status }),
          record.timer ? h('span', { className: 'fc-chip fc-busy' }, t('calls.timerRunning')) : null,
          h('span', { className: 'fc-spacer' }),
          h(SaveState, { status }),
          h(Button, { kind: 'primary', icon: 'file', disabled: busy === 'report', onClick: report },
            busy === 'report' ? t('calls.reporting') : t('calls.report'))),

        warnings.length ? h(Warnings, { items: warnings }) : null,

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('calls.job'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('calls.customer') },
              h(RecordPicker, {
                value: record.customer,
                placeholder: t('calls.pickCustomer'),
                createLabel: t('calls.newCustomer'),
                options: (customers.value?.customers ?? []).map(entry => ({
                  value: entry.name, label: entry.name, id: entry.id,
                  meta: entry.csdNumber ? 'CSD ' + entry.csdNumber : ''
                })),
                onChange: (name, option) => {
                  const nextId = option?.id ?? null
                  apply(current => {
                    // A different customer means a different list of people and
                    // machines, so links to the old customer's records are
                    // cleared rather than left pointing at them. Retyping the
                    // same customer keeps them.
                    const moved = nextId && current.customerId && nextId !== current.customerId
                    return moved
                      ? { ...current, customer: name, customerId: nextId, contact: '', contactId: null, intakeFrom: '', callerId: null, equipment: '', assetId: null }
                      : { ...current, customer: name, customerId: nextId ?? current.customerId }
                  })
                },
                onCreate: async name => {
                  const made = await api(ROUTES.customers, { method: 'POST', body: { customer: { name } } })
                  setCustomerRev(value => value + 1)
                  bump()
                  return { value: made.customer.name, label: made.customer.name, id: made.customer.id }
                }
              })),
            h(Field, { label: t('calls.site') }, h(TextInput, { value: record.site, onChange: value => set('site', value) })),
            h(Field, { label: t('calls.contact'), hint: record.customerId ? null : t('calls.pickCustomerFirst') },
              h(RecordPicker, {
                value: record.contact,
                disabled: !record.customerId,
                placeholder: record.customerId ? t('calls.pickContact') : t('calls.pickCustomerFirst'),
                createLabel: t('calls.newContact'),
                emptyHint: t('calls.noContactsYet'),
                options: contactOptions,
                onChange: (name, option) => apply(current => ({ ...current, contact: name, contactId: option?.id ?? null })),
                onCreate: createContactFor
              })),
            h(Field, { label: t('calls.technician') }, h(TextInput, { value: record.technician, onChange: value => set('technician', value) })),
            h(Field, { label: t('calls.serviceType') },
              h(Picklist, {
                value: record.serviceType,
                onChange: value => set('serviceType', value),
                blank: t('common.none'),
                options: (state?.lookups?.service_type ?? []).map(entry => ({ value: entry.value, label: entry.label })),
                onCreate: addServiceType
              })),
            h(Field, { label: t('calls.status') },
              h(Select, {
                value: record.status,
                onChange: value => set('status', value),
                options: ['open', 'scheduled', 'in-progress', 'complete'].map(value => ({ value, label: titleWord(value) }))
              })),
            h(Field, { label: t('calls.priority') },
              h(Select, {
                value: record.priority,
                onChange: value => set('priority', value),
                blank: '—',
                options: ['low', 'normal', 'high', 'emergency'].map(value => ({ value, label: value }))
              })),
            h(Field, { label: t('calls.opened') }, h(TextInput, { value: record.openedOn, onChange: value => set('openedOn', value), type: 'date' })),
            h(Field, { label: t('calls.due') }, h(TextInput, { value: record.dueOn, onChange: value => set('dueOn', value), type: 'date' })),
            h(Field, { label: t('calls.serviceStart') },
              h(TextInput, {
                type: 'date', value: dateRange(record.serviceDates).start,
                onChange: value => set('serviceDates', applyDateRange(record.serviceDates, 'start', value))
              })),
            h(Field, { label: t('calls.serviceEnd') },
              h(TextInput, {
                type: 'date', value: dateRange(record.serviceDates).end,
                onChange: value => set('serviceDates', applyDateRange(record.serviceDates, 'end', value))
              })),
            h(Field, { label: t('calls.equipment'), wide: true, hint: record.customerId ? null : t('calls.pickCustomerFirst') },
              h(RecordPicker, {
                value: record.equipment,
                disabled: !record.customerId,
                placeholder: record.customerId ? t('calls.pickAsset') : t('calls.pickCustomerFirst'),
                createLabel: t('calls.newAsset'),
                addLabel: t('calls.newAsset'),
                emptyHint: t('calls.noAssetsYet'),
                options: assetOptions,
                onChange: (name, option) => apply(current => ({ ...current, equipment: name, assetId: option?.id ?? null })),
                onCreate: createAssetFor
              }),
              h(AssetHistory, {
                assetId: record.assetId,
                open: showHistory,
                onExpand: () => setShowHistory(value => !value),
                onOpenRecord: next => open('calls', next)
              })),
            h(Field, {
              label: t('calls.followUp'),
              // Old rows may carry a sentence here; it is shown rather than
              // hidden, and picking a day replaces it.
              hint: record.followUp && !isIsoDate(record.followUp) ? record.followUp : null
            }, h(TextInput, {
              type: 'date', value: dayOf(record.followUp),
              onChange: value => set('followUp', value)
            })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('calls.intake'))),
          h('p', { className: 'fc-hint' }, t('calls.intakeHint')),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('calls.intakeFrom'), hint: record.customerId ? null : t('calls.pickCustomerFirst') },
              h(RecordPicker, {
                value: record.intakeFrom,
                disabled: !record.customerId,
                placeholder: record.customerId ? t('calls.pickContact') : t('calls.pickCustomerFirst'),
                createLabel: t('calls.newContact'),
                emptyHint: t('calls.noContactsYet'),
                options: contactOptions,
                onChange: (name, option) => apply(current => ({ ...current, intakeFrom: name, callerId: option?.id ?? null })),
                onCreate: createContactFor
              })),
            h(Field, { label: t('calls.intakeOn') }, h(TextInput, { value: record.intakeReceivedOn, onChange: value => set('intakeReceivedOn', value), type: 'date' })),
            h(Field, { label: t('calls.intakeNotes'), wide: true },
              h(TextArea, { rows: 4, value: record.intakeNotes, onChange: value => set('intakeNotes', value) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('calls.time')), h('span', { className: 'fc-spacer' }),
            h(Button, { kind: 'ghost', icon: 'download', onClick: exportTime }, t('calls.export'))),
          h(TimerPanel, { record, state, toast, reload })),

        h('div', { className: 'fc-section', id: 'fc-polish' },
          h('header', null, h('h3', null, t('calls.notes'))),
          h('p', { className: 'fc-hint' }, t('calls.notesHint')),
          h(NotesPanel, { record, toast, reload })),

        h(PolishedPanel, { record, apply, toast }),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('calls.documents'))),
          h(Documents, { record, toast, onChanged: reload })))
    }

    /* --------------------------------------------------------------- quotes */

    function QuotesView({ state, toast, open, bump, revision, startCreating }) {
      const [query, setQuery] = useState('')
      const [creating, setCreating] = useState(Boolean(startCreating))
      const [draft, setDraft] = useState({ customer: '', projectSummary: '' })
      const [renaming, setRenaming] = useState(null)
      const [busy, setBusy] = useState(false)
      const list = useLoader(() => api(`${ROUTES.records}?kind=quote${query ? `&search=${encodeURIComponent(query)}` : ''}`), [query, revision, state?.stats?.quotes])
      const customers = useLoader(() => api(ROUTES.customers), [revision])
      const records = list.value?.records ?? []

      const create = async (withAi) => {
        setBusy(true)
        try {
          // The draft route drafts into a quote that already exists, so the
          // record is created first and its id is handed to the model.
          const payload = await api(ROUTES.record, { method: 'POST', body: { kind: 'quotes', record: { ...draft } } })
          const id = payload.record.id
          if (withAi) {
            try {
              await api(ROUTES.quoteGenerate, { method: 'POST', body: { ...draft, id } })
            } catch (caught) {
              // The empty quote is still worth keeping: the words are in it,
              // and the editor can draft again.
              toast.push({ tone: 'error', title: t('toast.aiFailed'), description: caught.message })
            }
          }
          setCreating(false)
          setDraft({ customer: '', projectSummary: '' })
          bump()
          open('quotes', id)
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const remove = async id => {
        try {
          const payload = await api(ROUTES.delete, { method: 'POST', body: { kind: 'quotes', id } })
          bump()
          toast.push({
            title: fill(t('common.deleted'), { id }),
            action: {
              label: t('common.undo'),
              run: async () => {
                await api(ROUTES.record, { method: 'POST', body: { kind: 'quotes', record: payload.record } })
                bump()
                toast.push({ title: fill(t('common.restored'), { id }) })
              }
            }
          })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      return h('div', null,
        h('h2', null, t('quotes.title')),
        h('p', { className: 'fc-lede' }, t('quotes.hint')),
        h('div', { className: 'fc-actions', style: { marginBottom: '12px' } },
          h(SearchBox, { value: query, onChange: setQuery }),
          h('span', { className: 'fc-spacer' }),
          h(Button, { kind: 'primary', icon: 'plus', onClick: () => setCreating(value => !value) }, t('quotes.new'))),
        creating ? h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.new'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.customer') },
              h(RecordPicker, {
                value: draft.customer,
                placeholder: t('calls.pickCustomer'),
                createLabel: t('calls.newCustomer'),
                options: (customers.value?.customers ?? []).map(entry => ({
                  value: entry.name, label: entry.name, id: entry.id,
                  meta: entry.csdNumber ? 'CSD ' + entry.csdNumber : ''
                })),
                onChange: name => setDraft(current => ({ ...current, customer: name })),
                onCreate: async name => {
                  const made = await api(ROUTES.customers, { method: 'POST', body: { customer: { name } } })
                  bump()
                  return { value: made.customer.name, label: made.customer.name, id: made.customer.id }
                }
              })),
            h(Field, { label: t('quotes.summary'), hint: t('quotes.summaryHint'), wide: true },
              h(TextArea, { rows: 5, value: draft.projectSummary, onChange: value => setDraft(current => ({ ...current, projectSummary: value })) }))),
          h('div', { className: 'fc-actions' },
            h(Button, {
              kind: 'primary', icon: 'sparkle', disabled: busy || !draft.customer.trim() || !draft.projectSummary.trim(),
              onClick: () => create(true)
            }, busy ? t('quotes.drafting') : t('quotes.draft')),
            h(Button, { disabled: busy || !draft.customer.trim(), onClick: () => create(false) }, t('common.create')),
            h(Button, { kind: 'ghost', onClick: () => setCreating(false) }, t('common.cancel')))) : null,
        list.loading ? h(Skeleton, { rows: 4 })
          : list.error ? h(Banner, { title: t('common.error') }, list.error.message)
            : records.length ? h('div', { className: 'fc-card', style: { padding: '6px 7px' } },
              h('div', { className: 'fc-rows' }, records.map(record =>
                h('div', {
                  key: record.id, className: 'fc-row with-id', role: 'button', tabIndex: 0,
                  onClick: () => open('quotes', record.id),
                  onKeyDown: rowKey(() => open('quotes', record.id))
                },
                  h('span', { className: 'fc-row-id' }, record.id),
                  h('span', { className: 'fc-row-main' },
                    h('b', null, record.customer || t('common.none')),
                    h('span', null, [record.fields?.projectName, (record.fields?.scopeShort || record.projectSummary || '').slice(0, 100), formatWhen(record.updatedAt)].filter(Boolean).join(' · '))),
                  h('span', { className: 'fc-actions tight' },
                    h(Chip, { state: record.status }),
                    h(RecordActions, { kind: 'quotes', id: record.id, onOpen: open, onRename: setRenaming, onDelete: remove }))))))
              : h('div', { className: 'fc-empty' },
                h('p', { style: { margin: '0 0 3px', fontWeight: '600', color: 'var(--dsw-alias-label-primary)' } }, t('quotes.emptyTitle')),
                h('p', { style: { margin: '0 0 12px' } }, t('quotes.emptyBody')),
                h(Button, { kind: 'primary', icon: 'plus', onClick: () => setCreating(true) }, t('quotes.new'))),
        renaming ? h(RenameDialog, {
          kind: 'quotes',
          id: renaming,
          onClose: () => setRenaming(null),
          onDone: next => { setRenaming(null); bump(); toast.push({ title: fill(t('common.renamed'), { id: next }) }) },
          toast
        }) : null)
    }

    function QuoteEditor({ id, state, toast, back, bump }) {
      const { record, error, status, apply, reload } = useRecord('quotes', id, toast, bump)
      const [busy, setBusy] = useState('')
      const [warnings, setWarnings] = useState([])

      if (error) return h('div', null, h(Banner, { title: t('common.error') }, error.message))
      if (!record) return h('p', { className: 'fc-status' }, t('common.loading'))

      const fields = record.fields ?? {}
      const setField = (key, value) => apply(current => ({ ...current, fields: { ...(current.fields ?? {}), [key]: value } }))
      const setTop = (key, value) => apply(current => ({ ...current, [key]: value }))

      const render = async () => {
        setBusy('render')
        try {
          await reload()
          const payload = await api(ROUTES.quoteRender, { method: 'POST', body: { id: record.id } })
          setWarnings(payload.warnings ?? [])
          await reload()
          toast.push({ title: t('quotes.rendered'), description: (payload.files ?? []).map(file => baseName(file.path)).join(', ') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('toast.reportFailed'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const pricing = record.lines ?? []
      const setLines = next => apply(current => ({ ...current, lines: next }))
      const total = pricing.reduce((sum, line) => sum + (Number(line.qty) || 0) * (Number(line.unitPrice) || 0), 0)

      return h('div', null,
        h('div', { className: 'fc-crumbs' },
          h('button', { type: 'button', onClick: back }, t('nav.quotes')),
          h('span', null, '/'),
          h('span', { className: 'fc-mono' }, record.id)),
        h('div', { className: 'fc-title' },
          h('h2', null, record.id),
          h(Chip, { state: record.status }),
          h('span', { className: 'fc-spacer' }),
          h(SaveState, { status }),
          h(Button, { kind: 'primary', icon: 'file', disabled: busy === 'render', onClick: render },
            busy === 'render' ? t('quotes.rendering') : t('quotes.render'))),

        warnings.length ? h(Warnings, { items: warnings }) : null,

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.project'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.customer') }, h(TextInput, { value: record.customer, onChange: value => setTop('customer', value) })),
            h(Field, { label: t('quotes.status') },
              h(Select, {
                value: record.status, onChange: value => setTop('status', value),
                options: ['draft', 'sent', 'accepted', 'declined'].map(value => ({ value, label: value }))
              })),
            h(Field, { label: t('quotes.title2'), wide: true }, h(TextInput, { value: fields.title, onChange: value => setField('title', value) })),
            h(Field, { label: t('quotes.projectName') }, h(TextInput, { value: fields.projectName, onChange: value => setField('projectName', value) })),
            h(Field, { label: t('quotes.technology') }, h(TextInput, { value: fields.technology, onChange: value => setField('technology', value) })),
            h(Field, { label: t('quotes.licensing') }, h(TextInput, { value: fields.licensing, onChange: value => setField('licensing', value) })),
            h(Field, { label: t('quotes.scopeShort'), wide: true },
              h(TextInput, { value: fields.scopeShort, onChange: value => setField('scopeShort', value) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.intake'))),
          h('p', { className: 'fc-hint' }, t('quotes.intakeHint')),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.intakeFrom') }, h(TextInput, { value: record.intakeFrom, onChange: value => setTop('intakeFrom', value) })),
            h(Field, { label: t('quotes.intakeOn') }, h(TextInput, { value: record.intakeReceivedOn, onChange: value => setTop('intakeReceivedOn', value), type: 'date' })),
            h(Field, { label: t('quotes.intakeNotes'), wide: true },
              h(TextArea, { rows: 4, value: record.intakeNotes, onChange: value => setTop('intakeNotes', value) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.scope'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.summaryField'), wide: true },
              h(TextArea, { rows: 4, value: fields.summary, onChange: value => setField('summary', value) })),
            h(Field, { label: t('quotes.scopeProse'), wide: true },
              h(TextArea, { rows: 5, value: fields.scopeProse, onChange: value => setField('scopeProse', value) })),
            h(Field, { label: t('quotes.activities'), hint: t('quotes.activitiesHint'), wide: true },
              h(TextArea, { rows: 6, value: (fields.activities ?? []).join('\n'), onChange: value => setField('activities', toLines(value)) })),
            h(Field, { label: t('quotes.provider'), hint: t('quotes.activitiesHint'), wide: true },
              h(TextArea, { rows: 4, value: (fields.providerResponsibilities ?? []).join('\n'), onChange: value => setField('providerResponsibilities', toLines(value)) })),
            h(Field, { label: t('quotes.customerResp'), hint: t('quotes.activitiesHint'), wide: true },
              h(TextArea, { rows: 4, value: (fields.customerResponsibilities ?? []).join('\n'), onChange: value => setField('customerResponsibilities', toLines(value)) })),
            h(Field, { label: t('quotes.assumptions'), hint: t('quotes.activitiesHint'), wide: true },
              h(TextArea, { rows: 4, value: (fields.assumptions ?? []).join('\n'), onChange: value => setField('assumptions', toLines(value)) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.delivery'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.deliveryRemote') }, h(TextInput, { value: fields.deliveryRemote, onChange: value => setField('deliveryRemote', value) })),
            h(Field, { label: t('quotes.deliveryOnSite') }, h(TextInput, { value: fields.deliveryOnSite, onChange: value => setField('deliveryOnSite', value) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.commercial'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('quotes.paymentSchedule'), wide: true },
              h(TextInput, { value: fields.paymentSchedule, onChange: value => setField('paymentSchedule', value) })),
            h(Field, { label: t('quotes.terms'), wide: true },
              h(TextInput, { value: fields.terms, onChange: value => setField('terms', value) })),
            h(Field, { label: t('quotes.billingEntity') },
              h(TextInput, { value: fields.billingEntity, onChange: value => setField('billingEntity', value) })),
            h(Field, { label: t('quotes.notes'), wide: true },
              h(TextArea, { rows: 3, value: fields.notes, onChange: value => setField('notes', value) })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.pricing')), h('span', { className: 'fc-spacer' }), h('span', { className: 'fc-num fc-status' }, money(total * 100))),
          h('p', { className: 'fc-hint' }, t('quotes.pricingHint')),
          table(pricing, setLines),
          h('div', { className: 'fc-actions' },
            h(Button, { icon: 'plus', onClick: () => setLines([...pricing, { description: '', qty: 1, unit: 'ea', unitPrice: 0 }]) }, t('common.add')))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('quotes.documents'))),
          h(Documents, { record, toast, onChanged: reload })))
    }

    function table(lines, setLines) {
      if (!lines.length) return h('p', { className: 'fc-hint' }, t('common.empty'))
      const update = (index, patch) => setLines(lines.map((line, at) => (at === index ? { ...line, ...patch } : line)))
      return h('table', { className: 'fc-table' },
        h('thead', null, h('tr', null,
          h('th', null, t('quotes.item')),
          h('th', { style: { width: '64px' } }, t('quotes.qty')),
          h('th', { style: { width: '70px' } }, t('quotes.unit')),
          h('th', { style: { width: '96px' } }, t('quotes.unitPrice')),
          h('th', { style: { width: '90px' } }, t('quotes.lineTotal')),
          h('th', { style: { width: '30px' } }))),
        h('tbody', null, lines.map((line, index) => h('tr', { key: index },
          h('td', null, h(TextInput, { value: line.description, onChange: value => update(index, { description: value }) })),
          h('td', null, h(TextInput, { value: line.qty, type: 'number', onChange: value => update(index, { qty: Number(value) }) })),
          h('td', null, h(TextInput, { value: line.unit, onChange: value => update(index, { unit: value }) })),
          h('td', null, h(TextInput, { value: line.unitPrice, type: 'number', onChange: value => update(index, { unitPrice: Number(value) }) })),
          h('td', { className: 'fc-num' }, money((Number(line.qty) || 0) * (Number(line.unitPrice) || 0) * 100)),
          h('td', null, h(IconButton, { name: 'trash', label: t('common.remove'), onClick: () => setLines(lines.filter((_, at) => at !== index)) }))))))
    }

    /* ------------------------------------------------------------ customers */

    function CustomersView({ state, toast, revision, bump }) {
      const [query, setQuery] = useState('')
      const [selected, setSelected] = useState(null)
      const [draft, setDraft] = useState(null)
      const list = useLoader(() => api(`${ROUTES.customers}${query ? `?search=${encodeURIComponent(query)}` : ''}`), [query, revision])
      const customers = list.value?.customers ?? []

      useEffect(() => {
        if (selected && customers.length && !customers.some(entry => entry.id === selected)) setSelected(null)
      }, [customers, selected])

      const current = customers.find(entry => entry.id === selected) ?? null

      const create = async () => {
        try {
          const payload = await api(ROUTES.customers, { method: 'POST', body: { customer: { name: 'New customer' } } })
          bump()
          setSelected(payload.customer.id)
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const save = async (id, patch) => {
        try {
          await api(ROUTES.customers, { method: 'POST', body: { action: 'update', id, customer: patch } })
          bump()
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      return h('div', null,
        h('h2', null, t('customers.title')),
        h('p', { className: 'fc-lede' }, t('customers.hint')),
        h('div', { className: 'fc-actions', style: { marginBottom: '12px' } },
          h(SearchBox, { value: query, onChange: setQuery }),
          h('span', { className: 'fc-spacer' }),
          h(Button, { kind: 'primary', icon: 'plus', onClick: create }, t('customers.new'))),
        h('div', { className: 'fc-split' },
          h('div', null, customers.length ? h('div', { className: 'fc-card', style: { padding: '6px 7px' } },
            h('div', { className: 'fc-rows' }, customers.map(customer => h('button', {
              key: customer.id, type: 'button', className: 'fc-row fc-reg-row',
              'aria-selected': customer.id === selected,
              onClick: () => setSelected(customer.id)
            },
              h('span', { className: 'fc-avatar', 'aria-hidden': 'true' }, initials(customer.name)),
              h('span', { className: 'fc-row-main' },
                h('b', null, customer.name),
                h('span', { className: 'fc-reg-meta' },
                  customer.csdNumber ? h('span', { className: 'fc-tag' }, `CSD ${customer.csdNumber}`) : null,
                  customer.paymentTerms ? h('span', { className: 'fc-tag' }, customer.paymentTerms) : null,
                  customer.city ? h('span', { className: 'fc-tag' }, [customer.city, customer.state].filter(Boolean).join(', ')) : null,
                  h('span', { className: 'fc-tag' }, countOf(customer.callCount ?? 0, 'call'))))))))
            : h(EmptyState, { icon: 'users', title: t('customers.title'), body: t('customers.empty'), action: h(Button, { icon: 'plus', onClick: create }, t('customers.new')) })),
          current ? h(CustomerDetail, {
            customer: current,
            toast,
            save,
            bump,
            state,
            // The customer is gone: clear the selection and reload the list,
            // so the pane does not keep a dead row on screen.
            onDeleted: () => { setSelected(null); bump() }
          }) : h(EmptyState, { icon: 'users', body: t('customers.select') })))
    }

function CustomerDetail({ customer, toast, save, bump, onDeleted, state }) {
      const [contacts, setContacts] = useState([])
      const [assets, setAssets] = useState([])
      const blankAsset = () => ({ name: '', make: '', model: '', serial: '' })
      const [assetDraft, setAssetDraft] = useState(blankAsset)
      const [assetEditing, setAssetEditing] = useState(null)
      const blankDraft = () => ({ firstName: '', lastName: '', role: '', email: '', phone: '' })
      const [draft, setDraft] = useState(blankDraft)
      const [editing, setEditing] = useState(null)
      // One confirmation dialog at a time: the customer, or one of its
      // contacts. The Host refuses when a record still names the row — this
      // only asks first, so the refusal is a sentence rather than a surprise.
      const [pending, setPending] = useState(null)
      const [busy, setBusy] = useState(false)
      // The address parts are a detail of the record, not the thing you open a
      // customer to change; they start folded away.
      const [disc, setDisc] = useState(() => initialDisclosure(['address']))

      const roles = (state?.lookups?.contact_role ?? []).map(entry => ({ value: entry.value, label: entry.label }))

      const loadContacts = useCallback(async () => {
        try {
          const payload = await api(`${ROUTES.contacts}?customer=${encodeURIComponent(customer.id)}`)
          setContacts(payload.contacts ?? [])
        } catch {
          setContacts([])
        }
      }, [customer.id])

      const loadAssets = useCallback(async () => {
        try {
          const payload = await api(ROUTES.assets + '?customer=' + encodeURIComponent(customer.id))
          setAssets(payload.assets ?? [])
        } catch {
          setAssets([])
        }
      }, [customer.id])

      useEffect(() => { loadContacts() }, [loadContacts])
      useEffect(() => { loadAssets() }, [loadAssets])

      const startEditAsset = asset => {
        setAssetEditing(asset.id)
        setAssetDraft({ name: asset.name, make: asset.make ?? '', model: asset.model ?? '', serial: asset.serial ?? '' })
      }

      const saveAsset = async id => {
        const name = assetDraft.name.trim()
        if (!name) return
        setBusy(true)
        try {
          if (id) {
            await api(ROUTES.assets, { method: 'POST', body: { action: 'update', id, asset: { ...assetDraft, name } } })
          } else {
            await api(ROUTES.assets, { method: 'POST', body: { asset: { ...assetDraft, name, customerId: customer.id } } })
          }
          setAssetEditing(null)
          setAssetDraft(blankAsset())
          await loadAssets()
          bump()
          toast.push({ title: t('customers.assetSaved') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const removeAsset = async asset => {
        setBusy(true)
        try {
          await api(ROUTES.assets, { method: 'POST', body: { action: 'delete', id: asset.id } })
          setPending(null)
          await loadAssets()
          bump()
          toast.push({ title: fill(t('common.deleted'), { id: asset.name }) })
        } catch (caught) {
          setPending(null)
          toast.push({ tone: 'error', title: t('customers.assetDeleteBlocked'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const submitContact = async () => {
        const contact = { ...draft, customerId: customer.id }
        if (!(draft.firstName.trim() || draft.lastName.trim())) return
        try {
          if (editing) await api(ROUTES.contacts, { method: 'POST', body: { action: 'update', id: editing, contact } })
          else await api(ROUTES.contacts, { method: 'POST', body: { contact } })
          setDraft(blankDraft())
          setEditing(null)
          await loadContacts()
          bump()
          toast.push({ title: editing ? t('customers.contactSaved') : t('customers.contactSaved') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const editContact = contact => {
        setEditing(contact.id)
        setDraft({
          firstName: contact.firstName ?? '',
          lastName: contact.lastName ?? '',
          role: contact.role ?? '',
          email: contact.email ?? '',
          phone: contact.phone ?? ''
        })
      }

      // A role typed into the picklist is a list entry like any other: it is
      // created on the spot so the contact can carry it immediately.
      const addRole = async name => {
        try {
          await api(ROUTES.lookups, { method: 'POST', body: { domain: 'contact_role', value: name } })
          bump()
          toast.push({ title: fill(t('common.added'), { name }) })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const remove = async contact => {
        setBusy(true)
        try {
          await api(ROUTES.contacts, { method: 'POST', body: { action: 'delete', id: contact.id } })
          setPending(null)
          await loadContacts()
          bump()
          toast.push({ title: t('common.deleted', { id: contact.name }) })
        } catch (caught) {
          setPending(null)
          toast.push({ tone: 'error', title: t('customers.contactDeleteBlocked'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const removeCustomer = async () => {
        setBusy(true)
        try {
          await api(ROUTES.customers, { method: 'POST', body: { action: 'delete', id: customer.id } })
          setPending(null)
          onDeleted?.()
          toast.push({ title: t('common.deleted', { id: customer.name }) })
        } catch (caught) {
          setPending(null)
          toast.push({ tone: 'error', title: t('customers.delete'), description: caught.message })
        } finally {
          setBusy(false)
        }
      }

      const set = (key, value) => save(customer.id, { ...customer, [key]: value })
      const used = (customer.callCount ?? 0) + (customer.quoteCount ?? 0)
      const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
      const blocked = [
        customer.callCount ? plural(customer.callCount, 'service call', 'service calls') : null,
        customer.quoteCount ? plural(customer.quoteCount, 'quote', 'quotes') : null
      ].filter(Boolean).join(' and ')

      return h('div', null,
        pending?.kind === 'customer' ? h(Dialog, {
          title: fill(t('customers.deleteTitle'), { name: customer.name }),
          onClose: () => setPending(null),
          footer: [
            h(Button, { key: 'cancel', kind: 'ghost', onClick: () => setPending(null) }, t('common.cancel')),
            h(Button, { key: 'ok', kind: 'primary', disabled: busy, onClick: removeCustomer }, t('customers.delete'))
          ]
        },
          h('p', null, t('customers.deleteBody')),
          contacts.length === 1 ? h('p', null, t('customers.deleteOneContact'))
            : contacts.length > 1 ? h('p', null, fill(t('customers.deleteContacts'), { count: String(contacts.length) }))
              : null,
          used ? h('p', { className: 'fc-hint' }, fill(t('customers.deleteInUse'), { records: blocked })) : null) : null,
        pending?.kind === 'contact' ? h(Dialog, {
          title: fill(t('customers.contactDeleteTitle'), { name: pending.contact.name }),
          onClose: () => setPending(null),
          footer: [
            h(Button, { key: 'cancel', kind: 'ghost', onClick: () => setPending(null) }, t('common.cancel')),
            h(Button, { key: 'ok', kind: 'primary', disabled: busy, onClick: () => remove(pending.contact) }, t('common.delete'))
          ]
        }, h('p', null, t('customers.contactDeleteBody'))) : null,
        pending?.kind === 'asset' ? h(Dialog, {
          title: fill(t('customers.assetDeleteTitle'), { name: pending.asset.name }),
          onClose: () => setPending(null),
          footer: [
            h(Button, { key: 'cancel', kind: 'ghost', onClick: () => setPending(null) }, t('common.cancel')),
            h(Button, { key: 'ok', kind: 'primary', disabled: busy, onClick: () => removeAsset(pending.asset) }, t('common.delete'))
          ]
        }, h('p', null, t('customers.assetDeleteBody'))) : null,

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, customer.name),
            customer.csdNumber ? h('span', { className: 'fc-tag' }, `CSD ${customer.csdNumber}`) : null,
            h('span', { className: 'fc-spacer' }),
            h(Button, { kind: 'ghost', icon: 'trash', onClick: () => setPending({ kind: 'customer' }) }, t('customers.delete'))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('customers.name'), wide: true }, h(TextInput, { value: customer.name, onChange: value => set('name', value) }))),
          h('div', { className: 'fc-fields cols-3' },
            h(Field, { label: t('customers.shortName') }, h(TextInput, { value: customer.code, onChange: value => set('code', value) })),
            h(Field, { label: t('customers.csdNumber') }, h(TextInput, { value: customer.csdNumber, onChange: value => set('csdNumber', value) })),
            h(Field, { label: t('customers.paymentTerms') }, h(TextInput, { value: customer.paymentTerms, onChange: value => set('paymentTerms', value) }))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('customers.notes'), wide: true }, h(TextArea, { rows: 3, value: customer.notes, onChange: value => set('notes', value) }))),
          h('div', { className: 'fc-actions' },
            h('span', { className: 'fc-status' }, `${customer.callCount ?? 0} ${t('customers.calls').toLowerCase()} · ${customer.quoteCount ?? 0} ${t('customers.quotes').toLowerCase()}`))),

        h(Accordion, {
          id: 'address',
          title: t('customers.addressDetails'),
          summary: customer.city || null,
          tone: 'fc-idle',
          open: isOpen(disc, 'address'),
          onToggle: id => setDisc(current => toggleDisclosure(current, id))
        },
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('customers.addressLine1'), wide: true }, h(TextInput, { value: customer.addressLine1, onChange: value => set('addressLine1', value) })),
            h(Field, { label: t('customers.addressLine2'), wide: true }, h(TextInput, { value: customer.addressLine2, onChange: value => set('addressLine2', value) }))),
          h('div', { className: 'fc-fields cols-4' },
            h(Field, { label: t('customers.city') }, h(TextInput, { value: customer.city, onChange: value => set('city', value) })),
            h(Field, { label: t('customers.state') }, h(TextInput, { value: customer.state, onChange: value => set('state', value) })),
            h(Field, { label: t('customers.zip') }, h(TextInput, { value: customer.zip, onChange: value => set('zip', value) })),
            h(Field, { label: t('customers.country') }, h(TextInput, { value: customer.country, onChange: value => set('country', value) }))),
          h('div', { className: 'fc-fields' },
            h(Field, { label: t('customers.address'), wide: true, hint: t('customers.addressHint') },
              h(TextInput, { value: customer.address, readOnly: true })))),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('customers.contacts')), h('span', { className: 'fc-spacer' }),
            h('span', { className: 'fc-status' }, contacts.length ? String(contacts.length) : '')),
          contacts.length ? h('table', { className: 'fc-table' },
            h('thead', null, h('tr', null,
              h('th', null, t('customers.contactName')),
              h('th', null, t('customers.contactRole')),
              h('th', null, t('customers.contactEmail')),
              h('th', null, t('customers.contactPhone')),
              h('th', null, ''))),
            h('tbody', null, contacts.map(contact => h('tr', { key: contact.id },
              h('td', null, h('b', { style: { fontWeight: 500 } }, contact.name)),
              h('td', null, contact.role ? h('span', { className: 'fc-chip fc-idle' }, contact.role) : ''),
              h('td', null, contact.email),
              h('td', null, contact.phone),
              h('td', null, h('span', { className: 'fc-inline', style: { justifyContent: 'flex-end' } },
                h(IconButton, { name: 'pencil', label: t('customers.contactEdit'), onClick: () => editContact(contact) }),
                h(IconButton, { name: 'trash', label: t('common.delete'), onClick: () => setPending({ kind: 'contact', contact }) })))))))
            : h(EmptyState, {
              icon: 'users',
              title: t('customers.noContactsTitle'),
              body: t('customers.noContacts'),
              action: h(Button, {
                icon: 'plus',
                onClick: () => document.getElementById('fc-contact-first')?.focus()
              }, t('customers.addContact'))
            }),
          h('div', { className: 'fc-fields', style: { marginTop: '12px' } },
            h(Field, { label: t('customers.firstName') },
              h(TextInput, { id: 'fc-contact-first', value: draft.firstName, onChange: value => setDraft(current => ({ ...current, firstName: value })) })),
            h(Field, { label: t('customers.lastName') },
              h(TextInput, { value: draft.lastName, onChange: value => setDraft(current => ({ ...current, lastName: value })) })),
            h(Field, { label: t('customers.contactRole') },
              h(Picklist, {
                value: draft.role,
                options: roles,
                blank: t('common.none'),
                onChange: value => setDraft(current => ({ ...current, role: value })),
                onCreate: addRole
              })),
            h(Field, { label: t('customers.contactEmail') },
              h(TextInput, { value: draft.email, onChange: value => setDraft(current => ({ ...current, email: value })) })),
            h(Field, { label: t('customers.contactPhone') },
              h(TextInput, { value: draft.phone, onChange: value => setDraft(current => ({ ...current, phone: value })) }))),
          h('div', { className: 'fc-actions' },
            h(Button, {
              kind: 'primary',
              icon: editing ? 'check' : 'plus',
              disabled: !(draft.firstName.trim() || draft.lastName.trim()),
              onClick: submitContact
            }, editing ? t('common.save') : t('customers.addContact')),
            editing ? h(Button, { kind: 'ghost', onClick: () => { setEditing(null); setDraft(blankDraft()) } }, t('customers.contactCancel')) : null)),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('customers.assets')), h('span', { className: 'fc-spacer' }),
            h('span', { className: 'fc-status' }, assets.length ? String(assets.length) : '')),
          h('p', { className: 'fc-hint' }, t('customers.assetsHint')),
          assets.length
            ? h('table', { className: 'fc-table' },
              h('thead', null, h('tr', null,
                h('th', null, t('customers.assetName')),
                h('th', null, t('customers.assetSpec')),
                h('th', null, t('customers.assetCalls')),
                h('th', null, ''))),
              h('tbody', null, assets.map(asset => h('tr', { key: asset.id },
                h('td', null, assetEditing === asset.id
                  ? h(TextInput, {
                    value: assetDraft.name, autoFocus: true,
                    onChange: value => setAssetDraft(current => ({ ...current, name: value })),
                    onKeyDown: event => {
                      if (event.key === 'Enter') { event.preventDefault(); saveAsset(asset.id) }
                      if (event.key === 'Escape') setAssetEditing(null)
                    }
                  })
                  : h('b', { style: { fontWeight: 500 } }, asset.name)),
                h('td', null, [asset.make, asset.model, asset.serial].filter(Boolean).join(' / ')),
                h('td', null, asset.callCount
                  ? countOf(asset.callCount, t('calls.assetCall')) + (asset.lastService ? ', last ' + asset.lastService : '')
                  : '-'),
                h('td', null, h('span', { className: 'fc-inline', style: { justifyContent: 'flex-end' } },
                  assetEditing === asset.id
                    ? h(IconButton, { name: 'check', label: t('common.save'), onClick: () => saveAsset(asset.id) })
                    : h(IconButton, { name: 'pencil', label: t('common.rename'), onClick: () => startEditAsset(asset) }),
                  h(IconButton, { name: 'trash', label: t('common.delete'), onClick: () => setPending({ kind: 'asset', asset }) })))))))
            : h(EmptyState, {
              icon: 'wrench',
              title: t('customers.noAssetsTitle'),
              body: t('customers.noAssets'),
              action: h(Button, { icon: 'plus', onClick: () => document.getElementById('fc-asset-name')?.focus() }, t('customers.addAsset'))
            }),
          h('div', { className: 'fc-fields cols-4', style: { marginTop: '12px' } },
            h(Field, { label: t('customers.assetName') },
              h(TextInput, { id: 'fc-asset-name', value: assetDraft.name, onChange: value => setAssetDraft(current => ({ ...current, name: value })) })),
            h(Field, { label: t('customers.assetMake') },
              h(TextInput, { value: assetDraft.make, onChange: value => setAssetDraft(current => ({ ...current, make: value })) })),
            h(Field, { label: t('customers.assetModel') },
              h(TextInput, { value: assetDraft.model, onChange: value => setAssetDraft(current => ({ ...current, model: value })) })),
            h(Field, { label: t('customers.assetSerial') },
              h(TextInput, { value: assetDraft.serial, onChange: value => setAssetDraft(current => ({ ...current, serial: value })) }))),
          h('div', { className: 'fc-actions' },
            h(Button, {
              kind: 'primary', icon: 'plus', disabled: busy || !assetDraft.name.trim(),
              onClick: () => saveAsset(assetEditing)
            }, assetEditing ? t('common.save') : t('customers.addAsset')),
            assetEditing
              ? h(Button, { kind: 'ghost', onClick: () => { setAssetEditing(null); setAssetDraft(blankAsset()) } }, t('common.cancel'))
              : null)))
    }    /* ---------------------------------------------------------------- lists */

    function ListsView({ state, toast, revision, bump }) {
      const lookups = state?.lookups ?? {}
      const [adding, setAdding] = useState({})
      const [editing, setEditing] = useState(null)
      const [assetEdit, setAssetEdit] = useState(null)
      // Every asset, by customer: the place to fix a spelling that spread
      // across four calls, which is the usual reason a name needs changing.
      const allAssets = useLoader(() => api(ROUTES.assets), [revision])

      const saveAssetName = async asset => {
        const name = String(assetEdit?.name ?? '').trim()
        if (!name) return
        try {
          await api(ROUTES.assets, { method: 'POST', body: { action: 'update', id: asset.id, asset: { name } } })
          setAssetEdit(null)
          bump()
          toast.push({ title: t('common.saved') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const removeAssetRow = async asset => {
        try {
          await api(ROUTES.assets, { method: 'POST', body: { action: 'delete', id: asset.id } })
          bump()
          toast.push({ title: fill(t('common.deleted'), { id: asset.name }) })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('customers.assetDeleteBlocked'), description: caught.message })
        }
      }

      const post = async payload => {
        try {
          await api(ROUTES.lookups, { method: 'POST', body: payload })
          bump()
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        }
      }

      const domains = [
        ['service_type', t('lists.serviceType')],
        ['quote_type', t('lists.quoteType')],
        ['time_category', t('lists.timeCategory')],
        ['contact_role', t('lists.contactRole')]
      ]

      return h('div', null,
        h('h2', null, t('lists.title')),
        h('p', { className: 'fc-lede' }, t('lists.hint')),
        domains.map(([domain, label]) => h('div', { key: domain, className: 'fc-section' },
          h('header', null, h('h3', null, label), h('span', { className: 'fc-spacer' }),
            h('span', { className: 'fc-status' }, String((lookups[domain] ?? []).length))),
          h('div', { className: 'fc-chiprow' }, (lookups[domain] ?? []).map(entry =>
            editing?.domain === domain && editing?.value === entry.value
              ? h('span', { key: entry.value, className: 'fc-chipstatic' },
                h(TextInput, {
                  value: editing.to,
                  autoFocus: true,
                  onChange: value => setEditing(current => ({ ...current, to: value.toUpperCase() })),
                  onKeyDown: async event => {
                    if (event.key === 'Enter') {
                      await post({ action: 'rename', domain, value: entry.value, to: editing.to })
                      setEditing(null)
                    }
                    if (event.key === 'Escape') setEditing(null)
                  }
                }),
                h('button', {
                  type: 'button', title: t('common.save'),
                  onClick: async () => { await post({ action: 'rename', domain, value: entry.value, to: editing.to }); setEditing(null) }
                }, h(Icon, { name: 'check', size: 12 })),
                h('button', { type: 'button', title: t('common.cancel'), onClick: () => setEditing(null) }, h(Icon, { name: 'x', size: 12 })))
              : h('span', { key: entry.value, className: 'fc-chipstatic' },
                entry.label,
                entry.meta?.billable === false ? h('span', { className: 'fc-status' }, `· ${t('calls.nonBillable')}`) : null,
                h('button', {
                  type: 'button',
                  className: 'fc-icon',
                  style: { width: '16px', height: '16px' },
                  title: t('common.rename'),
                  onClick: () => setEditing({ domain, value: entry.value, to: entry.value })
                }, h(Icon, { name: 'pencil', size: 11 })),
                h('button', {
                  type: 'button', className: 'fc-icon', style: { width: '16px', height: '16px' },
                  title: t('common.delete'),
                  onClick: () => post({ action: 'delete', domain, value: entry.value })
                }, h(Icon, { name: 'x', size: 11 }))))),
          h('div', { className: 'fc-actions' },
            h(TextInput, {
              value: adding[domain] ?? '',
              placeholder: t('lists.add'),
              onChange: value => setAdding(current => ({ ...current, [domain]: value }))
            }),
            h(Button, {
              icon: 'plus',
              disabled: !(adding[domain] ?? '').trim(),
              onClick: async () => {
                await post({ domain, value: (adding[domain] ?? '').trim() })
                setAdding(current => ({ ...current, [domain]: '' }))
              }
            }, t('common.add')),
            domain === 'time_category'
              ? h(Button, { kind: 'ghost', onClick: () => post({ domain, value: 'New category', meta: { billable: false } }) }, t('common.add'))
              : null)),
        h('p', { className: 'fc-hint' }, t('lists.seeded')),

        h('div', { className: 'fc-section' },
          h('header', null, h('h3', null, t('lists.assets')), h('span', { className: 'fc-spacer' }),
            h('span', { className: 'fc-status' }, String((allAssets.value?.assets ?? []).length))),
          h('p', { className: 'fc-hint' }, t('lists.assetsHint')),
          (allAssets.value?.assets ?? []).length
            ? h('table', { className: 'fc-table' },
              h('thead', null, h('tr', null,
                h('th', null, t('customers.assetName')),
                h('th', null, t('customers.name')),
                h('th', null, t('customers.assetCalls')),
                h('th', null, ''))),
              h('tbody', null, (allAssets.value?.assets ?? []).map(asset => h('tr', { key: asset.id },
                h('td', null, assetEdit?.id === asset.id
                  ? h(TextInput, {
                    value: assetEdit.name, autoFocus: true,
                    onChange: value => setAssetEdit(current => ({ ...current, name: value })),
                    onKeyDown: event => {
                      if (event.key === 'Enter') { event.preventDefault(); saveAssetName(asset) }
                      if (event.key === 'Escape') setAssetEdit(null)
                    }
                  })
                  : h('b', { style: { fontWeight: 500 } }, asset.name)),
                h('td', null, asset.customer),
                h('td', null, asset.callCount ? countOf(asset.callCount, t('calls.assetCall')) : '-'),
                h('td', null, h('span', { className: 'fc-inline', style: { justifyContent: 'flex-end' } },
                  assetEdit?.id === asset.id
                    ? h(IconButton, { name: 'check', label: t('common.save'), onClick: () => saveAssetName(asset) })
                    : h(IconButton, { name: 'pencil', label: t('common.rename'), onClick: () => setAssetEdit({ id: asset.id, name: asset.name }) }),
                  h(IconButton, { name: 'trash', label: t('common.delete'), onClick: () => removeAssetRow(asset) })))))))
            : h('p', { className: 'fc-hint', style: { margin: 0 } }, t('lists.assetsEmpty')))))
    }

    /* ---------------------------------------------------------------- setup */

    function SetupView({ state, toast, revision, bump }) {
      const diagnostics = useLoader(() => api(ROUTES.diagnostics), [revision])
      const secret = useLoader(() => api(ROUTES.secret), [])
      const [form, setForm] = useState(null)
      const [busy, setBusy] = useState('')
      const [password, setPassword] = useState('')
      const [probe, setProbe] = useState(null)
      // Filled by a connection test: once the server has answered, three
      // free-text fields become choices. Null means "not asked yet", which is
      // different from "asked, nothing there".
      const [catalog, setCatalog] = useState(null)
      // The last exchange this page knows about: the state's copy on load, then
      // whatever the last press of "Sync now" answered.
      const [lastSync, setLastSync] = useState(null)
      // Both of these are detail: the dependency report you read once, and where
      // the files live. They start folded so the settings you came to change are
      // the first thing on the page.
      const [disc, setDisc] = useState(() => initialDisclosure(['dependencies', 'paths']))

      useEffect(() => {
        if (state?.settings && !form) setForm({ ...state.settings })
      }, [state, form])

      // While psql downloads, the dependency row carries the percentage. Ask
      // again every two seconds and stop by itself once the install settles.
      const install = diagnostics.value?.tools?.install
      useEffect(() => {
        if (install?.state !== 'running') return undefined
        const timer = setTimeout(bump, 2000)
        return () => clearTimeout(timer)
      }, [install?.state, install?.received, install?.stage, bump])

      // The provider list is fetched once; the model list again whenever the
      // provider changes, because a model belongs to exactly one provider.
      const providers = useLoader(() => api(ROUTES.options), [])
      const models = useLoader(
        () => api(`${ROUTES.options}?provider=${encodeURIComponent(form?.provider ?? '')}`),
        [form?.provider])

      const setValue = (key, value) => setForm(current => ({ ...current, [key]: value }))

      const saveSettings = async () => {
        setBusy('save')
        try {
          // The settings route takes the object itself, not a wrapper.
          const payload = await api(ROUTES.settings, { method: 'POST', body: form })
          bump()
          toast.push({ title: t('setup.saved') })
          if (payload?.settings) setForm({ ...payload.settings })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const act = async body => {
        setBusy(body.action)
        try {
          const payload = await api(ROUTES.action, { method: 'POST', body })
          toast.push({ title: payload.message ?? t('common.saved'), description: payload.detail ?? '' })
          bump()
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      // The exchange answers with its own report, so it gets its own handler
      // instead of the generic one: "0 records" is an answer, not a failure.
      const runSync = async (action = 'sync-now') => {
        setBusy(action)
        try {
          const payload = await api(ROUTES.action, { method: 'POST', body: { action, password } })
          // The route answers {ok, sync}; the row under the button wants the
          // report itself (counts, message, stamp).
          const report = payload.sync ?? payload
          setLastSync(report)
          toast.push({
            tone: report.ok ? 'ok' : 'error',
            title: report.ok ? t('setup.syncDone') : t('setup.syncFail'),
            description: report.message ?? ''
          })
          bump()
        } catch (caught) {
          setLastSync({ ok: false, message: caught.message })
          toast.push({ tone: 'error', title: t('setup.syncFail'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      // A native folder chooser lives in the Host, so the page asks the route
      // for it. Typing the path still works when no chooser exists.
      const browse = async key => {
        setBusy(`browse:${key}`)
        try {
          const payload = await api(ROUTES.browse, { method: 'POST', body: {} })
          if (payload?.path) setValue(key, payload.path)
        } catch (caught) {
          toast.push({ tone: 'error', title: t('setup.noPicker'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const testDatabase = async () => {
        setBusy('test-db')
        setProbe(null)
        try {
          const payload = await api(ROUTES.action, {
            method: 'POST', body: { action: 'test-database', settings: form, password }
          })
          setProbe({ ok: Boolean(payload.ok), message: payload.message, detail: payload.detail, target: payload.target })
          // Even a failed test can carry a list worth showing: "that database
          // is not there" arrives with the databases that are. A failure with
          // no list at all must not wipe the choices already on screen.
          if (payload.catalog) setCatalog(payload.catalog)
        } catch (caught) {
          setProbe({ ok: false, message: caught.message })
          setCatalog(null)
        } finally {
          setBusy('')
        }
      }

      const listDatabases = async () => {
        setBusy('list-db')
        setProbe(null)
        try {
          const payload = await api(ROUTES.action, {
            method: 'POST', body: { action: 'database-catalog', settings: form, password }
          })
          const names = payload.databases ?? []
          setCatalog(names.length || payload.servers?.length
            ? { databases: names, schemas: payload.schemas ?? [], servers: payload.servers ?? [] }
            : null)
          setProbe({
            ok: Boolean(payload.ok),
            message: payload.ok
              ? (names.length ? names.join(' · ') : t('setup.listDbEmpty'))
              : payload.message,
            detail: payload.ok && payload.schemas?.length ? `${payload.schemas.length} schema(s): ${payload.schemas.join(' · ')}` : ''
          })
        } catch (caught) {
          setProbe({ ok: false, message: caught.message })
          setCatalog(null)
        } finally {
          setBusy('')
        }
      }

      const savePassword = async () => {
        if (!password.trim()) return
        setBusy('secret')
        try {
          await api(ROUTES.secret, { method: 'POST', body: { value: password } })
          setPassword('')
          secret.setValue({ configured: true, writable: true })
          toast.push({ title: t('setup.passwordSaved') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const forgetPassword = async () => {
        setBusy('secret')
        try {
          await api(ROUTES.secret, { method: 'POST', body: { clear: true } })
          secret.setValue({ configured: false, writable: true })
          toast.push({ title: t('setup.passwordCleared') })
        } catch (caught) {
          toast.push({ tone: 'error', title: t('common.error'), description: caught.message })
        } finally {
          setBusy('')
        }
      }

      const optionsFor = field => {
        if (field.optionsFrom === 'providers') return providers.value?.providers ?? []
        if (field.optionsFrom === 'models') return models.value?.models ?? []
        return (field.options ?? []).map(option =>
          (option && typeof option === 'object'
            ? { value: option.value, label: option.label ?? titleWord(option.value) }
            : { value: option, label: titleWord(option) }))
      }

      // What the connected server said about itself. Each key maps to the one
      // field it can fill, and an empty list falls back to free text.
      const suggestionsFor = field => {
        if (!catalog) return null
        if (field.key === 'dbServer') return catalog.servers ?? []
        if (field.key === 'dbName') return catalog.databases ?? []
        if (field.key === 'dbSchema') return catalog.schemas ?? []
        return null
      }

      const control = field => {
        const value = form?.[field.key] ?? ''
        const suggestions = suggestionsFor(field)
        if (suggestions && suggestions.length) {
          return h(ComboInput, {
            id: `fc-sug-${field.key}`,
            value,
            options: suggestions,
            onChange: next => setValue(field.key, next)
          })
        }
        if (field.kind === 'textarea') {
          return h(TextArea, { value, rows: 3, onChange: next => setValue(field.key, next) })
        }
        if (field.kind === 'choice' && field.boolean) {
          return h(Select, {
            value: value ? 'yes' : 'no',
            options: field.options ?? [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }],
            onChange: next => setValue(field.key, next === 'yes')
          })
        }
        if (field.kind === 'choice') {
          return h(Select, {
            value,
            options: optionsFor(field),
            blank: field.allowBlank ? (field.blankLabel ?? '') : undefined,
            onChange: next => setValue(field.key, next)
          })
        }
        if (field.kind === 'number') {
          // A blank port must stay blank: Number('') is 0, and 0 is not a port.
          return h(TextInput, {
            value: value === '' || value === undefined ? '' : String(value),
            type: 'number',
            min: field.min,
            max: field.max,
            onChange: next => setValue(field.key, next === '' ? (field.nullable ? '' : value) : Number(next))
          })
        }
        return field.kind === 'path'
          ? h('div', { className: 'fc-inline' },
            h(TextInput, { value, onChange: next => setValue(field.key, next), placeholder: field.placeholder }),
            field.browse === false ? null : h(Button, {
              icon: 'folder',
              disabled: busy === `browse:${field.key}`,
              onClick: () => browse(field.key)
            }, t('setup.browse')))
          : h(TextInput, { value, onChange: next => setValue(field.key, next), placeholder: field.placeholder })
      }

      const titleFor = key => t(key)
      const fields = state?.settingsFields ?? []
      const groups = state?.settingGroups ?? []
      const sections = groups.length
        ? groups.map(group => ({ ...group, fields: fields.filter(field => field.group === group.id) }))
        : [{ id: 'all', label: titleFor('setup.settings'), hint: '', fields }]

      // The declared group order is the page order. The one thing moved is the
      // sync report, which belongs under the server it talks to.
      const ordered = (() => {
        const list = sections.filter(section => section.id !== 'sync')
        const sync = sections.find(section => section.id === 'sync')
        if (!sync) return list
        const at = list.findIndex(section => section.id === 'database')
        if (at < 0) return [...list, sync]
        list.splice(at + 1, 0, sync)
        return list
      })()

      // The form is a copy of the saved settings, so "unsaved" is simply "the
      // copy differs". Only the declared fields are compared: paths that the
      // Host normalises (a trailing slash, a ~ expansion) must not look edited.
      const dirty = Boolean(form && state?.settings && fields.some(field =>
        JSON.stringify(form[field.key] ?? null) !== JSON.stringify(state.settings[field.key] ?? null)))

      // Only offered in shared mode: a local database has no password, and a
      // password field that does nothing is worse than no field at all.
      const passwordRow = form?.dbMode === 'server'
        ? h('div', { className: 'fc-password' },
          h(Field, {
            label: t('setup.password'),
            hint: secret.value?.unsupported
              ? t('setup.passwordUnsupported')
              : secret.value?.configured ? t('setup.passwordSet') : t('setup.passwordHint')
          }, h(TextInput, {
            type: 'password',
            value: password,
            placeholder: secret.value?.configured ? '••••••••' : '',
            onChange: setPassword
          })),
          h('div', { className: 'fc-actions tight' },
            h(Button, {
              disabled: !password.trim() || busy === 'secret',
              onClick: savePassword
            }, t('setup.savePassword')),
            secret.value?.configured
              ? h(Button, { kind: 'ghost', disabled: busy === 'secret', onClick: forgetPassword }, t('setup.forgetPassword'))
              : null))
        : null

      const databaseRow = form?.dbMode === 'server'
        ? h('div', { className: 'fc-db' },
          catalog ? null : h('p', { className: 'fc-hint' }, t('setup.dbListHint')),
          h('div', { className: 'fc-actions tight' },
            h(Button, {
              kind: 'primary', icon: 'plug', disabled: busy === 'test-db', onClick: testDatabase
            }, t('setup.testDb')),
            h(Button, { icon: 'list', disabled: busy === 'list-db', onClick: listDatabases }, t('setup.listDb'))),
          probe
            ? h('div', { className: `fc-probe${probe.ok ? ' ok' : ' bad'}` },
              h('b', null, probe.ok ? t('setup.dbOk') : t('setup.dbFail')),
              probe.target ? h('span', { className: 'fc-status' }, `${probe.target.driver} · ${probe.target.server} · ${probe.target.database}`) : null,
              h('p', null, probe.message ?? ''),
              probe.detail ? h('span', { className: 'fc-status' }, probe.detail) : null,
              catalog?.databases?.length
                ? h('span', { className: 'fc-status' }, t('setup.dbLoaded')
                  .replace('{dbs}', String(catalog.databases.length))
                  .replace('{schemas}', String(catalog.schemas?.length ?? 0)))
                : null)
            : null)
        : null

      // The exchange is a button here as well as a timer: an operator who has
      // just saved a call should be able to push it without waiting.
      const syncRow = h('div', { className: 'fc-db' },
        h('p', { className: 'fc-hint' }, t('setup.syncPending')),
        h('div', { className: 'fc-actions tight' },
          h(Button, {
            icon: 'refresh',
            disabled: busy === 'sync-now' || form?.dbMode !== 'server',
            onClick: () => runSync()
          }, t('setup.syncNow')),
          h(Button, {
            kind: 'ghost',
            disabled: busy === 'sync-reset' || form?.dbMode !== 'server',
            onClick: () => runSync('sync-reset')
          }, t('setup.syncReset'))),
        h('p', { className: 'fc-hint' }, t('setup.syncResetHint')),
        (() => {
          const report = lastSync ?? state?.lastExchange
          if (!report) return h('p', { className: 'fc-hint' }, t('setup.syncNever'))
          return h('div', { className: `fc-probe${report.ok ? ' ok' : ' bad'}` },
            h('b', null, report.ok ? t('setup.syncDone') : t('setup.syncFail')),
            report.at ? h('span', { className: 'fc-status' }, new Date(report.at).toLocaleString()) : null,
            h('p', null, report.message ?? ''),
            report.skipped
              ? h('p', null, t('setup.syncSkipped').replace('{n}', String(report.skipped)))
              : null,
            (() => {
              // A row this computer recorded but the server never took cannot be
              // noticed from the exchange alone: the watermark has moved past it.
              if (!report.server || !state?.stats) return null
              const short = [['customers', state.stats.customers], ['calls', state.stats.calls], ['quotes', state.stats.quotes]]
                .filter(([key, local]) => Number(local) > Number(report.server[key] ?? 0))
                .map(([key, local]) => `${report.server[key] ?? 0} of ${local} ${key}`)
              return short.length ? h('p', null, t('setup.syncShort').replace('{list}', short.join(' · '))) : null
            })(),
            report.server
              ? h('span', { className: 'fc-status' }, t('setup.syncServer').replace('{list}',
                Object.entries(report.server).map(([key, value]) => `${value} ${key}`).join(' · ')))
              : null,
            report.ok
              ? h('span', { className: 'fc-status' }, t('setup.syncCount')
                .replace('{out}', String(report.pushed ?? 0))
                .replace('{in}', String(report.pulled ?? 0)))
              : null)
        })())

      const rows = diagnostics.value?.rows ?? []
      const ACTION_LABELS = {
        'pip-install': t('setup.install'),
        'install-dbclient': t('setup.installClient'),
        'pip-upgrade': t('setup.upgrade'),
        're-detect': t('setup.redetect'),
        'restore-templates': t('setup.restore'),
        'test-model': t('setup.testModel')
      }

      return h('div', null,
        h('h2', null, t('setup.title')),
        h('p', { className: 'fc-lede' }, t('setup.hint')),
        diagnostics.value?.features?.llm === false
          ? h(Banner, { title: t('setup.noModel'), children: t('setup.noModelBody') }) : null,
        h(Accordion, {
          id: 'dependencies',
          title: t('setup.dependencies'),
          summary: rows.length
            ? fill(t('setup.depsSummary'), { ok: String(rows.filter(row => row.state === 'ok').length), total: String(rows.length) })
            : null,
          tone: rows.length && rows.every(row => row.state === 'ok') ? 'fc-ok'
            : rows.some(row => row.state === 'missing' || row.state === 'broken') ? 'fc-error' : 'fc-idle',
          open: isOpen(disc, 'dependencies'),
          onToggle: id => setDisc(current => toggleDisclosure(current, id)),
          actions: h(Button, {
            kind: 'ghost', icon: 'refresh',
            onClick: event => { event.stopPropagation(); diagnostics.setValue(null); bump() }
          }, t('setup.diagnostics'))
        },
          diagnostics.loading ? h('p', { className: 'fc-status' }, t('setup.checking'))
            : rows.length ? h('table', { className: 'fc-table' },
              h('thead', null, h('tr', null,
                h('th', null, ''),
                h('th', null, ''),
                h('th', null, ''),
                h('th', null, ''))),
              h('tbody', null, rows.map(row => h('tr', { key: row.id },
                h('td', null, h('b', null, row.label)),
                h('td', null, h(Chip, { state: row.state })),
                h('td', { className: 'fc-status' }, row.detail ?? ''),
                h('td', null, row.action
                  ? h(Button, {
                    kind: 'ghost',
                    disabled: busy === row.action,
                    onClick: () => act({ action: row.action })
                  }, ACTION_LABELS[row.action] ?? row.action)
                  : null)))))
              : h('p', { className: 'fc-hint' }, t('common.empty'))),

        form ? ordered.map(section => h('div', { key: section.id, className: 'fc-section' },
          h('header', null, h('h3', null, section.label),
            section.hint ? h('span', { className: 'fc-status' }, section.hint) : null),
          h('div', { className: 'fc-fields' }, section.fields.map(field => h(Field, {
            key: field.key,
            label: field.label,
            hint: field.hint,
            wide: field.wide || field.kind === 'textarea' || field.kind === 'path'
          }, control(field)))),
          section.id === 'ai' ? modelNote(providers, models, t) : null,
          // The password comes before the buttons that need it: read top to
          // bottom, "Test connection" should be the last thing, not the first.
          section.id === 'database' && form?.dbMode === 'server' ? passwordRow : null,
          section.id === 'database' ? databaseRow : null,
          section.id === 'sync' ? syncRow : null)) : null,

        h('div', { className: `fc-savebar${dirty ? ' is-dirty' : ''}` },
          h(SaveState, { status: busy === 'save' ? 'saving' : dirty ? 'dirty' : '' }),
          h('span', { className: 'fc-spacer' }),
          h(Button, { kind: 'primary', disabled: busy === 'save' || !form || !dirty, onClick: saveSettings }, t('common.save'))),

        h(Accordion, {
          id: 'paths',
          title: t('setup.paths'),
          summary: state?.plugin?.version ?? null,
          tone: 'fc-idle',
          open: isOpen(disc, 'paths'),
          onToggle: id => setDisc(current => toggleDisclosure(current, id))
        },
          h('dl', { className: 'fc-kv' },
            h('dt', null, 'version'), h('dd', null, state?.plugin?.version ?? '—'),
            h('dt', null, 'data'), h('dd', { className: 'fc-mono' }, state?.settings?.dataDir ?? '—'),
            h('dt', null, 'output'), h('dd', { className: 'fc-mono' }, state?.settings?.outputDir ?? '—'),
            h('dt', null, 'templates'), h('dd', { className: 'fc-mono' }, state?.settings?.templateDir ?? '—')),
          h('div', { className: 'fc-actions' },
            h(Button, { icon: 'folder', onClick: () => act({ action: 'open-folder', launch: true, folder: 'output' }) }, t('setup.openFolder')))))
    }

    /** One quiet line under the model fields, only when the lists could not load. */
    function modelNote(providers, models, t) {
      const note = providers.value?.note || models.value?.note
      if (!note) return null
      return h('p', { className: 'fc-hint' }, note)
    }

    /* ------------------------------------------------------------- the page */

    const NAV = [
      ['home', 'nav.home', 'home'],
      ['calls', 'nav.calls', 'wrench'],
      ['quotes', 'nav.quotes', 'file'],
      ['customers', 'nav.customers', 'users'],
      ['lists', 'nav.lists', 'list'],
      ['setup', 'nav.setup', 'gear']
    ]

    function HubPage() {
      const [state, setState] = useState(null)
      const [failure, setFailure] = useState(null)
      const [tab, setTab] = useState('home')
      const [openId, setOpenId] = useState(null)
      const [revision, setRevision] = useState(0)
      // A header button that says New service call must open the form, not the
      // list: the list has its own button that already means create.
      const [createNew, setCreateNew] = useState(false)
      const toasts = useToasts()

      const bump = useCallback(() => setRevision(value => value + 1), [])

      const load = useCallback(async () => {
        try {
          const payload = await api(ROUTES.state)
          setState(payload)
          setFailure(null)
        } catch (caught) {
          setFailure(caught)
        }
      }, [])

      useEffect(() => { load() }, [load, revision])

      // The exchange timer runs on the Host, so a record another workstation
      // pushed only appears here when the page asks again. Twenty seconds is
      // quick enough to trust and slow enough to stay out of the way.
      useEffect(() => {
        const timer = setInterval(async () => {
          if (document.hidden) return
          try {
            const payload = await api(ROUTES.state)
            const before = JSON.stringify([state?.stats, state?.lastExchange?.at ?? ''])
            const after = JSON.stringify([payload.stats, payload.lastExchange?.at ?? ''])
            if (before !== after) setState(payload)
          } catch {
            // A poll that fails is not worth a banner; the next one will say.
          }
        }, 20_000)
        return () => clearInterval(timer)
      }, [state?.stats, state?.lastExchange?.at])

      const open = useCallback((nextTab, id = null, create = false) => {
        setTab(nextTab)
        setOpenId(id)
        setCreateNew(create)
      }, [])

      const counts = {
        calls: state?.stats?.calls ?? 0,
        quotes: state?.stats?.quotes ?? 0,
        customers: state?.stats?.customers ?? 0
      }

      const body = () => {
        if (failure) {
          return h('div', null,
            h(Banner, { title: t('error.title') }),
            h('p', { className: 'fc-hint' }, t('error.hint')),
            h('div', { className: 'fc-actions' }, h(Button, { kind: 'primary', onClick: load }, t('common.retry'))),
            h('p', { className: 'fc-mono' }, failure.message))
        }
        if (!state) return h('p', { className: 'fc-status' }, t('common.loading'))
        if (tab === 'calls') {
          return openId
            ? h(CallEditor, { id: openId, state, toast: toasts, back: () => open('calls'), open, bump })
            : h(CallsView, { state, toast: toasts, open, bump, revision, startCreating: createNew })
        }
        if (tab === 'quotes') {
          return openId
            ? h(QuoteEditor, { id: openId, state, toast: toasts, back: () => open('quotes'), bump })
            : h(QuotesView, { state, toast: toasts, open, bump, revision, startCreating: createNew })
        }
        if (tab === 'customers') return h(CustomersView, { state, toast: toasts, revision, bump })
        if (tab === 'lists') return h(ListsView, { state, toast: toasts, revision, bump })
        if (tab === 'setup') return h(SetupView, { state, toast: toasts, revision, bump })
        return h(HomeView, { state, open, onOpenRecord: (kind, id) => open(kind === 'call' ? 'calls' : 'quotes', id) })
      }

      return h('div', { className: 'fc-page' },
        h('style', null, CSS),
        h('header', { className: 'fc-top' },
          h(Mark, { size: 24 }),
          h('div', null,
            h('h1', null, 'FrommConnect'),
            h('p', null, t('page.subtitle'))),
          h('span', { className: 'fc-spacer' }),
          tab === 'home' ? h('div', { className: 'fc-actions tight' },
            h(Button, { kind: 'primary', icon: 'wrench', onClick: () => open('calls', null, true) }, t('home.newCall')),
            h(Button, { icon: 'plus', onClick: () => open('quotes', null, true) }, t('home.newQuote'))) : null),
        h('div', { className: 'fc-shell' },
          h('nav', { className: 'fc-nav', 'aria-label': t('nav') }, NAV.map(([key, label, icon]) =>
            h('button', {
              key,
              type: 'button',
              'aria-current': tab === key ? 'page' : undefined,
              onClick: () => open(key)
            },
              h(Icon, { name: icon, size: 15 }),
              h('span', null, t(label)),
              counts[key] !== undefined && counts[key] > 0 ? h('span', { className: 'fc-count' }, counts[key]) : null))),
          h('main', { className: 'fc-main' }, h(Boundary, { key: `${tab}:${openId ?? ''}` }, body()))),
        h(ToastHost, { toasts, close: toasts.close }))
    }

    /* ----------------------------------------------------------- registration */

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN }), 'frommconnect: dictionaries')
        const t = ctx.locale.bind(NS)

        // The slot options need `name` — the sidebar matches the registration to
        // the slot by it, and an entry without it is registered but never drawn.
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: 'frommconnect', order: 12, locale: NS, label: () => t('nav') },
          Mark
        ))

        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: 'frommconnect', locale: NS },
          HubPage
        ))
      }
    }
  }
})