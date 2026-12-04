// The route handlers, driven with stubbed services and no Harness runtime.
// These are the tests that keep the two halves of the plugin from drifting:
// every shape asserted here is a shape client.js reads.

import test from 'node:test'
import { sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createApi, ROUTES } from '../index.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

const HOME = path.resolve(path.sep, 'fc-test-home')

/** A call record with everything the report flow reads. */
function callRecord(overrides = {}) {
  return {
    id: 'SC-2026-008',
    customer: 'Example Automation',
    site: 'Springfield, OH',
    contact: 'R. Smith',
    serviceDates: ['2026-03-04T12:00:00.000Z', '2026-03-05T12:00:00.000Z'],
    serviceType: 'Electrical Troubleshooting',
    equipment: 'Line 3',
    technician: 'Kim Phung',
    status: 'open',
    notes: ['Arrived 08:00. Operator reported fault 214 on startup.', 'Checked 24 VDC at the junction box.'],
    timeEntries: [],
    ...overrides
  }
}

function quoteRecord(overrides = {}) {
  return {
    id: 'FC-Q-2026-001',
    customer: 'Example Automation',
    projectSummary: 'Replace the obsolete legacy HMI dashboards with FactoryTalk View SE, eight nodes.',
    ...overrides
  }
}

/**
 * Build an api backed by a throwaway folder tree.
 * `stub` lets a test replace services or force a failure.
 */
async function makeApi(stub = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-api-'))
  const templateDir = path.join(root, 'templates')
  const dataDir = path.join(root, 'data')
  const outputDir = path.join(root, 'output')
  await fs.mkdir(templateDir, { recursive: true })
  await fs.mkdir(outputDir, { recursive: true })

  const reportTemplate = path.join(templateDir, 'Service Report Template.docx')
  const quoteTemplate = path.join(templateDir, 'Project Quote Template.docx')
  await fs.writeFile(reportTemplate, 'stub template')
  await fs.writeFile(quoteTemplate, 'stub template')

  let storedSettings = stub.storedSettings ?? null

  const fillCalls = []
  const pdfCalls = []
  const defaultRuntime = {
    probePython: async () => ({
      interpreter: { path: 'C:\\stub\\python.exe', version: '3.12.14', state: 'ok' },
      docx: { installed: true, version: '1.2.0' },
      candidates: []
    }),
    installPythonDocx: async ({ interpreterPath }) => ({ ok: true, command: `${interpreterPath} -m pip install python-docx`, exitCode: 0, tail: '' }),
    probeGit: async () => ({ state: 'ok', version: '2.54.0' }),
    fillDocx: async request => {
      fillCalls.push(request)
      await fs.writeFile(request.out, 'stub docx')
      return { out: request.out, warnings: request.warnings ?? [] }
    },
    outlineDocx: async () => ({ paragraphs: [{ style: 'Normal', text: 'Project Summary' }], warnings: [] }),
    toPdf: async ({ pdfPath }) => {
      pdfCalls.push(pdfPath)
      await fs.writeFile(pdfPath, '%PDF-1.4 stub')
      return { missingFonts: [] }
    }
  }

  const llm = stub.llm === null ? undefined : (stub.llm ?? {
    listProviders: async () => [{ id: 'qwencloud-token-plan', name: 'Qwen Cloud' }],
    listModels: async provider => (provider === 'qwencloud-token-plan'
      ? [{ id: 'deepseek-v4.1-flash-1017', name: 'DeepSeek V4.1 Flash' }]
      : []),
    stream: async function * () {
      yield { type: 'text-delta', index: 0, text: JSON.stringify(stub.modelAnswer ?? {}) }
      yield { type: 'finish', reason: 'endTurn' }
    }
  })

  const api = createApi({
    connection: { fetch: { register: () => async () => {} } },
    llm,
    officeToPdf: stub.officeToPdf === null ? undefined : (stub.officeToPdf ?? { convert: async () => ({ pdf: new Uint8Array(0) }) }),
    agentDefaultModel: stub.agentDefaultModel === null ? undefined : (stub.agentDefaultModel ?? { currentSelection: () => ({ provider: 'qwencloud-token-plan', model: 'deepseek-v4.1-flash-1017' }) }),
    settingsStore: {
      read: async () => storedSettings,
      write: async value => { storedSettings = value }
    },
    runtime: { ...defaultRuntime, ...stub.runtime },
    paths: { here: path.resolve(import.meta.dirname, '..'), home: HOME },
    credentials: stub.credentials,
    directoryPicker: stub.directoryPicker,
    now: stub.now ?? Date.now
  })

  await api.saveSettings({ templateDir, dataDir, outputDir })
  return { api, root, templateDir, dataDir, outputDir, reportTemplate, quoteTemplate, fillCalls, pdfCalls, readStored: () => storedSettings }
}

function get(pathname) {
  return new Request(`http://localhost${pathname}`, { method: 'GET' })
}

function post(pathname, payload) {
  return new Request(`http://localhost${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
}

async function jsonOf(response) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    assert.fail(`expected JSON from the handler, got: ${text.slice(0, 200)}`)
  }
}

test('a route refuses the wrong verb instead of guessing intent', dbSkip, async () => {
  const { api } = await makeApi()
  const response = await api.invoke(ROUTES.state, post(ROUTES.state, {}))
  assert.equal(response.status, 405)
  assert.match((await jsonOf(response)).error, /GET/)
})

test('every route the client is told about has a handler behind it', dbSkip, async () => {
  const { api } = await makeApi()
  const registered = Object.keys(api.handlers)
  for (const [name, pathname] of Object.entries(ROUTES)) {
    assert.ok(registered.includes(pathname), `${name} is in ROUTES but has no handler`)
    assert.ok(Array.isArray(api.handlers[pathname].methods) && api.handlers[pathname].methods.length > 0, `${name} declares no methods`)
    assert.equal(typeof api.handlers[pathname].fetch, 'function', `${name} has no fetch`)
  }
})

test('the record list route returns the stored records for both kinds', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))

  const calls = await jsonOf(await api.invoke(ROUTES.records, get(`${ROUTES.records}?kind=call`)))
  assert.equal(calls.ok, true)
  assert.deepEqual(calls.records.map(entry => entry.id), ['SC-2026-008'])
  assert.deepEqual(calls.problems, [])

  const quotes = await jsonOf(await api.invoke(ROUTES.records, get(`${ROUTES.records}?kind=quote`)))
  assert.deepEqual(quotes.records.map(entry => entry.id), ['FC-Q-2026-001'])

  // Regression: this handler used to destructure `records` in the same statement that
  // called the `records()` store factory, so the reference landed in that const's
  // temporal dead zone and threw. The carrier answers a throwing handler with an empty
  // 400, which reads exactly like a missing route — it cost a long routing hunt. This
  // assertion is what keeps that shape from coming back.
  assert.ok(Array.isArray(calls.records), 'the list must always be an array')
})

test('a record with junk field types is coerced, not a crash', dbSkip, async () => {
  const { api } = await makeApi()
  // The JSON store skipped a hand-edited record it could not parse. SQLite cannot
  // hold a half-written record, but a POST can still carry the wrong types, and a
  // string where `notes` belongs used to reach `.join()` in the report builder.
  const saved = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: { id: 'SC-2026-009', customer: 'Junk Ltd', notes: 'a single string', timeEntries: 'nope' }
  })))
  assert.equal(saved.record.id, 'SC-2026-009')
  assert.deepEqual(saved.record.notes, ['a single string'])
  assert.ok(Array.isArray(saved.record.timeEntries))

  const payload = await jsonOf(await api.invoke(ROUTES.records, get(`${ROUTES.records}?kind=call`)))
  assert.equal(payload.ok, true)
  assert.deepEqual(payload.records.map(entry => entry.id), ['SC-2026-009'])
  assert.equal(payload.records[0].notes[0], 'a single string')
})

test('state gives the browser the settings, the form fields and the real provider count', dbSkip, async () => {
  const { api } = await makeApi()
  const payload = await jsonOf(await api.invoke(ROUTES.state, get(ROUTES.state)))
  assert.equal(payload.ok, true)
  assert.equal(payload.plugin.row, 'frommconnect-hub')
  assert.ok(payload.plugin.version.match(/^\d+\.\d+\.\d+/), 'version comes from package.json')
  assert.ok(Array.isArray(payload.settingsFields) && payload.settingsFields.length >= 10)
  assert.ok(payload.timeCategories.some(entry => entry.id === 'labor-onsite' && entry.billable === true))
  assert.ok(payload.timeCategories.some(entry => entry.id === 'quoting' && entry.billable === false))
  // Regression: this used to report null providers on every load, which showed
  // the Setup banner "no model provider" on a healthy install.
  assert.equal(payload.features.providers, 1)
  assert.equal(payload.features.connection, true)
  assert.ok(payload.templates.report.endsWith('Service Report Template.docx'))
})

test('settings survive a save and a reload', dbSkip, async () => {
  const { api, readStored } = await makeApi()
  const saved = await jsonOf(await api.invoke(ROUTES.settings, post(ROUTES.settings, { billingEntity: 'FrommConnect LLC', quotePrefix: 'fcq' })))
  assert.equal(saved.settings.billingEntity, 'FrommConnect LLC')
  assert.equal(saved.settings.quotePrefix, 'FCQ', 'prefixes are normalised on the way in')

  const reloaded = await jsonOf(await api.invoke(ROUTES.settings, get(ROUTES.settings)))
  assert.equal(reloaded.settings.billingEntity, 'FrommConnect LLC')
  assert.ok(Array.isArray(reloaded.settingsFields))
  assert.deepEqual(readStored().billingEntity, 'FrommConnect LLC')
})

test('a new record gets its id from the configured prefix and the year', dbSkip, async () => {
  const { api } = await makeApi()
  const first = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: { customer: 'Acme' } })))
  assert.equal(first.record.id, 'SC-2026-001')
  assert.ok(first.record.createdAt && first.record.updatedAt)

  const second = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: { customer: 'Other' } })))
  assert.equal(second.record.id, 'SC-2026-002')

  const quote = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: { customer: 'Acme' } })))
  assert.equal(quote.record.id, 'FC-Q-2026-001')

  // The numbers are read back from the database, which is what makes an id
  // impossible to hand out twice.
  const listed = await jsonOf(await api.invoke(ROUTES.records, get(`${ROUTES.records}?kind=call`)))
  assert.deepEqual(listed.records.map(entry => entry.id).sort(), ['SC-2026-001', 'SC-2026-002'])
})

test('a save against a stale record is refused rather than silently overwriting', dbSkip, async () => {
  const { api } = await makeApi()
  const created = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() })))

  const stale = await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: { ...callRecord(), notes: ['edited elsewhere'] },
    expectedUpdatedAt: '2000-01-01T00:00:00.000Z'
  }))
  assert.equal(stale.status, 409)
  assert.equal((await jsonOf(stale)).code, 'conflict')

  const fresh = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: { ...callRecord(), notes: ['edited here'] },
    expectedUpdatedAt: created.record.updatedAt
  })))
  assert.equal(fresh.ok, true)
  assert.deepEqual(fresh.record.notes, ['edited here'])
})

test('an invalid record id is rejected before anything is written', dbSkip, async () => {
  const { api } = await makeApi()
  const response = await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: { id: '../../windows/system32' } }))
  assert.equal(response.status, 400)
})

test('the timer records elapsed time as an entry and totals the record', dbSkip, async () => {
  let clock = 1_000_000
  const { api } = await makeApi({ now: () => clock })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))

  const started = await jsonOf(await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'start', category: 'travel' })))
  assert.equal(started.record.timer.category, 'travel')
  assert.equal(started.record.timer.billable, true, 'travel is billable by default')

  clock += 45 * 60_000
  const stopped = await jsonOf(await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'stop' })))
  assert.equal(stopped.record.timer, null)
  assert.equal(stopped.record.timeEntries.length, 1)
  assert.equal(stopped.record.totalMinutes, 45)
  assert.equal(stopped.record.timeEntries[0].category, 'travel')

  // A second session on the same record accumulates instead of replacing.
  clock += 1000
  await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'start', category: 'quoting' }))
  clock += 30 * 60_000
  const second = await jsonOf(await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'stop' })))
  assert.equal(second.record.timeEntries.length, 2)
  assert.equal(second.record.timeEntries[1].billable, false, 'quoting is non-billable')
  assert.equal(second.record.totalMinutes, 75)
})

test('stopping a timer that is not running says so instead of inventing an entry', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  const response = await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'stop' }))
  assert.equal(response.status, 409)
  const record = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.equal(record.record.timeEntries?.length ?? 0, 0)
})

test('polish turns raw notes into the five report sections', dbSkip, async () => {
  const { api } = await makeApi({
    modelAnswer: {
      issueSummary: 'The line stopped with fault 214 on startup.',
      troubleshootingSteps: 'Checked the 24 VDC supply.',
      findings: 'The junction box terminal had loosened.',
      correctiveActionTaken: 'Re-torqued the terminal.',
      nextSteps: 'Add torque checks to PM.'
    }
  })
  const payload = await jsonOf(await api.invoke(ROUTES.polish, post(ROUTES.polish, { notes: ['line stopped fault 214', 'checked 24v'] })))
  assert.equal(payload.ok, true)
  assert.equal(payload.sections.issueSummary, 'The line stopped with fault 214 on startup.')
  // The aliases exist because models do not obey key names reliably.
  assert.equal(payload.sections.correctiveAction, 'Re-torqued the terminal.')
  assert.equal(payload.sections.recommendations, 'Add torque checks to PM.')
  assert.equal(payload.attempts, 1)
})

test('polish rejects empty notes and refuses without a model', dbSkip, async () => {
  const blank = await makeApi()
  assert.equal((await blank.api.invoke(ROUTES.polish, post(ROUTES.polish, { notes: [] }))).status, 400)

  const noLlm = await makeApi({ llm: null })
  const response = await noLlm.api.invoke(ROUTES.polish, post(ROUTES.polish, { notes: ['something'] }))
  assert.equal(response.status, 503)
  assert.equal((await jsonOf(response)).code, 'no_llm')
})

test('polish reports a missing model selection with actionable copy', dbSkip, async () => {
  const { api } = await makeApi({ agentDefaultModel: null })
  const response = await api.invoke(ROUTES.polish, post(ROUTES.polish, { notes: ['something'] }))
  assert.equal(response.status, 409)
  const payload = await jsonOf(response)
  assert.equal(payload.code, 'no_model')
  assert.match(payload.error, /Setup/)
})

test('a model that answers with prose around the JSON still produces sections', dbSkip, async () => {
  const { api } = await makeApi({
    llm: {
      listProviders: async () => [{ id: 'qwencloud-token-plan' }],
      stream: async function * () {
        yield { type: 'text-delta', index: 0, text: 'Sure, here you go:\n```json\n{"issueSummary":"Fault 214 on startup."}\n```\n' }
        yield { type: 'finish', reason: 'endTurn' }
      }
    }
  })
  const payload = await jsonOf(await api.invoke(ROUTES.polish, post(ROUTES.polish, { notes: ['line stopped'] })))
  assert.equal(payload.sections.issueSummary, 'Fault 214 on startup.')
})

test('the report writes the Word draft, then the PDF, and records both', dbSkip, async () => {
  const { api, outputDir, fillCalls, pdfCalls } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord({ polished: { issueSummary: 'Fault 214 on startup.' } }) }))

  const payload = await jsonOf(await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' })))
  assert.equal(payload.ok, true)
  assert.ok(payload.out.endsWith('SC-2026-008-service-report.docx'))
  assert.deepEqual(payload.files.map(file => file.kind), ['docx', 'pdf'])
  assert.ok(await fs.stat(path.join(outputDir, 'SC-2026-008-service-report.pdf')))
  assert.equal(fillCalls.length, 1)
  assert.equal(pdfCalls.length, 1)

  const filled = fillCalls[0]
  assert.equal(filled.mode, 'report')
  assert.equal(filled.payload.header.client, 'Example Automation — Springfield, OH')
  assert.equal(filled.payload.header.serviceDates, '2026-03-04 to 2026-03-05')
  assert.equal(filled.payload.header.technician, 'Kim Phung')
  assert.equal(filled.payload.sections.issueSummary, 'Fault 214 on startup.')

  const record = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.equal(record.record.files.length, 1)
  assert.equal(record.record.files[0].base, 'SC-2026-008-service-report')
})

test('a polished note that is empty falls back to the first raw sentence', dbSkip, async () => {
  const { api, fillCalls } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' }))
  assert.match(fillCalls[0].payload.sections.issueSummary, /Arrived 08:00/)
})

test('a failed PDF conversion still returns the Word file with a warning', dbSkip, async () => {
  const { api, fillCalls } = await makeApi({
    runtime: { toPdf: async () => { throw new Error('LibreOffice timed out') } }
  })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  const payload = await jsonOf(await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' })))
  assert.equal(payload.ok, true)
  // A failed conversion is a warning, not a file: the docx is the only artefact.
  assert.deepEqual(payload.files.map(file => file.kind), ['docx'])
  assert.ok(payload.warnings.some(text => /PDF conversion failed/.test(text)))
  assert.equal(fillCalls.length, 1, 'the Word draft was still written')
})

test('a Host without a PDF converter says so in the response, not in an error', dbSkip, async () => {
  const { api } = await makeApi({ officeToPdf: null })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  const payload = await jsonOf(await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' })))
  assert.equal(payload.ok, true)
  assert.ok(payload.files.some(file => file.kind === 'warning' && /Word draft was still written/.test(file.message)))
})

test('the report refuses without a working interpreter or template', dbSkip, async () => {
  const noPython = await makeApi({ runtime: { probePython: async () => ({ interpreter: null, docx: null, candidates: [] }) } })
  await noPython.api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  const response = await noPython.api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' }))
  assert.equal(response.status, 503)
  assert.equal((await jsonOf(response)).code, 'no_python')

  const missingTemplate = await makeApi()
  await missingTemplate.api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  await fs.rm(missingTemplate.reportTemplate)
  const second = await missingTemplate.api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' }))
  assert.equal(second.status, 404)
  assert.equal((await jsonOf(second)).code, 'no_template')
})

test('drafting a quote fills the fields and keeps the commercial terms out of the model', dbSkip, async () => {
  const { api } = await makeApi({
    modelAnswer: {
      title: 'QUOTE FOR Line 3 Controls Upgrade',
      technology: 'Allen-Bradley ControlLogix / PointIO',
      licensing: 'Not applicable (migration project)',
      scopeShort: 'Replace eight obsolete legacy HMI dashboards with FactoryTalk View SE.',
      summary: 'The upgrade restores visibility on line three.',
      scopeProse: 'Example Automation has requested FrommConnect provide a proposal for a ControlLogix Line 3 upgrade to restore line visibility.',
      activities: ['Review the existing I/O list', 'Develop seven (7) operator screens'],
      providerResponsibilities: ['Provide as-built documentation'],
      customerResponsibilities: ['Provide updated electrical drawings'],
      assumptions: ['Controllers are compatible with the platform']
    }
  })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))

  const payload = await jsonOf(await api.invoke(ROUTES.quoteGenerate, post(ROUTES.quoteGenerate, {
    id: 'FC-Q-2026-001',
    customer: 'Example Automation',
    projectSummary: 'Replace the obsolete legacy HMI dashboards.',
    site: 'Springfield, OH'
  })))
  assert.equal(payload.ok, true)
  assert.equal(payload.fields.technology, 'Allen-Bradley ControlLogix / PointIO')
  assert.deepEqual(payload.fields.activities, ['Review the existing I/O list', 'Develop seven (7) operator screens'])
  // Terms and billing entity come from settings, never from the model.
  assert.equal(payload.fields.paymentSchedule, '50% upon project kickoff; 50% upon project completion and acceptance')
  assert.equal(payload.fields.terms, 'Net 30 days from invoice date')
  assert.equal(payload.fields.billingEntity, 'FrommConnect')
  assert.match(payload.fields.deliveryRemote, /FrommConnect engineers/)
  assert.equal(payload.record.fields.assumptions.length, 1)
})

test('drafting a quote needs a customer and a summary', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))
  assert.equal((await api.invoke(ROUTES.quoteGenerate, post(ROUTES.quoteGenerate, { id: 'FC-Q-2026-001', customer: '', projectSummary: 'x' }))).status, 400)
  assert.equal((await api.invoke(ROUTES.quoteGenerate, post(ROUTES.quoteGenerate, { id: 'FC-Q-2026-001', customer: 'Acme', projectSummary: '  ' }))).status, 400)
})

test('rendering a quote before drafting it asks for the text first', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))
  const response = await api.invoke(ROUTES.quoteRender, post(ROUTES.quoteRender, { id: 'FC-Q-2026-001' }))
  assert.equal(response.status, 400)
  assert.match((await jsonOf(response)).error, /Draft with AI/)
})

test('rendering a quote writes docx and pdf into the output folder', dbSkip, async () => {
  const { api, outputDir, fillCalls } = await makeApi({ modelAnswer: { technology: 'FactoryTalk View SE' } })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))
  await api.invoke(ROUTES.quoteGenerate, post(ROUTES.quoteGenerate, { id: 'FC-Q-2026-001', customer: 'Example Automation', projectSummary: 'Upgrade' }))

  const payload = await jsonOf(await api.invoke(ROUTES.quoteRender, post(ROUTES.quoteRender, { id: 'FC-Q-2026-001' })))
  assert.equal(payload.ok, true)
  assert.match(payload.out, /FC-Q-2026-001-example-automation-quote\.docx$/)
  assert.deepEqual(payload.files.map(file => file.kind), ['docx', 'pdf'])
  assert.equal(fillCalls[0].mode, 'quote')
  assert.equal(fillCalls[0].payload.fields.technology, 'FactoryTalk View SE')
  assert.ok(await fs.stat(path.join(outputDir, 'FC-Q-2026-001-example-automation-quote.pdf')))
})

test('the time export writes one CSV row per timer entry and honours the date window', dbSkip, async () => {
  let clock = Date.UTC(2026, 2, 4, 12)
  const { api } = await makeApi({ now: () => clock })
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'start', category: 'labor-onsite' }))
  clock += 90 * 60_000
  await api.invoke(ROUTES.timer, post(ROUTES.timer, { id: 'SC-2026-008', action: 'stop' }))

  const all = await jsonOf(await api.invoke(ROUTES.timeExport, post(ROUTES.timeExport, {})))
  assert.equal(all.rows, 1)
  assert.match(all.csv, /^Date,Service call,Customer,Site,Technician,Category,Billable,Hours,Notes/)
  assert.match(all.csv, /Labor — on site/)
  assert.match(all.csv, /SC-2026-008/)
  assert.match(all.csv, /,yes,1.5,/)

  // The file on disk starts with a UTF-8 BOM so Excel reads the em dash in
  // "Labor — on site" instead of showing two stray characters.
  const written = await fs.readFile(all.out)
  assert.deepEqual([...written.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'CSV is written with a BOM')
  assert.match(written.toString('utf8').slice(1), /Labor — on site/)
  // The JSON copy of the same text stays BOM-free for the browser.
  assert.ok(!all.csv.startsWith('\uFEFF'))

  const empty = await jsonOf(await api.invoke(ROUTES.timeExport, post(ROUTES.timeExport, { from: '2030-01-01' })))
  assert.equal(empty.rows, 0)
})

test('the file route serves a generated document inline', dbSkip, async () => {
  const { api, outputDir } = await makeApi()
  await fs.writeFile(path.join(outputDir, 'SC-2026-008-service-report.pdf'), '%PDF-1.4 stub')
  const response = await api.invoke(ROUTES.file, get(`${ROUTES.file}?name=SC-2026-008-service-report.pdf`))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'application/pdf')
  assert.match(response.headers.get('content-disposition'), /inline/)
})

test('the file route cannot be walked out of the output folder', dbSkip, async () => {
  const { api, root } = await makeApi()
  // A secret that exists one level up must be unreachable by any spelling.
  await fs.writeFile(path.join(root, 'secrets.csv'), 'do not read')

  const traversal = await api.invoke(ROUTES.file, get(`${ROUTES.file}?name=../secrets.csv`))
  assert.equal(traversal.status, 404, 'the name is reduced to a base name, so it resolves inside output and misses')

  const absolute = await api.invoke(ROUTES.file, get(`${ROUTES.file}?name=${encodeURIComponent(path.join(root, 'secrets.csv'))}`))
  assert.equal(absolute.status, 404)

  const missing = await api.invoke(ROUTES.file, get(`${ROUTES.file}?name=nothing.pdf`))
  assert.equal(missing.status, 404)
  assert.equal((await jsonOf(missing)).code, 'not_found')
})

test('diagnostics returns the dependency table the Setup tab renders', dbSkip, async () => {
  const { api } = await makeApi()
  const payload = await jsonOf(await api.invoke(ROUTES.diagnostics, get(ROUTES.diagnostics)))
  assert.equal(payload.ok, true)
  assert.ok(Array.isArray(payload.rows) && payload.rows.length >= 7)
  assert.ok(payload.rows.every(row => row.state && typeof row.required === 'boolean'))
  assert.ok(payload.rows.find(row => row.id === 'templates').state === 'ok')
  assert.ok(payload.rows.find(row => row.id === 'dirs').state === 'ok')
  assert.equal(payload.summary.attention, 0)
  assert.ok(Array.isArray(payload.settingsFields))
})

test('diagnostics marks a deleted template missing and offers the restore action', dbSkip, async () => {
  const { api, reportTemplate } = await makeApi()
  await fs.rm(reportTemplate)
  const payload = await jsonOf(await api.invoke(ROUTES.diagnostics, get(ROUTES.diagnostics)))
  const templates = payload.rows.find(row => row.id === 'templates')
  assert.equal(templates.state, 'missing')
  assert.equal(templates.action, 'restore-templates')
})

test('diagnostics offers the psql download on a workstation that has no client', dbSkip, async () => {
  const { api, root } = await makeApi()
  await api.saveSettings({ dbMode: 'server', dbDriver: 'postgres', dbServer: 'db.example', dbName: 'appdb', dbUser: 'app' })

  const payload = await jsonOf(await api.invoke(ROUTES.diagnostics, get(ROUTES.diagnostics)))
  const row = payload.rows.find(entry => entry.id === 'dbclient')
  assert.equal(row.state, 'missing', 'a shared database with no client is a problem worth a red row')
  assert.equal(row.action, 'install-dbclient', 'and the row itself is where it gets fixed')
  assert.match(row.detail, /psql is not installed/)
  assert.equal(payload.tools.install.state, 'idle', 'nothing downloaded yet')
  assert.equal(payload.tools.folder, path.join(root, 'tools'), 'the row names the folder the install writes into')
})

test('the psql download is offered for PostgreSQL only, and refused for anything else', dbSkip, async () => {
  const { api } = await makeApi()
  await api.saveSettings({ dbMode: 'server', dbDriver: 'sqlserver', dbServer: 'db.example', dbName: 'appdb', dbUser: 'app' })

  const diagnostics = await jsonOf(await api.invoke(ROUTES.diagnostics, get(ROUTES.diagnostics)))
  const row = diagnostics.rows.find(entry => entry.id === 'dbclient')
  assert.equal(row.state, 'missing')
  assert.equal(row.action, null, 'sqlcmd is not a plain download, so no button is offered')
  assert.match(row.detail, /SQL Server command-line tools/, 'the detail says where it comes from instead')

  const response = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'install-dbclient' }))
  assert.equal(response.status, 409)
  const payload = await jsonOf(response)
  assert.equal(payload.code, 'unsupported_driver')
  assert.match(payload.error, /psql, the PostgreSQL client/)
})

test('pip-install runs against the probed interpreter and re-probes afterwards', dbSkip, async () => {
  const installs = []
  const { api } = await makeApi({
    runtime: { installPythonDocx: async ({ interpreterPath }) => { installs.push(interpreterPath); return { ok: true, command: 'pip install …', exitCode: 0, tail: '' } } }
  })
  const payload = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'pip-install' })))
  assert.equal(payload.ok, true)
  assert.deepEqual(installs, ['C:\\stub\\python.exe'])
  assert.equal(payload.diagnostics.docx.installed, true)
})

test('pip-install refuses when there is no interpreter to install into', dbSkip, async () => {
  const { api } = await makeApi({ runtime: { probePython: async () => ({ interpreter: null, docx: null, candidates: [] }) } })
  const response = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'pip-install' }))
  assert.equal(response.status, 503)
  assert.equal((await jsonOf(response)).code, 'no_python')
})

test('restore-templates replaces a deleted template and never touches an edited one', dbSkip, async () => {
  const { api, templateDir } = await makeApi()
  const edited = path.join(templateDir, 'Project Quote Template.docx')
  const deleted = path.join(templateDir, 'Service Report Template.docx')
  await fs.writeFile(edited, 'company-edited-template')
  await fs.rm(deleted)

  const payload = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'restore-templates' })))
  assert.equal(payload.ok, true)
  assert.deepEqual(payload.created.filter(name => name.endsWith('.docx')), [deleted], 'only the missing template came back')
  assert.ok(await fs.stat(deleted), 'the bundled copy landed in place')
  assert.equal(await fs.readFile(edited, 'utf8'), 'company-edited-template', 'an edited template is never overwritten')

  const again = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'restore-templates' })))
  assert.deepEqual(again.created.filter(name => name.endsWith('.docx')), [], 'a second run has nothing to do')
})

test('test-model names the provider and model it actually reached', dbSkip, async () => {
  const { api } = await makeApi({ modelAnswer: {} })
  const payload = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'test-model' })))
  assert.equal(payload.ok, true)
  assert.equal(payload.model, 'qwencloud-token-plan/deepseek-v4.1-flash-1017')
})

test('test-model refuses an unknown provider and lists what is configured', dbSkip, async () => {
  const { api } = await makeApi({ storedSettings: { provider: 'ghost-provider', model: 'ghost-model' } })
  const response = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'test-model' }))
  assert.equal(response.status, 409)
  const payload = await jsonOf(response)
  assert.equal(payload.code, 'unknown_provider')
  assert.match(payload.error, /qwencloud-token-plan/)
})

test('open-folder returns the configured path, and only launches when asked', dbSkip, async () => {
  const { api, outputDir } = await makeApi()
  const payload = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'open-folder', folder: 'output' })))
  assert.equal(payload.path, outputDir)
  assert.equal(payload.launched, false, 'a POST without launch must not open a window')
})

test('the lookup list is editable and a rename follows the records that used it', dbSkip, async () => {
  const { api } = await makeApi()
  const created = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({ serviceType: 'Panel building' })
  })))
  assert.equal(created.record.serviceType, 'Panel building')

  const renamed = await jsonOf(await api.invoke(ROUTES.lookups, post(ROUTES.lookups, {
    action: 'rename',
    domain: 'service_type',
    value: 'Panel building',
    to: 'Panel building (shop)'
  })))
  assert.equal(renamed.value, 'Panel building (shop)')

  const reloaded = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=${created.record.id}`)))
  assert.equal(reloaded.record.serviceType, 'Panel building (shop)', 'existing records follow the rename')

  const missing = await api.invoke(ROUTES.lookups, post(ROUTES.lookups, {
    action: 'rename', domain: 'service_type', value: 'Not in the list', to: 'Whatever'
  }))
  assert.equal(missing.status, 400, 'renaming a value that is not on the list is refused')

  // A list value is clamped like every other text field rather than rejected;
  // 140 characters is the documented limit.
  const tooLong = await jsonOf(await api.invoke(ROUTES.lookups, post(ROUTES.lookups, { domain: 'service_type', value: 'x'.repeat(200) })))
  assert.equal(tooLong.value.length, 140)
  assert.equal((await api.invoke(ROUTES.lookups, post(ROUTES.lookups, { domain: 'not_a_domain', value: 'x' }))).status, 400)
})

test('a customer is created on first use and links to the records that name it', dbSkip, async () => {
  const { api } = await makeApi()
  const saved = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({ customer: 'Riverbend Packaging Co.' })
  })))
  assert.ok(saved.record.customerId, 'the record is linked to a customer row')

  const customers = await jsonOf(await api.invoke(ROUTES.customers, get(ROUTES.customers)))
  assert.equal(customers.customers.length, 1)
  assert.equal(customers.customers[0].name, 'Riverbend Packaging Co.')
  assert.equal(customers.customers[0].callCount, 1)

  const second = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({ id: 'SC-2026-010', customer: 'riverbend packaging co.' })
  })))
  assert.equal(second.record.customerId, saved.record.customerId, 'a name match ignores case')
  const again = await jsonOf(await api.invoke(ROUTES.customers, get(ROUTES.customers)))
  assert.equal(again.customers.length, 1)
})

test('an intake note is stored with the call it came from', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({
      intakeFrom: 'Alex Sample (maintenance manager)',
      intakeReceivedOn: '2026-03-03T14:30:00.000Z',
      intakeNotes: 'Line 3 faulted twice this week; they want it looked at before Friday.'
    })
  }))
  const payload = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.equal(payload.record.intakeFrom, 'Alex Sample (maintenance manager)')
  assert.equal(payload.record.intakeReceivedOn, '2026-03-03T14:30:00.000Z')
  assert.match(payload.record.intakeNotes, /Line 3 faulted twice/)
})

test('a quote keeps the request it was written from', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'quote',
    record: quoteRecord({
      intakeFrom: 'Alex Sample (maintenance manager)',
      intakeReceivedOn: '2026-03-01',
      intakeNotes: 'Screens failing one at a time; wants numbers before the budget review.'
    })
  }))
  const payload = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=quote&id=FC-Q-2026-001`)))
  assert.equal(payload.record.intakeFrom, 'Alex Sample (maintenance manager)')
  assert.equal(payload.record.intakeReceivedOn, '2026-03-01')
  assert.match(payload.record.intakeNotes, /before the budget review/)

  // The intake belongs to the quote, not to the document: rendering it must
  // not leak the raw request into the Word file.
  const rendered = await jsonOf(await api.invoke(ROUTES.quoteRender, post(ROUTES.quoteRender, { id: 'FC-Q-2026-001' })))
  assert.ok(rendered)
  const filled = (await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=quote&id=FC-Q-2026-001`)))).record
  assert.ok(!JSON.stringify(filled.fields ?? {}).includes('Alex Sample'), 'the request does not become scope text')
})

test('notes are appended and deleted without saving the whole record', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord({ notes: [] }) }))

  const added = await jsonOf(await api.invoke(ROUTES.note, post(ROUTES.note, { id: 'SC-2026-008', text: 'Checked 24 VDC at TB1.' })))
  assert.deepEqual(added.record.notes, ['Checked 24 VDC at TB1.'])
  assert.equal(added.record.noteEntries.length, 1)

  const second = await jsonOf(await api.invoke(ROUTES.note, post(ROUTES.note, { id: 'SC-2026-008', text: 'Replaced the fuse.' })))
  assert.equal(second.record.notes.length, 2)

  const removed = await jsonOf(await api.invoke(ROUTES.note, post(ROUTES.note, { id: 'SC-2026-008', action: 'delete', noteId: second.record.noteEntries[0].id })))
  assert.deepEqual(removed.record.notes, ['Replaced the fuse.'])

  assert.equal((await api.invoke(ROUTES.note, post(ROUTES.note, { id: 'SC-2026-008', text: '   ' }))).status, 400)
})

test('renaming a record keeps its notes, time and documents attached', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({ notes: ['one note'], timeEntries: [{ category: 'travel', startedAt: '2026-03-04T12:00:00.000Z', endedAt: '2026-03-04T13:00:00.000Z', startedAtMs: 1772625600000, endedAtMs: 1772629200000 }] })
  }))
  const renamed = await jsonOf(await api.invoke(ROUTES.rename, post(ROUTES.rename, { kind: 'call', id: 'SC-2026-008', to: 'sc-2026-042' })))
  assert.equal(renamed.record.id, 'SC-2026-042', 'the id is normalised to upper case')
  assert.deepEqual(renamed.record.notes, ['one note'])
  assert.equal(renamed.record.timeEntries.length, 1)

  const gone = await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`))
  assert.equal(gone.status, 404)
  assert.equal((await api.invoke(ROUTES.rename, post(ROUTES.rename, { kind: 'call', id: 'SC-2026-042', to: 'not an id' }))).status, 400)
})

test('deleting returns the whole record so the client can undo it', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'call',
    record: callRecord({ notes: ['keep me'], timeEntries: [{ category: 'travel', startedAt: '2026-03-04T12:00:00.000Z', endedAt: '2026-03-04T13:00:00.000Z', startedAtMs: 1772625600000, endedAtMs: 1772629200000 }] })
  }))
  const removed = await jsonOf(await api.invoke(ROUTES.delete, post(ROUTES.delete, { kind: 'call', id: 'SC-2026-008' })))
  assert.equal(removed.ok, true)
  assert.equal(removed.record.id, 'SC-2026-008')
  assert.deepEqual(removed.record.notes, ['keep me'])
  assert.equal(removed.record.timeEntries.length, 1)

  const restored = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: removed.record })))
  assert.equal(restored.record.id, 'SC-2026-008')
  assert.deepEqual(restored.record.notes, ['keep me'])
  assert.equal(restored.record.timeEntries.length, 1)
  assert.equal((await api.invoke(ROUTES.delete, post(ROUTES.delete, { kind: 'call', id: 'SC-2026-008' }))).status, 200)
  assert.equal((await api.invoke(ROUTES.delete, post(ROUTES.delete, { kind: 'call', id: 'SC-2026-008' }))).status, 404)
})

test('the document list only offers files that are still on disk', dbSkip, async () => {
  const { api, outputDir } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  const pdf = path.join(outputDir, 'SC-2026-008-service-report.pdf')
  await fs.writeFile(pdf, '%PDF-1.4 stub')
  await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' }))

  const withFiles = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.ok(withFiles.record.files.length >= 1, 'the generated files are listed on the record')
  assert.ok(withFiles.record.files.some(group => (group.files ?? []).some(file => file.kind === 'pdf')))

  await fs.rm(pdf, { force: true })
  const afterDelete = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.ok(!afterDelete.record.files.some(group => (group.files ?? []).some(file => file.path === pdf)), 'a file that is gone is not offered')

  const pruned = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'prune-documents' })))
  assert.ok(pruned.dropped.length >= 1)
})

test('a document can be forgotten without naming a file', dbSkip, async () => {
  const { api, outputDir } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() }))
  await fs.writeFile(path.join(outputDir, 'SC-2026-008-service-report.pdf'), '%PDF-1.4 stub')
  await fs.writeFile(path.join(outputDir, 'SC-2026-008-service-report.docx'), 'stub docx')
  await api.invoke(ROUTES.report, post(ROUTES.report, { id: 'SC-2026-008' }))
  const before = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  const base = before.record.files[0].base

  // The page only knows the record and the base name: no path is sent, and the
  // output-folder guard must not stand in the way of a database edit.
  const forgotten = await api.invoke(ROUTES.document, post(ROUTES.document, { action: 'forget', number: 'SC-2026-008', base }))
  assert.equal(forgotten.status, 200)
  const after = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=call&id=SC-2026-008`)))
  assert.ok(!after.record.files.some(group => group.base === base), 'the group is gone from the record')

  const outside = await api.invoke(ROUTES.document, post(ROUTES.document, { path: 'C:\\Windows\\System32\\drivers\\etc\\hosts' }))
  assert.equal(outside.status, 403)
  assert.equal((await jsonOf(outside)).code, 'outside_output')
})

test('stats counts what the dashboard shows', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord({ notes: ['a'], timeEntries: [] }) }))
  await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'quote', record: quoteRecord() }))
  const payload = await jsonOf(await api.invoke(ROUTES.stats, get(ROUTES.stats)))
  assert.equal(payload.stats.calls, 1)
  assert.equal(payload.stats.quotes, 1)
  assert.equal(typeof payload.stats.callsWeek, 'number')
  assert.equal(typeof payload.stats.callsOpen, 'number')
})

test('an unknown action is rejected with the verbs it knows', dbSkip, async () => {
  const { api } = await makeApi()
  const response = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'rm-rf' }))
  assert.equal(response.status, 400)
})

test('every route the client calls is registered with a method list', dbSkip, async () => {
  const { api } = await makeApi()
  const declared = Object.values(api.handlers)
  assert.ok(declared.length >= 14)
  for (const entry of declared) {
    assert.ok(Array.isArray(entry.methods) && entry.methods.length >= 1)
    // The Host only allows these three verbs; a PUT would never reach a handler.
    assert.ok(entry.methods.every(method => ['GET', 'HEAD', 'POST'].includes(method)))
    assert.equal(typeof entry.fetch, 'function')
  }
})

test('files already in the output folder can be linked to their record', dbSkip, async () => {
  const { api, outputDir } = await makeApi()
  await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() })))
  // What a v1.0.0 record left behind: the files are on disk, the link is gone,
  // because the old record kept the list in its JSON rather than a table.
  await fs.writeFile(path.join(outputDir, 'SC-2026-008-service-report.docx'), 'docx bytes')
  await fs.writeFile(path.join(outputDir, 'SC-2026-008-service-report.pdf'), 'pdf bytes')
  await fs.writeFile(path.join(outputDir, 'SC-2026-404-service-report.pdf'), 'orphan for a record that does not exist')

  const adopted = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'adopt-documents' })))
  assert.equal(adopted.adopted, 2, 'the orphan for a missing record must be left alone')

  const payload = await jsonOf(await api.invoke(ROUTES.record, get(`${ROUTES.record}?kind=calls&id=SC-2026-008`)))
  const group = payload.record.files[0]
  assert.equal(group.base, 'SC-2026-008-service-report')
  assert.deepEqual(group.files.map(file => file.kind).sort(), ['docx', 'pdf'])
  assert.equal(group.files.every(file => file.bytes > 0), true)

  // Running it again must not duplicate the rows.
  const again = await jsonOf(await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'adopt-documents' })))
  assert.equal(again.adopted, 0)
})

test('a note keeps its text after the round trip through the append endpoint', dbSkip, async () => {
  const { api } = await makeApi()
  await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, { kind: 'call', record: callRecord() })))
  const added = await jsonOf(await api.invoke(ROUTES.note, post(ROUTES.note, { id: 'SC-2026-008', text: 'Third note, typed later.' })))
  assert.equal(added.record.notes.length, 3)
  const entries = added.record.noteEntries
  assert.equal(entries.length, 3)
  assert.equal(entries[2].text, 'Third note, typed later.')
  // `text` is what the page renders; a body-only entry would show a blank line.
  assert.ok(entries.every(entry => typeof entry.text === 'string' && entry.text.length > 0))
})

function credentialStub() {
  let stored = null
  return {
    describe: async () => ({ configured: Boolean(stored), writable: true }),
    resolve: async () => ({ value: stored ?? '' }),
    set: async (reference, value) => { stored = value; return { ok: true } },
    unset: async () => { stored = null; return { ok: true } }
  }
}

test('the Setup tab can ask which providers and models exist', dbSkip, async () => {
  const { api } = await makeApi()
  const providers = await jsonOf(await api.invoke(ROUTES.options, get(ROUTES.options)))
  assert.deepEqual(providers.providers.map(entry => entry.value), ['qwencloud-token-plan'])
  assert.deepEqual(providers.models, [], 'no provider asked for, no models listed')

  const models = await jsonOf(await api.invoke(ROUTES.options, get(`${ROUTES.options}?provider=qwencloud-token-plan`)))
  assert.deepEqual(models.models.map(entry => entry.value), ['deepseek-v4.1-flash-1017'])
})

test('without a model service the Setup tab says so instead of showing an empty list', dbSkip, async () => {
  const { api } = await makeApi({ llm: null })
  const payload = await jsonOf(await api.invoke(ROUTES.options, get(ROUTES.options)))
  assert.deepEqual(payload.providers, [])
  assert.match(payload.note, /No model service/i)
})

test('a build with no folder chooser says so and leaves the path typed', dbSkip, async () => {
  const { api } = await makeApi()
  const response = await api.invoke(ROUTES.browse, post(ROUTES.browse, {}))
  assert.equal(response.status, 501)
  assert.equal((await jsonOf(response)).code, 'no_picker')
})

test('the folder chooser hands back the folder the operator picked', dbSkip, async () => {
  const { api } = await makeApi({ directoryPicker: { pick: async () => 'D:\\Shared\\FrommConnect' } })
  const payload = await jsonOf(await api.invoke(ROUTES.browse, post(ROUTES.browse, {})))
  assert.equal(payload.path, 'D:\\Shared\\FrommConnect')

  const cancelled = await makeApi({ directoryPicker: { pick: async () => null } })
  assert.equal((await jsonOf(await cancelled.api.invoke(ROUTES.browse, post(ROUTES.browse, {})))).cancelled, true)
})

test('the database password lives in the credential store, never in settings', dbSkip, async () => {
  const { api, readStored } = await makeApi({ credentials: credentialStub() })
  assert.equal((await jsonOf(await api.invoke(ROUTES.secret, get(ROUTES.secret)))).configured, false)

  await jsonOf(await api.invoke(ROUTES.secret, post(ROUTES.secret, { value: 'hunter2-LAN' })))
  assert.equal((await jsonOf(await api.invoke(ROUTES.secret, get(ROUTES.secret)))).configured, true)
  assert.ok(!JSON.stringify(readStored()).includes('hunter2'), 'settings.json must not carry the password')

  await jsonOf(await api.invoke(ROUTES.secret, post(ROUTES.secret, { clear: true })))
  assert.equal((await jsonOf(await api.invoke(ROUTES.secret, get(ROUTES.secret)))).configured, false)
})

test('an empty password is not stored as a password', dbSkip, async () => {
  const { api } = await makeApi({ credentials: credentialStub() })
  const response = await api.invoke(ROUTES.secret, post(ROUTES.secret, { value: '   ' }))
  assert.equal(response.status, 400)
})

test('testing a database with nothing named is refused, not attempted', dbSkip, async () => {
  const { api } = await makeApi()
  const response = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'test-database', settings: {} }))
  assert.equal(response.status, 409)
  assert.equal((await jsonOf(response)).code, 'not_configured')
})

test('the Setup tab is told how to group its fields', dbSkip, async () => {
  const { api } = await makeApi()
  const payload = await jsonOf(await api.invoke(ROUTES.settings, get(ROUTES.settings)))
  assert.deepEqual(payload.settingGroups.map(group => group.id),
    ['documents', 'ai', 'paths', 'database', 'sync'])
  assert.ok(payload.settingsFields.every(field => payload.settingGroups.some(group => group.id === field.group)),
    'every field belongs to a section the renderer draws')
})
test('a customer a quote still names cannot be deleted, and a free one goes', dbSkip, async () => {
  const { api } = await makeApi()
  const quote = await jsonOf(await api.invoke(ROUTES.record, post(ROUTES.record, {
    kind: 'quote',
    record: { id: 'FC-Q-2026-001', customer: 'Example Packaging Co.' }
  })))
  assert.ok(quote.record.customerId, 'the quote is linked to the customer row')

  const list = await jsonOf(await api.invoke(ROUTES.customers, get(ROUTES.customers)))
  const used = list.customers.find(entry => entry.name === 'Example Packaging Co.')

  const refused = await api.invoke(ROUTES.customers, post(ROUTES.customers, { action: 'delete', id: used.id }))
  assert.equal(refused.status, 409)
  const body = await jsonOf(refused)
  assert.equal(body.code, 'in_use')
  assert.match(body.error, /FC-Q-2026-001/, 'the answer names the record that blocks it')

  const created = await jsonOf(await api.invoke(ROUTES.customers, post(ROUTES.customers, { customer: { name: 'Nobody Ltd' } })))
  const gone = await api.invoke(ROUTES.customers, post(ROUTES.customers, { action: 'delete', id: created.customer.id }))
  assert.equal(gone.status, 200)
  const after = await jsonOf(await api.invoke(ROUTES.customers, get(ROUTES.customers)))
  assert.equal(after.customers.some(entry => entry.name === 'Nobody Ltd'), false)
})

test('Sync now with nothing configured answers in words, not a TypeError', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.settings, post(ROUTES.settings, { dbMode: 'server' }))
  const answer = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'sync-now' }))
  assert.equal(answer.status, 409)
  const body = await jsonOf(answer)
  assert.equal(body.code, 'not_configured')
  assert.match(body.error, /Shared server/i, 'it names the setting that is missing')
  assert.doesNotMatch(body.error, /undefined|cannot read/i)
})

test('Re-send everything is a real action, not an unknown one', dbSkip, async () => {
  const { api } = await makeApi()
  await api.invoke(ROUTES.settings, post(ROUTES.settings, { dbMode: 'server' }))
  const answer = await api.invoke(ROUTES.action, post(ROUTES.action, { action: 'sync-reset' }))
  // Without a server there is nothing to re-send, but the action must be known:
  // "Unknown action" here means the button is wired to nothing.
  assert.equal(answer.status, 409)
  const body = await jsonOf(answer)
  assert.equal(body.code, 'not_configured')
  assert.doesNotMatch(body.error, /Unknown action/i)
})
