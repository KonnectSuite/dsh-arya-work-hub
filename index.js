// FrommConnect Hub — Host half.
//
// Registers one sidebar entry whose page talks to these routes. Everything the
// browser can do, it does through a POST/GET here; there is no Typert Remote and
// no direct Node access from the client.
//
// Two structural rules, both inherited from the reference plugin this project
// follows:
//   * `createApi(options)` is exported separately from `apply(ctx)` so the tests
//     can drive every route with stubbed services and no Harness runtime.
//   * Services are fetched lazily through `ctx.get(name, false)`. A missing
//     service is a state the UI reports ("no PDF converter"), not a crash.

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { AiError, jsonCompletion, resolveRoute, streamText } from './lib/ai.js'
import { buildDependencyReport } from './lib/deps.js'
import { DocxError, fill as fillDocx, outline as outlineDocx, runScript, toPdf } from './lib/docx.js'
import { nextId, parseId, quoteBaseName, reportBaseName, safeBaseName } from './lib/ids.js'
import { installPythonDocx, probeGit, probePython } from './lib/probe.js'
import { Records, ensureFolders, kindDir, readSettingsFile, writeSettingsFile } from './lib/store.js'
import { PLUGIN_ID, ROW_ID, SETTING_FIELDS, normalizeSettings, resolveTemplate, settingsFile } from './lib/settings.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PACKAGE = path.join(HERE, 'package.json')

// Route names are `frommconnect.<verb>` under `/api`. One naming constraint was found
// the hard way: a route registered at exactly `/api/frommconnect.records` is answered
// by the carrier with an empty-body 400 before the plugin handler runs, while every
// other path here reaches its handler. The list route is therefore `recordList`.
// Don't reuse `records` as a final path segment without re-testing it.
export const ROUTES = Object.freeze({
  state: '/api/frommconnect.state',
  settings: '/api/frommconnect.settings',
  records: '/api/frommconnect.records',
  record: '/api/frommconnect.record',
  timer: '/api/frommconnect.timer',
  delete: '/api/frommconnect.delete',
  polish: '/api/frommconnect.polish',
  report: '/api/frommconnect.report',
  quoteGenerate: '/api/frommconnect.quote.generate',
  quoteRender: '/api/frommconnect.quote.render',
  timeExport: '/api/frommconnect.time.export',
  file: '/api/frommconnect.file',
  diagnostics: '/api/frommconnect.diagnostics',
  action: '/api/frommconnect.action'
})

/** Billable/non-billable split follows the ConnectOps SOP §3.5/§9. */
export const TIME_CATEGORIES = Object.freeze([
  { id: 'travel', label: 'Travel', billable: true },
  { id: 'labor-onsite', label: 'Labor — on site', billable: true },
  { id: 'panel-build', label: 'Panel build', billable: true },
  { id: 'plc-hmi-programming', label: 'PLC / HMI programming', billable: true },
  { id: 'drawings', label: 'Drawings', billable: true },
  { id: 'quoting', label: 'Quoting', billable: false },
  { id: 'scope-discovery', label: 'Scope & discovery', billable: false }
])

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  })
}

function query(request) {
  try {
    return new URL(request.url, 'http://localhost')
  } catch {
    return new URL('http://localhost/')
  }
}

async function body(request) {
  try {
    const parsed = await request.json()
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function badRequest(message) {
  return json({ error: message }, 400)
}

function unavailable(service) {
  return json({ error: `The Host has no ${service} service. Update AryaCode / DeepSeek Harness.`, code: `no_${service}` }, 503)
}

function nowIso() {
  return new Date().toISOString()
}

function stamp(value) {
  return Number.isFinite(value) ? new Date(value).toISOString() : ''
}

function hours(ms) {
  return Math.round((ms / 3_600_000) * 100) / 100
}

// ---------------------------------------------------------------------------
// prompts
// ---------------------------------------------------------------------------

const POLISH_SYSTEM = `You write field service reports for FrommConnect, a systems integrator doing panel building, automation engineering, legacy control system migration and field service.

Turn the technician's raw notes into a service report body. Rules:
- Write in past tense, third person is not required; plain professional English, the way an engineer writes for a customer.
- Never invent facts. If a detail is missing, omit it. Never invent part numbers, addresses, IP addresses, dollar amounts, or times.
- Keep every specific the technician gave (equipment, fault codes, drive/model numbers, measured values, replaced parts).
- Prefer the vocabulary of the trade: VFD, PLC, HMI, I/O, DH+ / EtherNet/IP, ControlLogix, SLC 500, servo drive, terminations, ladder logic.
- Return ONLY a JSON object with exactly these keys, each a single paragraph of prose (no markdown, no bullets):
  {"issueSummary": "...", "troubleshootingSteps": "...", "findings": "...", "correctiveAction": "...", "recommendations": "..."}`

const QUOTE_SYSTEM = `You draft project quotes for FrommConnect, a systems integrator doing panel building, automation engineering turnkey solutions, legacy control system migration, field service, and custom controls / SCADA / HMI.

Given a customer and a project summary, produce the text that fills a quote template. Rules:
- NEVER write prices, rates, hours or dollar amounts. Pricing is handled elsewhere. If asked for pricing, say so in "notes" instead.
- Match the template's register: declarative, customer-facing, no marketing adjectives, no exclamation marks.
- "activities" are concrete engineering deliverables, 5 to 9 items, each starting with a verb ("Migrate", "Develop", "Configure", "Perform", "Provide"). Spell out counts as in "three (3)".
- "providerResponsibilities" is what FrommConnect does; "customerResponsibilities" is what the customer must supply (documentation, access, approvals, on-site support). 4 to 6 items each.
- "assumptions" are engineering conditions that protect scope, 2 to 6 items.
- "scopeProse" is one sentence in the form "<Customer> has engaged FrommConnect to <deliver what>, from <current state>, to <target state>."
- Return ONLY a JSON object with exactly these keys:
  {"title": "QUOTE FOR ...", "projectName": "...", "technology": "...", "licensing": "...", "scopeShort": "...", "summary": "...", "scopeProse": "...", "activities": [...], "providerResponsibilities": [...], "customerResponsibilities": [...], "assumptions": [...], "notes": "..."}`

// ---------------------------------------------------------------------------
// the API
// ---------------------------------------------------------------------------

/**
 * @param options {{
 *   connection?: unknown, llm?: unknown, officeToPdf?: unknown,
 *   agentDefaultModel?: { currentSelection?: () => {provider?:string, model?:string} },
 *   settingsStore?: { read(): Promise<object|null>, write(object): Promise<void> },
 *   runtime?: { probePython?, installPythonDocx?, probeGit?, fillDocx?, outlineDocx?, toPdf?, runScript? },
 *   paths?: { here?: string, home?: string },
 *   now?: () => number
 * }}
 */
export function createApi(options = {}) {
  const runtime = { probePython, installPythonDocx, probeGit, fillDocx, outlineDocx, toPdf, runScript, ...options.runtime }
  const here = options.paths?.here ?? HERE
  const home = options.paths?.home ?? os.homedir()
  const now = options.now ?? Date.now

  let cachedSettings = null

  async function settings() {
    if (cachedSettings) return cachedSettings
    const provisional = normalizeSettings({}, { home })
    const stored = options.settingsStore
      ? await options.settingsStore.read()
      : await readSettingsFile({ filePath: settingsFile(provisional) })
    cachedSettings = normalizeSettings(stored, { home })
    return cachedSettings
  }

  async function saveSettings(patch) {
    const current = await settings()
    const next = normalizeSettings({ ...current, ...patch }, { home })
    if (options.settingsStore) await options.settingsStore.write(next)
    else await writeSettingsFile({ filePath: settingsFile(next), settings: next })
    cachedSettings = next
    return next
  }

  async function records() {
    const current = await settings()
    return new Records({ dataDir: current.dataDir })
  }

  /** The interpreter, probed (and cached per call) rather than guessed from PATH. */
  let pythonCache = null
  async function python(force = false) {
    if (pythonCache && !force) return pythonCache
    const current = await settings()
    pythonCache = await runtime.probePython({ settings: current, homedir: home })
    return pythonCache
  }

  function features() {
    return {
      connection: options.connection !== undefined && options.connection !== null,
      llm: Boolean(options.llm),
      officeToPdf: Boolean(options.officeToPdf),
      providers: typeof options.llm?.listProviders === 'function' ? (options.providerCount ?? null) : null
    }
  }

  // ------------------------------------------------------------------ state

  async function handleState(request) {
    const current = await settings()
    const version = await fs.readFile(PACKAGE, 'utf8').then(text => JSON.parse(text).version).catch(() => '0.0.0')
    return json({
      ok: true,
      plugin: { id: PLUGIN_ID, row: ROW_ID, version },
      settings: current,
      settingsFields: SETTING_FIELDS,
      timeCategories: TIME_CATEGORIES,
      // The real count, not a guess: the Setup banner reads this to decide
      // whether "no provider configured" is true, and a wrong answer here sends
      // users to fix something that is already fine.
      features: { ...features(), providers: await countProviders() },
      templates: {
        report: resolveTemplate(current, 'report'),
        quote: resolveTemplate(current, 'quote')
      }
    })
  }

  async function handleSettings(request) {
    if (request.method === 'GET') {
      const current = await settings()
      return json({ ok: true, settings: current, settingsFields: SETTING_FIELDS })
    }
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!payload) return badRequest('Expected a JSON object of settings to change.')
    const next = await saveSettings(payload)
    pythonCache = null
    return json({ ok: true, settings: next })
  }

  // --------------------------------------------------------------- records

  async function handleRecords(request) {
    const kind = kindDir(query(request).searchParams.get('kind') ?? 'call')
    // Do NOT destructure to `records` here: this function's own scope would then
    // shadow the `records()` store factory on the very statement that calls it, and
    // the reference lands in that const's temporal dead zone (`Cannot access 'records'
    // before initialization`). The carrier answers a throwing handler with an empty
    // 400, which looks exactly like a routing problem. Keep the alias.
    const { records: stored, problems } = await (await records()).list(kind)
    return json({ ok: true, kind, records: stored, problems })
  }

  async function handleRecord(request) {
    if (request.method === 'GET') {
      const url = query(request)
      const kind = kindDir(url.searchParams.get('kind') ?? 'call')
      const id = url.searchParams.get('id')
      if (!parseId(id)) return badRequest('A record id like SC-2026-008 is required.')
      const record = await (await records()).get(kind, id)
      if (!record) return json({ error: `No ${kind} record with id ${id}.` }, 404)
      return json({ ok: true, record })
    }

    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    if (!payload?.record) return badRequest('Expected {"record": {...}}.')
    const kind = kindDir(payload.kind ?? 'call')
    const store = await records()
    const record = { ...payload.record }
    const year = new Date(now()).getFullYear()

    if (!record.id) {
      const current = await settings()
      const prefix = kind === 'calls' ? current.reportPrefix : current.quotePrefix
      const existing = await store.listIds(kind)
      record.id = nextId({ prefix, year, existingIds: existing })
    } else if (!parseId(record.id)) {
      return badRequest(`"${record.id}" is not a valid record id.`)
    }

    record.updatedAt = nowIso()
    if (!record.createdAt) record.createdAt = record.updatedAt
    try {
      const saved = await store.put(kind, record, { expectedUpdatedAt: payload.expectedUpdatedAt })
      return json({ ok: true, record: saved })
    } catch (error) {
      if (error.code === 'conflict') {
        return json({ error: 'This record changed in another tab. Reload it before saving.', code: 'conflict' }, 409)
      }
      throw error
    }
  }

  async function handleDelete(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A record id is required.')
    const removed = await (await records()).remove(kindDir(payload.kind ?? 'call'), payload.id)
    return json({ ok: true, removed })
  }

  // ---------------------------------------------------------------- timer

  async function handleTimer(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A record id is required.')
    const kind = kindDir(payload.kind ?? 'call')
    const store = await records()
    const record = await store.get(kind, payload.id)
    if (!record) return json({ error: `No ${kind} record with id ${payload.id}.` }, 404)

    const action = payload.action
    if (action === 'start') {
      const category = TIME_CATEGORIES.find(entry => entry.id === payload.category) ?? TIME_CATEGORIES[1]
      record.timer = {
        startedAt: nowIso(),
        startedAtMs: now(),
        category: category.id,
        billable: payload.billable ?? category.billable,
        notes: typeof payload.notes === 'string' ? payload.notes : ''
      }
    } else if (action === 'stop') {
      const timer = record.timer
      if (!timer?.startedAtMs) return json({ error: 'No timer is running for this record.' }, 409)
      const elapsedMs = now() - timer.startedAtMs
      record.timeEntries = Array.isArray(record.timeEntries) ? record.timeEntries : []
      record.timeEntries.push({
        id: `${payload.id}-t${record.timeEntries.length + 1}`,
        startedAt: timer.startedAt,
        endedAt: nowIso(),
        startedAtMs: timer.startedAtMs,
        endedAtMs: now(),
        category: timer.category,
        billable: timer.billable,
        notes: timer.notes || ''
      })
      record.timer = null
      record.totalMinutes = Math.round((record.timeEntries.reduce((sum, entry) => sum + (entry.endedAtMs - entry.startedAtMs), 0) / 60_000))
    } else {
      return badRequest('action must be "start" or "stop".')
    }

    record.updatedAt = nowIso()
    await store.put(kind, record)
    return json({ ok: true, record })
  }

  // --------------------------------------------------------------- polish

  async function handlePolish(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    if (!options.llm) return unavailable('llm')
    const payload = await body(request)
    const raw = Array.isArray(payload?.notes) ? payload.notes.join('\n\n') : String(payload?.notes ?? '')
    if (!raw.trim()) return badRequest('There is nothing to polish yet — add field notes first.')
    if (raw.length > 40_000) return json({ error: 'Notes are too long to polish in one call (40,000 characters).' }, 413)

    const current = await settings()
    const selection = options.agentDefaultModel?.currentSelection?.() ?? {}
    const route = resolveRoute({ settings: current, selection })
    if (!route) return json({ error: 'No model selected. Pick a chat model, or set provider and model in Setup.', code: 'no_model' }, 409)

    const context = [
      payload?.customer ? `Customer: ${payload.customer}` : '',
      payload?.serviceType ? `Service type: ${payload.serviceType}` : '',
      payload?.equipment ? `Equipment: ${payload.equipment}` : ''
    ].filter(Boolean).join('\n')

    try {
      const { value, attempts } = await jsonCompletion({
        llm: options.llm,
        route,
        system: POLISH_SYSTEM,
        user: `${context ? `${context}\n\n` : ''}Raw technician notes:\n"""\n${raw}\n"""`
      })
      return json({ ok: true, sections: normalizeSections(value), attempts })
    } catch (error) {
      return aiFailure(error)
    }
  }

  function normalizeSections(value) {
    const pick = key => (typeof value?.[key] === 'string' ? value[key].trim() : '')
    return {
      issueSummary: pick('issueSummary'),
      troubleshootingSteps: pick('troubleshootingSteps') || pick('troubleshooting'),
      findings: pick('findings'),
      correctiveAction: pick('correctiveAction') || pick('correctiveActionTaken'),
      recommendations: pick('recommendations') || pick('nextSteps')
    }
  }

  function aiFailure(error) {
    if (error instanceof AiError) {
      const status = error.code === 'aborted' ? 504 : 502
      return json({ error: error.message, code: error.code }, status)
    }
    const message = String(error?.message ?? error ?? 'unknown model failure').slice(0, 500)
    if (/abort|timeout/i.test(message)) return json({ error: `The model call timed out: ${message}`, code: 'timeout' }, 504)
    return json({ error: `The model call failed: ${message}`, code: 'model_failed' }, 502)
  }

  // --------------------------------------------------------------- report

  async function handleReport(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const current = await settings()
    const probed = await python()
    if (!probed.interpreter) {
      return json({ error: 'No working Python interpreter was found. Open Setup to see what was tried.', code: 'no_python' }, 503)
    }

    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A service call id is required.')
    const store = await records()
    const record = await store.get('calls', payload.id)
    if (!record) return json({ error: `No service call with id ${payload.id}.` }, 404)

    const template = resolveTemplate(current, 'report')
    if (!await existsFile(template)) {
      return json({ error: `Report template not found: ${template}. Restore it from Setup.`, code: 'no_template' }, 404)
    }

    const base = reportBaseName(record.id)
    const out = path.join(current.outputDir, `${base}.docx`)
    const docxPayload = {
      title: 'Service Report',
      header: {
        client: [record.customer, record.site].filter(Boolean).join(' — '),
        serviceDates: formatDateRange(record.serviceDates),
        contactedBy: record.contact || '',
        technician: record.technician || current.technician,
        serviceType: record.serviceType || ''
      },
      sections: reportSections(record)
    }

    try {
      const result = await runtime.fillDocx({
        python: probed.interpreter.path,
        template,
        mode: 'report',
        payload: docxPayload,
        out,
        tmpDir: current.outputDir
      })
      const files = [{ kind: 'docx', path: out }]
      let missingFonts = []
      if (options.officeToPdf) {
        const pdf = path.join(current.outputDir, `${base}.pdf`)
        try {
          const converted = await runtime.toPdf({ officeToPdf: options.officeToPdf, docxPath: out, pdfPath: pdf })
          files.push({ kind: 'pdf', path: pdf })
          missingFonts = converted.missingFonts ?? []
        } catch (error) {
          // A failed conversion must not lose the Word file that was written.
          return json({ ok: true, out, files, warnings: [...(result.warnings ?? []), `Word file was written but PDF conversion failed: ${error.message}`], missingFonts }, 200)
        }
      } else {
        files.push({ kind: 'warning', message: 'No PDF converter in this Host; the Word draft was still written.' })
      }

      record.files = [...(record.files ?? []).filter(file => file.base !== base), { base, out, files, at: nowIso() }]
      record.updatedAt = nowIso()
      await store.put('calls', record)
      return json({ ok: true, out, files, warnings: result.warnings ?? [], missingFonts })
    } catch (error) {
      return docxFailure(error)
    }
  }

  function reportSections(record) {
    const polished = record.polished ?? {}
    const rawNotes = Array.isArray(record.notes) ? record.notes.filter(Boolean).join('\n\n') : String(record.notes ?? '')
    return {
      issueSummary: polished.issueSummary || firstSentence(rawNotes),
      troubleshootingSteps: polished.troubleshootingSteps || '',
      findings: polished.findings || '',
      correctiveAction: polished.correctiveAction || '',
      recommendations: polished.recommendations || ''
    }
  }

  function firstSentence(text) {
    const match = /^(.{20,400}?[.!?])(\s|$)/s.exec(String(text ?? '').trim())
    return match ? match[1] : String(text ?? '').slice(0, 400)
  }

  function formatDateRange(value) {
    if (Array.isArray(value) && value.length) {
      return value.map(item => String(item).slice(0, 10)).join(' to ')
    }
    if (typeof value === 'string' && value.trim()) return value.trim()
    return ''
  }

  function docxFailure(error) {
    if (error instanceof DocxError) {
      const status = error.code === 'no_python' ? 503 : error.code === 'no_office' ? 503 : 502
      return json({ error: error.message, code: error.code }, status)
    }
    return json({ error: String(error?.message ?? error).slice(0, 500), code: 'tool_failed' }, 502)
  }

  // ---------------------------------------------------------------- quote

  async function handleQuoteGenerate(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    if (!options.llm) return unavailable('llm')
    const payload = await body(request)
    const summary = String(payload?.projectSummary ?? '').trim()
    const customer = String(payload?.customer ?? '').trim()
    if (!customer) return badRequest('A customer name is required.')
    if (!summary) return badRequest('A project summary is required — one or two sentences about the scope.')
    if (!parseId(payload?.id)) return badRequest('A quote id is required.')

    const store = await records()
    const record = await store.get('quotes', payload.id)
    if (!record) return json({ error: `No quote with id ${payload.id}.` }, 404)

    const current = await settings()
    const selection = options.agentDefaultModel?.currentSelection?.() ?? {}
    const route = resolveRoute({ settings: current, selection })
    if (!route) return json({ error: 'No model selected. Pick a chat model, or set provider and model in Setup.', code: 'no_model' }, 409)

    const template = resolveTemplate(current, 'quote')
    let structure = null
    try {
      if (await existsFile(template)) {
        const probed = await python()
        if (probed.interpreter) {
          const result = await runtime.outlineDocx({ python: probed.interpreter.path, template })
          structure = (result.paragraphs ?? [])
            .filter(paragraph => paragraph.text?.trim())
            .map(paragraph => `${paragraph.style}: ${paragraph.text}`)
            .join('\n')
        }
      }
    } catch {
      // A template we cannot read must not block drafting; the prompt just gets
      // less specific and the filler reports what it could not match.
    }

    const user = [
      `Customer: ${customer}`,
      `Billing entity (that is us): ${current.billingEntity}`,
      payload?.site ? `Site / facility: ${payload.site}` : '',
      `Project summary from the engineer:\n"""\n${summary}\n"""`,
      structure ? `The quote template's sections and placeholder prompts, so your wording fits them:\n${structure}` : ''
    ].filter(Boolean).join('\n\n')

    try {
      const { value } = await jsonCompletion({ llm: options.llm, route, system: QUOTE_SYSTEM, user })
      const fields = normalizeQuoteFields(value, { customer, settings: current })
      record.customer = customer
      record.projectSummary = summary
      record.site = payload?.site ?? record.site ?? ''
      record.fields = fields
      record.updatedAt = nowIso()
      await store.put('quotes', record)
      return json({ ok: true, record, fields })
    } catch (error) {
      return aiFailure(error)
    }
  }

  function normalizeQuoteFields(value, { customer, settings }) {
    const list = key => Array.isArray(value?.[key]) ? value[key].map(item => String(item).trim()).filter(Boolean) : []
    const text = key => (typeof value?.[key] === 'string' ? value[key].trim() : '')
    return {
      title: text('title') || `QUOTE FOR ${customer}`,
      customer,
      projectName: text('projectName') || text('title').replace(/^quote for\s*/i, '') || customer,
      technology: text('technology'),
      licensing: text('licensing') || 'To be confirmed',
      scopeShort: text('scopeShort'),
      summary: text('summary'),
      scopeProse: text('scopeProse'),
      activities: list('activities'),
      providerResponsibilities: list('providerResponsibilities'),
      customerResponsibilities: list('customerResponsibilities'),
      assumptions: list('assumptions'),
      deliveryRemote: text('deliveryRemote') || `Engineering will be performed remotely by ${settings.billingEntity} engineers. All application files, configuration data, and documentation will be delivered electronically.`,
      deliveryOnSite: text('deliveryOnSite') || `On-site commissioning support and operator training may be provided as needed upon request.`,
      paymentSchedule: settings.paymentSchedule,
      terms: settings.terms,
      billingEntity: settings.billingEntity,
      notes: text('notes')
    }
  }

  async function handleQuoteRender(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const current = await settings()
    const probed = await python()
    if (!probed.interpreter) return json({ error: 'No working Python interpreter was found. Open Setup.', code: 'no_python' }, 503)

    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A quote id is required.')
    const store = await records()
    const record = await store.get('quotes', payload.id)
    if (!record) return json({ error: `No quote with id ${payload.id}.` }, 404)
    if (!record.fields) return badRequest('Generate the quote text first (Draft with AI), or fill the fields by hand.')

    const template = resolveTemplate(current, 'quote')
    if (!await existsFile(template)) {
      return json({ error: `Quote template not found: ${template}. Restore it from Setup.`, code: 'no_template' }, 404)
    }

    const base = quoteBaseName(record.id, record.customer ?? '')
    const out = path.join(current.outputDir, `${base}.docx`)
    try {
      const result = await runtime.fillDocx({
        python: probed.interpreter.path,
        template,
        mode: 'quote',
        payload: { fields: record.fields },
        out,
        tmpDir: current.outputDir
      })
      const files = [{ kind: 'docx', path: out }]
      if (options.officeToPdf) {
        try {
          const pdf = path.join(current.outputDir, `${base}.pdf`)
          await runtime.toPdf({ officeToPdf: options.officeToPdf, docxPath: out, pdfPath: pdf })
          files.push({ kind: 'pdf', path: pdf })
        } catch (error) {
          return json({ ok: true, out, files, warnings: [...(result.warnings ?? []), `Word file was written but PDF conversion failed: ${error.message}`] })
        }
      } else {
        files.push({ kind: 'warning', message: 'No PDF converter in this Host; the Word draft was still written.' })
      }
      record.files = [...(record.files ?? []).filter(file => file.base !== base), { base, out, files, at: nowIso() }]
      record.updatedAt = nowIso()
      await store.put('quotes', record)
      return json({ ok: true, out, files, warnings: result.warnings ?? [] })
    } catch (error) {
      return docxFailure(error)
    }
  }

  // ------------------------------------------------------------ time export

  async function handleTimeExport(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const current = await settings()
    const { records: calls } = await (await records()).list('calls')
    const payload = await body(request).catch(() => ({}))
    const from = payload?.from ? Date.parse(payload.from) : null
    const to = payload?.to ? Date.parse(payload.to) : null

    const rows = [['Date', 'Service call', 'Customer', 'Site', 'Technician', 'Category', 'Billable', 'Hours', 'Notes']]
    for (const record of calls) {
      for (const entry of record.timeEntries ?? []) {
        const started = entry.startedAtMs ?? Date.parse(entry.startedAt ?? '')
        if (!Number.isFinite(started)) continue
        if (from && started < from) continue
        if (to && started > to) continue
        rows.push([
          stamp(started).slice(0, 10),
          record.id,
          record.customer ?? '',
          record.site ?? '',
          record.technician ?? current.technician,
          TIME_CATEGORIES.find(item => item.id === entry.category)?.label ?? entry.category ?? '',
          entry.billable ? 'yes' : 'no',
          String(hours((entry.endedAtMs ?? 0) - started)),
          (entry.notes ?? '').replace(/[\r\n]+/g, ' ')
        ])
      }
    }

    const csv = rows.map(row => row.map(cell => (/[",]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(',')).join('\r\n')
    const filename = `frommconnect-time-${stamp(from ?? Date.now()).slice(0, 10)}.csv`
    const out = path.join(current.outputDir, filename)
    await fs.mkdir(current.outputDir, { recursive: true })
    // The byte-order mark is deliberate. Excel on Windows opens a .csv that has no
    // BOM as the system ANSI codepage, so a category like "Labor — on site" arrives
    // as "Labor â€” on site". A BOM makes Excel read the file as UTF-8. The alternative
    // (ASCII-only labels) would lose the en/em dashes the rest of the plugin uses.
    await fs.writeFile(out, `\uFEFF${csv}\n`, 'utf8')
    return json({ ok: true, out, rows: rows.length - 1, csv })
  }

  async function handleFile(request) {
    // Serve a generated document so the browser can open the PDF inline. Only
    // files inside the output folder are reachable: the name is reduced to a
    // base name and the resolved path is re-checked against that folder, so
    // `..` tricks and absolute paths cannot escape.
    const name = query(request).searchParams.get('name') ?? ''
    if (!name) return badRequest('A file name is required.')
    const current = await settings()
    const outputRoot = path.resolve(current.outputDir)
    const target = path.resolve(outputRoot, safeBaseName(name))
    if (!target.startsWith(outputRoot + path.sep)) return json({ error: 'That file is not in the output folder.', code: 'outside_output' }, 403)
    let stat = null
    try {
      stat = await fs.stat(target)
    } catch {
      return json({ error: `No such generated file: ${name}`, code: 'not_found' }, 404)
    }
    if (stat.isDirectory()) return badRequest('That is a folder.')
    const extension = path.extname(target).toLowerCase()
    const types = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.csv': 'text/csv; charset=utf-8' }
    const bytes = await fs.readFile(target)
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': types[extension] ?? 'application/octet-stream',
        'content-length': String(bytes.byteLength),
        'content-disposition': `inline; filename="${path.basename(target).replace(/"/g, '')}"`,
        'cache-control': 'no-store'
      }
    })
  }

  // ----------------------------------------------------------- diagnostics

  async function handleDiagnostics() {
    const current = await settings()
    const probed = await python(true)
    const templates = []
    for (const [name, which] of [['Service Report Template', 'report'], ['Project Quote Template', 'quote']]) {
      const target = resolveTemplate(current, which)
      let stat = null
      try {
        stat = await fs.stat(target)
      } catch {
        stat = null
      }
      templates.push({ name, path: target, dir: path.dirname(target), exists: Boolean(stat), size: stat?.size ?? 0 })
    }

    const dirs = []
    for (const [name, dir] of [['templates', current.templateDir], ['data', current.dataDir], ['output', current.outputDir]]) {
      let writable = false
      let error = ''
      try {
        await fs.mkdir(dir, { recursive: true })
        const probe = path.join(dir, `.write-test-${process.pid}-${Date.now()}`)
        await fs.writeFile(probe, 'ok', 'utf8')
        await fs.rm(probe, { force: true })
        writable = true
      } catch (caught) {
        error = String(caught.message ?? caught).slice(0, 200)
      }
      dirs.push({ name, path: dir, writable, error })
    }

    const providerCount = await countProviders()
    const selection = options.agentDefaultModel?.currentSelection?.() ?? {}
    const route = resolveRoute({ settings: current, selection })

    const report = buildDependencyReport({
      features: { ...features(), providers: providerCount, model: route ? `${route.provider}/${route.model}` : '' },
      python: probed,
      templates,
      dirs,
      git: await runtime.probeGit()
    })
    return json({ ok: true, ...report, settingsFields: SETTING_FIELDS, settings: current })
  }

  async function countProviders() {
    if (typeof options.llm?.listProviders !== 'function') return options.providerCount ?? null
    try {
      const providers = await options.llm.listProviders()
      return Array.isArray(providers) ? providers.length : 0
    } catch {
      return 0
    }
  }

  // --------------------------------------------------------------- actions

  async function handleAction(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    const current = await settings()

    switch (payload?.action) {
      case 'pip-install':
      case 'pip-upgrade': {
        const probed = await python(true)
        if (!probed.interpreter) return json({ error: 'There is no working interpreter to install into. Install Python 3.10+ or set "Python interpreter" in Setup.', code: 'no_python' }, 503)
        const result = await runtime.installPythonDocx({ interpreterPath: probed.interpreter.path })
        pythonCache = null
        const after = await python(true)
        return json({ ok: result.ok, result, diagnostics: after ? { docx: after.docx, interpreter: after.interpreter } : null, message: result.ok ? 'python-docx installed.' : result.tail })
      }
      case 'restore-templates': {
        const created = await ensureFolders({
          templateDir: current.templateDir,
          dataDir: current.dataDir,
          outputDir: current.outputDir,
          bundledTemplates: [
            { source: path.join(here, 'templates', 'Service Report Template.docx'), name: current.reportTemplate },
            { source: path.join(here, 'templates', 'Project Quote Template.docx'), name: current.quoteTemplate }
          ]
        })
        return json({ ok: true, created, message: created.length ? `Restored ${created.length} file(s).` : 'Templates were already in place.' })
      }
      case 're-detect': {
        pythonCache = null
        return handleDiagnostics()
      }
      case 'test-model': {
        if (!options.llm) return unavailable('llm')
        const selection = options.agentDefaultModel?.currentSelection?.() ?? {}
        const route = resolveRoute({ settings: current, selection })
        if (!route) return json({ error: 'No model selected. Pick a chat model, or set provider and model in Setup.', code: 'no_model' }, 409)
        if (typeof options.llm.listProviders === 'function') {
          try {
            const providers = await options.llm.listProviders()
            if (Array.isArray(providers) && providers.length && !providers.some(entry => entry.id === route.provider)) {
              return json({ error: `Provider "${route.provider}" is not configured. Available: ${providers.map(entry => entry.id).join(', ')}.`, code: 'unknown_provider' }, 409)
            }
          } catch {
            // A provider list we cannot read is not a reason to refuse the test.
          }
        }
        try {
          const text = await streamText({ llm: options.llm, route, user: 'Reply with exactly: OK', maxTokens: 16 })
          return json({ ok: true, model: `${route.provider}/${route.model}`, reply: text.trim().slice(0, 80) })
        } catch (error) {
          return aiFailure(error)
        }
      }
      case 'open-folder': {
        const target = payload.folder === 'data' ? current.dataDir : payload.folder === 'output' ? current.outputDir : current.templateDir
        // Opening Explorer is a Host/desktop concern; the plugin only reports the
        // path so the UI can show it and the user can copy it.
        return json({ ok: true, path: target, message: `Copy this path into Explorer: ${target}` })
      }
      default:
        return badRequest(`Unknown action "${payload?.action}".`)
    }
  }

  // ---------------------------------------------------------------- routes

  const handlers = {
    [ROUTES.state]: { methods: ['GET'], fetch: handleState },
    [ROUTES.settings]: { methods: ['GET', 'POST'], fetch: handleSettings },
    [ROUTES.records]: { methods: ['GET'], fetch: handleRecords },
    [ROUTES.record]: { methods: ['GET', 'POST'], fetch: handleRecord },
    [ROUTES.delete]: { methods: ['POST'], fetch: handleDelete },
    [ROUTES.timer]: { methods: ['POST'], fetch: handleTimer },
    [ROUTES.polish]: { methods: ['POST'], fetch: handlePolish },
    [ROUTES.report]: { methods: ['POST'], fetch: handleReport },
    [ROUTES.quoteGenerate]: { methods: ['POST'], fetch: handleQuoteGenerate },
    [ROUTES.quoteRender]: { methods: ['POST'], fetch: handleQuoteRender },
    [ROUTES.timeExport]: { methods: ['POST'], fetch: handleTimeExport },
    [ROUTES.file]: { methods: ['GET'], fetch: handleFile },
    [ROUTES.diagnostics]: { methods: ['GET'], fetch: handleDiagnostics },
    [ROUTES.action]: { methods: ['POST'], fetch: handleAction }
  }

  return {
    handlers,
    routes: Object.keys(handlers),
    settings,
    saveSettings,
    /** For tests: call a route directly with a web Request. */
    async invoke(path, request) {
      const entry = handlers[path]
      if (!entry) return json({ error: `No such route: ${path}` }, 404)
      if (!entry.methods.includes(request.method)) return json({ error: `Use ${entry.methods.join(' or ')} for ${path}.` }, 405)
      try {
        return await entry.fetch(request)
      } catch (error) {
        return json({ error: String(error?.message ?? error).slice(0, 500), code: 'internal' }, 500)
      }
    }
  }
}

async function existsFile(target) {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// registration
// ---------------------------------------------------------------------------

export const inject = ['connection']

export async function apply(ctx, config) {
  const options = {
    connection: ctx.get('connection', false) ?? undefined,
    llm: ctx.get('llm', false) ?? undefined,
    officeToPdf: ctx.get('officeToPdf', false) ?? undefined,
    agentDefaultModel: ctx.get('agentDefaultModel', false) ?? undefined
  }
  const api = createApi(options)

  // Seed the folders and the bundled templates once per start. Existing files
  // are never overwritten, so a user's edited template always survives.
  try {
    const current = await api.settings()
    await ensureFolders({
      templateDir: current.templateDir,
      dataDir: current.dataDir,
      outputDir: current.outputDir,
      bundledTemplates: [
        { source: path.join(HERE, 'templates', 'Service Report Template.docx'), name: current.reportTemplate },
        { source: path.join(HERE, 'templates', 'Project Quote Template.docx'), name: current.quoteTemplate }
      ]
    })
  } catch (error) {
    ctx.logger?.warn?.(`frommconnect-hub: could not prepare folders: ${error?.message ?? error}`)
  }

  for (const [pathName, entry] of Object.entries(api.handlers)) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: pathName,
      methods: [...entry.methods],
      // Required on every route, GET included: the carrier reads it to decide how
      // to admit the body, and a route without it is rejected before the handler.
      requestBody: 'buffered',
      fetch: entry.fetch
    }), `frommconnect: ${pathName}`)
  }
}

// No default export on purpose. Cordis resolves the plugin entry from the named
// `apply` export and reads the module's `inject` alongside it; a default export makes
// it treat that value as the entry, `inject` then reads as absent, and activation
// fails with `cannot get property "connection" without inject`.

