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
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { AiError, jsonCompletion, resolveRoute, streamText } from './lib/ai.js'
import { openDb, kindDir } from './lib/db.js'
import { buildDependencyReport } from './lib/deps.js'
import { DocxError, fill as fillDocx, outline as outlineDocx, runScript, toPdf } from './lib/docx.js'
import { SECRET_REF, catalog, clientLocation, driverInfo, listDatabases, profileFromSettings, testConnection } from './lib/dbconn.js'
import { nextId, parseId, quoteBaseName, reportBaseName, safeBaseName } from './lib/ids.js'
import { installPythonDocx, probeGit, probePython } from './lib/probe.js'
import { manualEntry, totalMinutes } from './lib/timeentry.js'
import { ensureFolders, readSettingsFile, writeSettingsFile } from './lib/store.js'
import { exchange as exchangeWithServer } from './lib/sync.js'
import { PSQL_DIST, installPsql } from './lib/tools.js'
import { PLUGIN_ID, ROW_ID, SETTING_FIELDS, SETTING_GROUPS, normalizeSettings, resolveTemplate, settingsFile } from './lib/settings.js'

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
  rename: '/api/frommconnect.rename',
  note: '/api/frommconnect.note',
  customers: '/api/frommconnect.customers',
  contacts: '/api/frommconnect.contacts',
  assets: '/api/frommconnect.assets',
  lookups: '/api/frommconnect.lookups',
  stats: '/api/frommconnect.stats',
  document: '/api/frommconnect.document',
  polish: '/api/frommconnect.polish',
  report: '/api/frommconnect.report',
  quoteGenerate: '/api/frommconnect.quote.generate',
  quoteRender: '/api/frommconnect.quote.render',
  timeExport: '/api/frommconnect.time.export',
  file: '/api/frommconnect.file',
  diagnostics: '/api/frommconnect.diagnostics',
  options: '/api/frommconnect.options',
  browse: '/api/frommconnect.browse',
  secret: '/api/frommconnect.secret',
  action: '/api/frommconnect.action'
})

/**
 * The seed categories, exported for the tests only. The live list lives in
 * SQLite (`lookups` table, domain `time_category`) and is read through
 * `state.timeCategories`, so an edited list is not fighting this constant.
 */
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
 *   connection?: unknown, llm?: unknown, officeKit?: unknown,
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

  // ------------------------------------------------------------------ data

  /**
   * The SQLite handle, opened once per API instance.
   *
   * The first open also imports a v0.0.x install's `data/calls/*.json` and
   * `data/quotes/*.json` and parks that folder under `data/legacy-json/`, so an
   * existing schedule survives the upgrade without a migration step the user has
   * to know about.
   */
  let dbCache = null

  async function db() {
    if (dbCache) return dbCache
    const current = await settings()
    const instance = openDb(path.join(current.dataDir, 'hub.sqlite'))
    try {
      instance.legacyImport = instance.importLegacyJson({
        callsDir: path.join(current.dataDir, 'calls'),
        quotesDir: path.join(current.dataDir, 'quotes'),
        archiveDir: path.join(current.dataDir, 'legacy-json')
      })
    } catch (error) {
      instance.legacyImport = { error: String(error?.message ?? error).slice(0, 300) }
    }
    // Documents written by v1.0.0 live in the output folder but were only ever
    // referenced from the JSON record, so the import has to re-link them by
    // name or the record shows an empty Documents section.
    try {
      instance.adoptedDocuments = instance.adoptOutputs(current.outputDir)
    } catch (error) {
      instance.adoptedDocuments = { error: String(error?.message ?? error).slice(0, 300) }
    }
    dbCache = instance
    return dbCache
  }

  async function handleRecords(request) {
    const url = query(request)
    const kind = kindDir(url.searchParams.get('kind') ?? 'call')
    const search = url.searchParams.get('search') ?? ''
    const store = await db()
    const list = kind === 'calls' ? store.calls({ search }) : store.quotes({ search })
    return json({ ok: true, kind, records: list, problems: [], stats: store.stats() })
  }

  async function handleRecord(request) {
    if (request.method === 'GET') {
      const url = query(request)
      const kind = kindDir(url.searchParams.get('kind') ?? 'call')
      const id = url.searchParams.get('id')
      if (!parseId(id)) return badRequest('A record id like SC-2026-008 is required.')
      const store = await db()
      const record = kind === 'calls' ? store.call(id) : store.quote(id)
      if (!record) return json({ error: `No ${kind} record with id ${id}.` }, 404)
      return json({ ok: true, record })
    }

    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    if (!payload?.record) return badRequest('Expected {"record": {...}}.')
    const kind = kindDir(payload.kind ?? 'call')
    const store = await db()
    const record = { ...payload.record }
    const year = new Date(now()).getFullYear()

    if (!record.id) {
      const current = await settings()
      const prefix = kind === 'calls' ? current.reportPrefix : current.quotePrefix
      record.id = nextId({ prefix, year, existingIds: store.numbers(kind) })
    } else if (!parseId(record.id)) {
      return badRequest(`"${record.id}" is not a valid record id.`)
    }

    record.updatedAt = nowIso()
    if (!record.createdAt) record.createdAt = record.updatedAt
    try {
      const saved = kind === 'calls'
        ? store.saveCall(record, { expectedUpdatedAt: payload.expectedUpdatedAt })
        : store.saveQuote(record, { expectedUpdatedAt: payload.expectedUpdatedAt })
      return json({ ok: true, record: saved })
    } catch (error) {
      if (error.code === 'conflict') {
        return json({ error: 'This record changed in another tab. Reload it before saving.', code: 'conflict' }, 409)
      }
      throw error
    }
  }

  /**
   * Delete returns the whole record, not a boolean: the client offers "undo" for
   * a few seconds by POSTing that same record back to the record route, which
   * re-creates it with its notes, time and documents intact.
   */
  async function handleDelete(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A record id is required.')
    const kind = kindDir(payload.kind ?? 'call')
    const store = await db()
    const removed = kind === 'calls' ? store.deleteCall(payload.id) : store.deleteQuote(payload.id)
    if (!removed) return json({ error: `No ${kind} record with id ${payload.id}.` }, 404)
    return json({ ok: true, removed: true, record: removed })
  }

  async function handleRename(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    const kind = kindDir(payload?.kind ?? 'call')
    if (!parseId(payload?.id)) return badRequest('A record id is required.')
    const to = String(payload?.to ?? '').trim().toUpperCase()
    if (!parseId(to)) return badRequest(`"${payload?.to}" is not a valid record id.`)
    if (to === payload.id) return json({ ok: true, record: null, unchanged: true })
    const store = await db()
    try {
      const record = kind === 'calls' ? store.renameCall(payload.id, to) : store.renameQuote(payload.id, to)
      if (!record) return json({ error: `No ${kind} record with id ${payload.id}.` }, 404)
      return json({ ok: true, record })
    } catch (error) {
      return badRequest(String(error?.message ?? error))
    }
  }

  async function handleNote(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A service call id is required.')
    const store = await db()
    if (payload.action === 'delete') {
      const removed = store.deleteNote(payload.id, payload.noteId)
      if (!removed) return json({ error: 'No such note.' }, 404)
    } else {
      const added = store.addNote(payload.id, payload.text)
      if (!added) return badRequest('The note is empty, or the service call does not exist.')
    }
    const record = store.call(payload.id)
    if (!record) return json({ error: `No service call with id ${payload.id}.` }, 404)
    return json({ ok: true, record })
  }

  async function handleStats() {
    const store = await db()
    return json({ ok: true, stats: store.stats(), legacyImport: store.legacyImport ?? null })
  }

  // ------------------------------------------------------------ customers

  /**
   * The sentence a refused delete hands back. A delete is refused when a
   * record still names the row, so the answer has to say which records: a
   * count alone leaves the operator hunting for them.
   */
  function inUseMessage(usage) {
    const label = usage.customer?.name ?? usage.contact?.name ?? usage.asset?.name ?? 'That record'
    const detail = (list, noun) => list.length === 1
      ? `1 ${noun} (${list[0]})`
      : `${list.length} ${noun}s (${list.slice(0, 3).join(', ')}${list.length > 3 ? ', …' : ''})`
    const parts = []
    if (usage.calls?.length) parts.push(detail(usage.calls, 'service call'))
    if (usage.quotes?.length) parts.push(detail(usage.quotes, 'quote'))
    return `${label} is still on ${parts.join(' and ')}. Delete those records first, or keep this one.`
  }

  async function handleCustomers(request) {
    const store = await db()
    if (request.method === 'GET') {
      const url = query(request)
      return json({ ok: true, customers: store.customers({ search: url.searchParams.get('search') ?? '' }) })
    }
    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    try {
      if (payload?.action === 'delete') {
        const result = store.deleteCustomer(payload.id)
        if (!result?.usage) return json({ error: 'No such customer.' }, 404)
        if (!result.removed) return json({ error: inUseMessage(result.usage), code: 'in_use', usage: result.usage }, 409)
        return json({ ok: true, removed: result.removed, contacts: result.usage.contacts })
      }
      if (payload?.action === 'update') {
        const updated = store.updateCustomer(payload.id, payload.customer ?? {})
        if (!updated) return json({ error: 'No such customer.' }, 404)
        return json({ ok: true, customer: updated })
      }
      return json({ ok: true, customer: store.createCustomer(payload?.customer ?? {}) })
    } catch (error) {
      return badRequest(String(error?.message ?? error))
    }
  }

  async function handleContacts(request) {
    const store = await db()
    if (request.method === 'GET') {
      const url = query(request)
      return json({ ok: true, contacts: store.contacts(url.searchParams.get('customer') ?? null) })
    }
    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    try {
      if (payload?.action === 'delete') {
        const result = store.deleteContact(payload.id)
        if (!result?.usage) return json({ error: 'No such contact.' }, 404)
        if (!result.removed) return json({ error: inUseMessage(result.usage), code: 'in_use', usage: result.usage }, 409)
        return json({ ok: true, removed: result.removed })
      }
      if (payload?.action === 'update') {
        const updated = store.updateContact(payload.id, payload.contact ?? {})
        if (!updated) return json({ error: 'No such contact.' }, 404)
        return json({ ok: true, contact: updated })
      }
      return json({ ok: true, contact: store.createContact(payload?.contact ?? {}) })
    } catch (error) {
      return badRequest(String(error?.message ?? error))
    }
  }


  async function handleAssets(request) {
    const store = await db()
    if (request.method === 'GET') {
      const url = query(request)
      // The history is the reason an asset exists, so it is the same route: one
      // call for the panel that shows what came before.
      const history = url.searchParams.get('history')
      if (history) {
        const detail = store.assetHistory(history)
        if (!detail) return json({ error: 'No such asset.' }, 404)
        return json({ ok: true, ...detail })
      }
      const customer = url.searchParams.get('customer')
      return json({ ok: true, assets: store.assets(customer || null, { search: url.searchParams.get('search') ?? '' }) })
    }
    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    try {
      if (payload?.action === 'delete') {
        const result = store.deleteAsset(payload.id)
        if (!result?.usage) return json({ error: 'No such asset.' }, 404)
        if (!result.removed) return json({ error: inUseMessage(result.usage), code: 'in_use', usage: result.usage }, 409)
        return json({ ok: true, removed: result.removed })
      }
      if (payload?.action === 'update') {
        const updated = store.updateAsset(payload.id, payload.asset ?? {})
        if (!updated) return json({ error: 'No such asset.' }, 404)
        return json({ ok: true, asset: updated })
      }
      const asset = store.createAsset(payload?.asset ?? {})
      return json({ ok: true, asset, created: asset.created === true })
    } catch (error) {
      return badRequest(String(error?.message ?? error))
    }
  }

  async function handleLookups(request) {
    const store = await db()
    if (request.method === 'GET') {
      const domain = query(request).searchParams.get('domain')
      return json({ ok: true, lookups: domain ? { [domain]: store.lookups(domain) } : store.allLookups() })
    }
    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    try {
      if (payload?.action === 'rename') {
        const value = store.renameLookup(payload.domain, payload.value, payload.to)
        if (!value) return badRequest(`"${payload.value}" is not on the ${payload.domain} list.`)
        return json({ ok: true, value, lookups: store.allLookups() })
      }
      if (payload?.action === 'delete') {
        const removed = store.deleteLookup(payload.domain, payload.value)
        return json({ ok: true, removed, lookups: store.allLookups() })
      }
      const value = store.addLookup(payload?.domain, payload?.value, { label: payload?.label, meta: payload?.meta })
      return json({ ok: true, value, lookups: store.allLookups() })
    } catch (error) {
      return badRequest(String(error?.message ?? error))
    }
  }

  // ------------------------------------------------------------ documents

  async function handleDocument(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    // Forgetting a document is a database edit, not a file operation: it must
    // not be gated on the output folder, or the list could never be cleared
    // after the files were moved away.
    if (payload?.action === 'forget') {
      if (!parseId(payload?.number)) return badRequest('A record id is required.')
      const store = await db()
      store.forgetDocument({ number: payload.number, base: payload.base, kind: payload.kind })
      return json({ ok: true })
    }
    const current = await settings()
    const outputRoot = path.resolve(current.outputDir)
    const target = path.resolve(String(payload?.path ?? ''))
    if (!target.startsWith(outputRoot + path.sep)) {
      return json({ error: 'Only generated files in the output folder can be opened.', code: 'outside_output' }, 403)
    }
    if (!await existsFile(target)) return json({ error: `That file is gone: ${path.basename(target)}`, code: 'not_found' }, 404)
    // Revealing a file is a desktop concern: the Host may be headless, so a
    // failure here is a message with the path, never an error.
    if (process.platform === 'win32') {
      execFile('explorer.exe', ['/select,', target], { windowsHide: true }, () => {})
      return json({ ok: true, message: 'Selected in Explorer.' })
    }
    return json({ ok: true, message: `Open this path: ${target}` })
  }

  /** The interpreter, probed (and cached per call) rather than guessed from PATH. */
  let pythonCache = null
  async function python(force = false) {
    if (pythonCache && !force) return pythonCache
    const current = await settings()
    pythonCache = await runtime.probePython({ settings: current, homedir: home })
    return pythonCache
  }

  /** The last server exchange, kept for the page and the timer. */
  let lastExchange = null
  let lastAttempt = 0

  /**
   * The psql install, as the Setup tab watches it. The download takes minutes,
   * so the action returns at once and the row reads this on every refresh;
   * the reverse (one request held open for 400 MB) times out on a slow link.
   */
  let clientInstall = null
  let clientInstalling = false

  function installSnapshot() {
    return clientInstall ? { ...clientInstall } : { state: 'idle' }
  }

  function toolsFolder(current) {
    return path.join(path.dirname(current.dataDir), 'tools')
  }

  async function runClientInstall(current) {
    const toolsDir = toolsFolder(current)
    clientInstall = {
      state: 'running',
      stage: 'downloading',
      received: 0,
      total: PSQL_DIST.bytes,
      startedAt: new Date().toISOString(),
      version: '',
      command: '',
      error: ''
    }
    clientInstalling = true
    try {
      const result = await installPsql({
        toolsDir,
        onProgress: (received, total) => {
          clientInstall.received = received
          clientInstall.total = total || PSQL_DIST.bytes
        },
        onStage: stage => { clientInstall.stage = stage }
      })
      clientInstall = { ...clientInstall, state: 'done', stage: 'done', command: result.command, version: result.version, finishedAt: new Date().toISOString() }
      runtime.log?.(`frommconnect-hub: psql ${result.version} installed at ${result.command}`)
    } catch (error) {
      clientInstall = { ...clientInstall, state: 'failed', stage: 'failed', error: String(error?.message ?? error).slice(0, 300), finishedAt: new Date().toISOString() }
      runtime.log?.(`frommconnect-hub: psql install failed: ${clientInstall.error}`)
    } finally {
      clientInstalling = false
    }
  }

  /**
   * One exchange with the shared server, and the only place that decides whether
   * a failure is news: a workstation that has never reached the server shows the
   * failure on its own Setup row, and the timer retries quietly.
   */
  async function runExchange(settingsNow, password = '') {
    lastAttempt = Date.now()
    const profile = profileFromSettings(settingsNow)
    if (!profile) {
      lastExchange = { ok: false, at: new Date().toISOString(), message: 'Choose "Shared server" and name the server first.' }
      return lastExchange
    }
    const store = await db()
    const exchangeOptions = {
      db: store,
      profile,
      password,
      device: os.hostname(),
      timeoutMs: 20_000
    }
    try {
      lastExchange = await exchangeWithServer(exchangeOptions)
    } catch (error) {
      lastExchange = { ok: false, at: new Date().toISOString(), message: `${error?.message || error}` }
    }
    return lastExchange
  }

  function features() {
    return {
      connection: options.connection !== undefined && options.connection !== null,
      llm: Boolean(options.llm),
      officeKit: Boolean(options.officeKit),
      providers: typeof options.llm?.listProviders === 'function' ? (options.providerCount ?? null) : null,
      // The exchange exists since schema 3: records still go to the local file
      // first, and travel to the shared server when it answers.
      sync: true
    }
  }

  // ------------------------------------------------------------------ state

  async function handleState(request) {
    const current = await settings()
    const version = await fs.readFile(PACKAGE, 'utf8').then(text => JSON.parse(text).version).catch(() => '0.0.0')
    const store = await db()
    const lookups = store.allLookups()
    return json({
      ok: true,
      plugin: { id: PLUGIN_ID, row: ROW_ID, version },
      settings: current,
      settingsFields: SETTING_FIELDS,
      settingGroups: SETTING_GROUPS,
      // Kept for the timer's category list, which wants `{id,label,billable}`;
      // the editable master list is `lookups`.
      timeCategories: lookups.time_category.map(entry => ({
        id: entry.value,
        label: entry.label,
        billable: Boolean(entry.meta?.billable ?? true)
      })),
      lookups,
      stats: store.stats(),
      legacyImport: store.legacyImport ?? null,
      lastExchange,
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
      return json({ ok: true, settings: current, settingsFields: SETTING_FIELDS, settingGroups: SETTING_GROUPS })
    }
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!payload) return badRequest('Expected a JSON object of settings to change.')
    const next = await saveSettings(payload)
    pythonCache = null
    return json({ ok: true, settings: next })
  }

  // ------------------------------------------------------------------ options
  //
  // The provider and model fields are dropdowns, so the page needs the lists the
  // Host already knows. Both are optional services: without `llm` the page falls
  // back to a text field and says why.

  function withDeadline(promise, ms, fallback) {
    let timer
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => resolve(fallback), ms)
    })
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
  }

  async function handleOptions(request) {
    const url = query(request)
    const provider = url.searchParams.get('provider') ?? ''
    const providers = []
    const models = []
    let note = ''
    if (typeof options.llm?.listProviders !== 'function') {
      note = 'No model service in this build.'
    } else {
      try {
        const list = await withDeadline(options.llm.listProviders(), 4000, [])
        for (const entry of Array.isArray(list) ? list : []) providers.push({ value: entry.id, label: entry.name || entry.id })
      } catch (error) {
        note = `Could not read the provider list: ${String(error?.message ?? error).slice(0, 120)}`
      }
    }
    if (provider && typeof options.llm?.listModels === 'function') {
      try {
        const list = await withDeadline(options.llm.listModels(provider), 8000, [])
        for (const entry of Array.isArray(list) ? list : []) models.push({ value: entry.id, label: entry.name || entry.id })
      } catch (error) {
        note = `Could not read models for ${provider}: ${String(error?.message ?? error).slice(0, 120)}`
      }
    }
    return json({ ok: true, providers, models, note })
  }

  // ------------------------------------------------------------------- browse
  //
  // The Host owns the native folder chooser. A remote call cannot open one, so
  // the page asks the route and the route asks the Host. When the service is
  // absent the field stays a text input — typed paths still work.

  async function handleBrowse(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    if (typeof options.directoryPicker?.pick !== 'function') {
      return json({ error: 'This build has no folder chooser. Type the path instead.', code: 'no_picker' }, 501)
    }
    const controller = new AbortController()
    // A native dialog waits on the operator, not on the network. Two minutes is
    // long enough to browse and short enough that a dismissed window does not
    // hold a request open until the page is closed.
    const timer = setTimeout(() => controller.abort(), 120_000)
    try {
      const chosen = await options.directoryPicker.pick(controller.signal)
      if (!chosen) return json({ ok: true, cancelled: true })
      return json({ ok: true, path: chosen })
    } catch (error) {
      return json({ error: String(error?.message ?? error).slice(0, 200), code: 'picker' }, 500)
    } finally {
      clearTimeout(timer)
    }
  }

  // ------------------------------------------------------------------- secret
  //
  // The database password is never part of settings.json and never comes back
  // through the API. The page learns only whether one is stored.

  async function handleSecret(request) {
    if (!options.credentials) return json({ ok: true, configured: false, writable: false, unsupported: true })
    if (request.method === 'GET') {
      try {
        const info = await options.credentials.describe(SECRET_REF)
        return json({ ok: true, configured: Boolean(info?.configured), writable: Boolean(info?.writable) })
      } catch (error) {
        return json({ ok: true, configured: false, writable: false, note: String(error?.message ?? error).slice(0, 120) })
      }
    }
    if (request.method !== 'POST') return json({ error: 'Use GET or POST.' }, 405)
    const payload = await body(request)
    try {
      if (payload?.clear) {
        await options.credentials.unset(SECRET_REF)
        return json({ ok: true, configured: false })
      }
      const value = String(payload?.value ?? '')
      if (!value.trim()) return badRequest('Type the password first.')
      await options.credentials.set(SECRET_REF, value)
      return json({ ok: true, configured: true })
    } catch (error) {
      return json({ error: String(error?.message ?? error).slice(0, 200), code: 'secret' }, 500)
    }
  }

  // ---------------------------------------------------------------- timer

  async function handleTimer(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    if (!parseId(payload?.id)) return badRequest('A record id is required.')
    const kind = kindDir(payload.kind ?? 'call')
    const store = await db()
    const record = kind === 'calls' ? store.call(payload.id) : store.quote(payload.id)
    if (!record) return json({ error: `No ${kind} record with id ${payload.id}.` }, 404)

    const action = payload.action
    if (action === 'start') {
      // The category must be one the list still knows: a running timer that
      // references a renamed category would write an orphan onto the entry.
      const known = store.lookups('time_category')
      const category = known.find(entry => entry.value === payload.category) ?? known[1] ?? known[0]
      if (!category) return json({ error: 'The time category list is empty. Add one in Setup → Lists.', code: 'no_category' }, 409)
      record.timer = {
        startedAt: nowIso(),
        startedAtMs: now(),
        category: category.value,
        billable: payload.billable ?? Boolean(category.meta?.billable ?? true),
        notes: typeof payload.notes === 'string' ? payload.notes : ''
      }
    } else if (action === 'stop') {
      const timer = record.timer
      if (!timer?.startedAtMs) return json({ error: 'No timer is running for this record.' }, 409)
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
    } else if (action === 'manual') {
      // A visit somebody forgot to time on the night. It writes the same
      // start/end pair the timer writes when it stops, so a hand-entered hour
      // and a timed one add up to one total and the report cannot tell them
      // apart - which is the point.
      const built = manualEntry({
        date: payload.date,
        start: payload.start,
        end: payload.end,
        category: payload.category,
        billable: payload.billable,
        notes: payload.notes
      })
      if (!built.ok) return badRequest(built.error)
      const known = store.lookups('time_category')
      const category = known.find(entry => entry.value === built.entry.category)
      if (!category) return badRequest(`"${built.entry.category}" is not on the time category list.`)
      record.timeEntries = Array.isArray(record.timeEntries) ? record.timeEntries : []
      const entry = {
        ...built.entry,
        category: category.value,
        billable: payload.billable === undefined ? Boolean(category.meta?.billable ?? true) : payload.billable !== false
      }
      // An index means "correct this row"; no index means "add one".
      // `Number(null)` is 0, so a missing index has to be excluded explicitly or
      // a second visit silently overwrites the first.
      const given = payload.index
      const index = given === null || given === undefined || given === '' ? Number.NaN : Number(given)
      if (Number.isInteger(index) && index >= 0 && index < record.timeEntries.length) record.timeEntries[index] = entry
      else record.timeEntries.push(entry)
      record.totalMinutes = totalMinutes(record.timeEntries)
    } else if (action === 'entry-delete') {
      const raw = payload.index
      const index = raw === null || raw === undefined || raw === '' ? Number.NaN : Number(raw)
      if (!Number.isInteger(index) || index < 0 || index >= (record.timeEntries ?? []).length) {
        return badRequest('That time entry is no longer there. Reload the call.')
      }
      record.timeEntries.splice(index, 1)
      record.totalMinutes = totalMinutes(record.timeEntries)
    } else {
      return badRequest('action must be "start", "stop", "manual" or "entry-delete".')
    }

    record.updatedAt = nowIso()
    const saved = kind === 'calls' ? store.saveCall(record) : store.saveQuote(record)
    return json({ ok: true, record: saved })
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
    const store = await db()
    const record = store.call(payload.id)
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
      store.recordDraft({ number: record.id, base, files })
      let missingFonts = []
      if (options.officeKit) {
        const pdf = path.join(current.outputDir, `${base}.pdf`)
        try {
          const converted = await runtime.toPdf({ officeKit: options.officeKit, docxPath: out, pdfPath: pdf })
          files.push({ kind: 'pdf', path: pdf })
          store.recordDraft({ number: record.id, base, files: [{ kind: 'pdf', path: pdf }] })
          missingFonts = converted.missingFonts ?? []
        } catch (error) {
          // A failed conversion must not lose the Word file that was written.
          return json({ ok: true, out, files, warnings: [...(result.warnings ?? []), `Word file was written but PDF conversion failed: ${error.message}`], missingFonts }, 200)
        }
      } else {
        files.push({ kind: 'warning', message: 'No PDF converter in this Host; the Word draft was still written.' })
      }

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

    const store = await db()
    const record = store.quote(payload.id)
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
      const saved = store.saveQuote(record)
      return json({ ok: true, record: saved, fields })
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
    const store = await db()
    const record = store.quote(payload.id)
    if (!record) return json({ error: `No quote with id ${payload.id}.` }, 404)
    if (!record.hasContent) return badRequest('Generate the quote text first (Draft with AI), or fill the fields by hand.')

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
      store.recordDraft({ number: record.id, base, files })
      if (options.officeKit) {
        try {
          const pdf = path.join(current.outputDir, `${base}.pdf`)
          await runtime.toPdf({ officeKit: options.officeKit, docxPath: out, pdfPath: pdf })
          files.push({ kind: 'pdf', path: pdf })
          store.recordDraft({ number: record.id, base, files: [{ kind: 'pdf', path: pdf }] })
        } catch (error) {
          return json({ ok: true, out, files, warnings: [...(result.warnings ?? []), `Word file was written but PDF conversion failed: ${error.message}`] })
        }
      } else {
        files.push({ kind: 'warning', message: 'No PDF converter in this Host; the Word draft was still written.' })
      }
      return json({ ok: true, out, files, warnings: result.warnings ?? [] })
    } catch (error) {
      return docxFailure(error)
    }
  }

  // ------------------------------------------------------------ time export

  async function handleTimeExport(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const current = await settings()
    const store = await db()
    const calls = store.calls()
    const categories = new Map(store.lookups('time_category').map(entry => [entry.value, entry.label]))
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
          categories.get(entry.category) ?? entry.category ?? '',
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
    // in a cell as two stray characters. A BOM makes Excel read the file as UTF-8. The alternative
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

    const targetProfile = profileFromSettings(current)
    const database = targetProfile
      ? {
        shared: true,
        driver: targetProfile.driver,
        client: targetProfile.client,
        location: clientLocation(targetProfile),
        // psql is fetchable from the row; sqlcmd is not.
        installable: targetProfile.driver === 'postgres',
        install: installSnapshot()
      }
      : { shared: false, client: driverInfo(current.dbDriver).client }

    const report = buildDependencyReport({
      features: { ...features(), providers: providerCount, model: route ? `${route.provider}/${route.model}` : '' },
      python: probed,
      templates,
      dirs,
      database,
      git: await runtime.probeGit()
    })
    return json({ ok: true, ...report, tools: { install: installSnapshot(), folder: toolsFolder(current) }, settingsFields: SETTING_FIELDS, settingGroups: SETTING_GROUPS, settings: current })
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

  /**
   * The password for the database. Typed value first (the operator testing a
   * connection they have not saved), then the credential store. Never settings.
   */
  async function databasePassword(typed) {
    const given = String(typed ?? '')
    if (given) return given
    if (!options.credentials?.resolve) return ''
    try {
      const resolved = await options.credentials.resolve(SECRET_REF)
      return resolved?.value ?? ''
    } catch {
      return ''
    }
  }

  async function handleAction(request) {
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405)
    const payload = await body(request)
    const current = await settings()
    try {
      return await dispatchAction(payload, current)
    } catch (caught) {
      // A handler that throws used to reach the operator as a bare 400 with no
      // body at all: the one line that says what went wrong was lost.
      return json({ ok: false, code: 'action_failed', error: `That action failed: ${caught?.message ?? caught}` }, 500)
    }
  }

  async function dispatchAction(payload, current) {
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
      case 'install-dbclient': {
        if (current.dbDriver !== 'postgres') {
          return json({
            error: 'This button installs psql, the PostgreSQL client. For SQL Server, install the sqlcmd tools on this PC (they come with the SQL Server tooling) and this row will find them.',
            code: 'unsupported_driver'
          }, 409)
        }
        if (clientInstalling) return json({ ok: true, started: false, install: installSnapshot(), message: 'The client is already downloading.' })
        clientInstall = null
        void runClientInstall(current)
        return json({
          ok: true,
          started: true,
          install: installSnapshot(),
          message: `Downloading the PostgreSQL ${PSQL_DIST.version} client. The row shows progress; this tab refreshes itself.`
        })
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
        // Opening a window is a desktop side effect, so it only happens when the
        // button that means it says so. A stray POST from a stale page gets the
        // path back and nothing else.
        if (payload.launch === true && process.platform === 'win32') {
          execFile('explorer.exe', [target], { windowsHide: true }, () => {})
          return json({ ok: true, path: target, launched: true, message: 'Opened in Explorer.' })
        }
        return json({ ok: true, path: target, launched: false, message: `Copy this path into Explorer: ${target}` })
      }
      case 'prune-documents': {
        const store = await db()
        const dropped = store.pruneDanglingDocuments()
        return json({ ok: true, dropped, message: dropped.length ? `Forgot ${dropped.length} missing file(s).` : 'Every listed file is still on disk.' })
      }
      case 'adopt-documents': {
        const store = await db()
        const { adopted } = store.adoptOutputs(current.outputDir)
        return json({
          ok: true,
          adopted,
          message: adopted ? `Linked ${adopted} file(s) already in the output folder.` : 'Every file in the output folder is already linked.'
        })
      }
      case 'test-database': {
        // The form may hold edits that are not saved yet, so the test runs
        // against what the operator is looking at rather than what is stored.
        const target = profileFromSettings(normalizeSettings({ ...current, ...(payload?.settings ?? {}) }))
        if (!target) return json({ error: 'Choose "Shared server" and name the server first.', code: 'not_configured' }, 409)
        const password = await databasePassword(payload?.password)
        const result = await testConnection(target, { password })
        // A connection that works is also the moment the free-text fields can
        // become choices, so the catalog rides back with the answer instead of
        // costing a second round trip.
        const lists = result.ok || result.code === 'no-database' ? await catalog(target, { password }) : null
        return json({
          ok: result.ok,
          target: {
            driver: target.driver,
            server: target.server,
            port: target.port,
            database: target.database || '(default)',
            user: target.user || 'the Windows account',
            schema: target.schema
          },
          catalog: lists ? { databases: lists.databases, schemas: lists.schemas, servers: lists.servers } : null,
          ...result
        })
      }
      case 'sync-now': {
        if (current.dbMode !== 'server') return json({ error: 'Choose "Shared server" on the Setup tab first.', code: 'not_configured' }, 409)
        if (!profileFromSettings(current)) return json({ error: 'Choose "Shared server" and name the server first.', code: 'not_configured' }, 409)
        const password = await databasePassword(payload?.password)
        const result = await runExchange(current, password)
        return json({ ok: Boolean(result?.ok), sync: result }, result?.ok ? 200 : 502)
      }
      case 'sync-reset': {
        if (current.dbMode !== 'server') return json({ error: 'Choose "Shared server" on the Setup tab first.', code: 'not_configured' }, 409)
        if (!profileFromSettings(current)) return json({ error: 'Choose "Shared server" and name the server first.', code: 'not_configured' }, 409)
        // Offer every row again, then spend one exchange on it: the operator
        // pressed this because the server is missing something it never took.
        const store = await db()
        const cleared = store.resetPushCursors()
        const password = await databasePassword(payload?.password)
        const result = await runExchange(current, password)
        return json({ ok: Boolean(result?.ok), cleared, sync: result }, result?.ok ? 200 : 502)
      }
      case 'database-catalog': {
        const target = profileFromSettings(normalizeSettings({ ...current, ...(payload?.settings ?? {}) }))
        if (!target) return json({ error: 'Choose "Shared server" and name the server first.', code: 'not_configured' }, 409)
        const password = await databasePassword(payload?.password)
        return json(await catalog(target, { password }))
      }
      case 'list-databases': {
        const target = profileFromSettings(normalizeSettings({ ...current, ...(payload?.settings ?? {}) }))
        if (!target) return json({ error: 'Choose "Shared server" and name the server first.', code: 'not_configured' }, 409)
        const password = await databasePassword(payload?.password)
        const result = await listDatabases(target, { password })
        return json({ ok: result.ok, ...result })
      }
      case 'legacy-import': {
        const store = await db()
        return json({ ok: true, result: store.importLegacyJson({
          callsDir: path.join(current.dataDir, 'calls'),
          quotesDir: path.join(current.dataDir, 'quotes'),
          archiveDir: path.join(current.dataDir, 'legacy-json')
        }) })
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
    [ROUTES.rename]: { methods: ['POST'], fetch: handleRename },
    [ROUTES.note]: { methods: ['POST'], fetch: handleNote },
    [ROUTES.customers]: { methods: ['GET', 'POST'], fetch: handleCustomers },
    [ROUTES.contacts]: { methods: ['GET', 'POST'], fetch: handleContacts },
    [ROUTES.assets]: { methods: ['GET', 'POST'], fetch: handleAssets },
    [ROUTES.lookups]: { methods: ['GET', 'POST'], fetch: handleLookups },
    [ROUTES.stats]: { methods: ['GET'], fetch: handleStats },
    [ROUTES.document]: { methods: ['POST'], fetch: handleDocument },
    [ROUTES.timer]: { methods: ['POST'], fetch: handleTimer },
    [ROUTES.polish]: { methods: ['POST'], fetch: handlePolish },
    [ROUTES.report]: { methods: ['POST'], fetch: handleReport },
    [ROUTES.quoteGenerate]: { methods: ['POST'], fetch: handleQuoteGenerate },
    [ROUTES.quoteRender]: { methods: ['POST'], fetch: handleQuoteRender },
    [ROUTES.timeExport]: { methods: ['POST'], fetch: handleTimeExport },
    [ROUTES.file]: { methods: ['GET'], fetch: handleFile },
    [ROUTES.diagnostics]: { methods: ['GET'], fetch: handleDiagnostics },
    [ROUTES.options]: { methods: ['GET'], fetch: handleOptions },
    [ROUTES.browse]: { methods: ['POST'], fetch: handleBrowse },
    [ROUTES.secret]: { methods: ['GET', 'POST'], fetch: handleSecret },
    [ROUTES.action]: { methods: ['POST'], fetch: handleAction }
  }

  return {
    handlers,
    routes: Object.keys(handlers),
    settings,
    saveSettings,
    /**
     * One quiet exchange with the shared server, or null when there is nothing
     * to exchange. Called by the page timer; never throws.
     */
    async syncTick() {
      const current = await settings()
      if (current.dbMode !== 'server' || !current.syncEnabled) return null
      const gap = Math.max(15, Number(current.syncSeconds) || 60) * 1000
      if (lastAttempt && Date.now() - lastAttempt < gap) return null
      return runExchange(current, await databasePassword(''))
    },
    get lastExchange() {
      return lastExchange
    },
    /** Close the database handle. Called from `apply`'s dispose. */
    close() {
      try {
        dbCache?.close()
      } catch {
        // A handle that is already gone must not fail teardown.
      }
      dbCache = null
    },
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
    // AryaCode 0.3.0 mounts the PDF converter as the `officeKit` service (row `office-kit`);
    // hosts before it exposed the same convert() under `officeToPdf`. Take whichever answers.
    officeKit: ctx.get('officeKit', false) ?? ctx.get('officeToPdf', false) ?? undefined,
    agentDefaultModel: ctx.get('agentDefaultModel', false) ?? undefined,
    // Optional: a pass-by-reference Host may not carry either. The Setup tab
    // degrades to a plain text field and a "type the password" path when they
    // are absent, which is why neither is in `inject`.
    credentials: ctx.get('credentials', false) ?? undefined,
    directoryPicker: ctx.get('directoryPickerController', false) ?? undefined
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

  // The database handle is opened lazily by the first route that needs it, so a
  // broken data folder shows up as an error in the page rather than a plugin that
  // fails to load. Dispose closes it.
  ctx.effect(() => () => api.close(), 'frommconnect: database handle')

  // The store-and-forward timer: every syncSeconds (at least 15), while the page
  // is open, push what changed and pull what the others changed. A closed page
  // keeps working; its next exchange catches up.
  try {
    const timer = setInterval(() => {
      api.syncTick()?.catch?.(() => {})
    }, 15_000)
    timer.unref?.()
    const first = setTimeout(() => {
      api.syncTick()?.catch?.(() => {})
    }, 5_000)
    first.unref?.()
    ctx.effect(() => () => {
      clearInterval(timer)
      clearTimeout(first)
    }, 'frommconnect: exchange timer')
  } catch (error) {
    ctx.logger?.warn?.(`frommconnect-hub: exchange timer not started: ${error?.message ?? error}`)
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

