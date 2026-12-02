// Settings for FrommConnect Hub.
//
// Settings live in a JSON file the plugin owns (`~/.dsh-frommconnect/settings.json`)
// and are edited from the plugin's own Setup tab, not from the Plugins → Configure
// row. Two reasons, both learned from watching non-engineers use this kind of tool:
//   * the row's configuration is a 90 KB YAML file that everyone shares, and a
//     misplaced indent there takes unrelated plugins down with it;
//   * the fields here are per-company deployment values (billing entity, folder
//     paths) that change more often than a code release.
//
// The deviation from the usual Cordis pattern is deliberate: `Config` schemas are
// for values the Host validates, and every value below is validated here instead,
// in a module that can be unit-tested without a runtime.

import os from 'node:os'
import path from 'node:path'

export const PLUGIN_ID = '@aryacode/dsh-arya-frommconnect-hub'
export const ROW_ID = 'frommconnect-hub'
export const SIDEBAR_ID = 'frommconnect'

/** Where settings, records, templates and generated documents live by default. */
export const DEFAULT_ROOT = (home = os.homedir()) => path.join(home, '.dsh-frommconnect')

export const DEFAULTS = Object.freeze({
  rootDir: '',
  templateDir: '',
  dataDir: '',
  outputDir: '',
  reportTemplate: 'Service Report Template.docx',
  quoteTemplate: 'Project Quote Template.docx',
  technician: 'Kim Phung',
  billingEntity: 'FrommConnect',
  reportPrefix: 'SC',
  quotePrefix: 'FC-Q',
  paymentSchedule: '50% upon project kickoff; 50% upon project completion and acceptance',
  terms: 'Net 30 days from invoice date',
  provider: '',
  model: '',
  maxTokens: 4096,
  pythonPath: '',
  // Team database. Local mode is the default and the fallback: a workstation
  // that cannot reach the server keeps working on its own file and hands over
  // what it did when the LAN comes back.
  dbMode: 'local',
  dbDriver: 'sqlserver',
  dbServer: '',
  dbPort: '',
  dbName: '',
  dbUser: '',
  dbSchema: '',
  dbClientPath: '',
  dbEncrypt: true,
  syncEnabled: true,
  syncSeconds: 300
})

export const BOUNDS = Object.freeze({
  maxTokens: { min: 512, max: 32768 },
  dbPort: { min: 1, max: 65535 },
  syncSeconds: { min: 30, max: 86_400 }
})

/**
 * Expand `~`, `$HOME` and `%USERPROFILE%` so a path copied from Explorer or from
 * a bash prompt both work. Relative paths are resolved against the plugin root.
 */
export function expandPath(value, { home = os.homedir(), base = DEFAULT_ROOT() } = {}) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  let expanded = raw
  if (expanded.startsWith('~')) {
    expanded = path.join(home, expanded.slice(1).replace(/^[\\/]+/, ''))
  } else if (/^%USERPROFILE%/i.test(expanded)) {
    expanded = path.join(home, expanded.replace(/^%USERPROFILE%/i, '').replace(/^[\\/]+/, ''))
  } else if (expanded.startsWith('$HOME')) {
    expanded = path.join(home, expanded.slice(5).replace(/^[\\/]+/, ''))
  }
  return path.isAbsolute(expanded) ? expanded : path.resolve(base, expanded)
}

function text(input, key, fallback) {
  const value = input?.[key]
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  return trimmed || fallback
}

function integer(input, key, fallback, bounds) {
  const raw = input?.[key]
  // `Number('')` is 0, which the clamp below would silently turn into the
  // minimum. A settings file that simply omits the key must keep the default.
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return fallback
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (!Number.isFinite(value)) return fallback
  const clamped = Math.min(bounds.max, Math.max(bounds.min, Math.round(value)))
  return clamped
}

/** A number that is allowed to be blank, kept as text so the field round-trips. */
function optionalInteger(input, key, bounds) {
  const raw = input?.[key]
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return ''
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (!Number.isFinite(value)) return ''
  return String(Math.min(bounds.max, Math.max(bounds.min, Math.round(value))))
}

function flag(input, key, fallback) {
  const raw = input?.[key]
  if (raw === undefined || raw === null || raw === '') return fallback
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'number') return raw !== 0
  return !/^(false|no|off|0)$/i.test(String(raw).trim())
}

function oneOf(input, key, allowed, fallback) {
  const value = String(input?.[key] ?? '').trim()
  return allowed.includes(value) ? value : fallback
}

/**
 * Merge a partial settings object with the defaults, resolve every path, and
 * clamp numbers. Safe on `undefined`, on a plain object, and on anything the
 * settings file happened to contain.
 */
export function normalizeSettings(input, { home = os.homedir() } = {}) {
  const source = input && typeof input === 'object' ? input : {}
  const rootDir = expandPath(text(source, 'rootDir', ''), { home }) || DEFAULT_ROOT(home)

  const settings = {
    rootDir,
    templateDir: expandPath(text(source, 'templateDir', ''), { home, base: rootDir }) || path.join(rootDir, 'templates'),
    dataDir: expandPath(text(source, 'dataDir', ''), { home, base: rootDir }) || path.join(rootDir, 'data'),
    outputDir: expandPath(text(source, 'outputDir', ''), { home, base: rootDir }) || path.join(rootDir, 'output'),
    reportTemplate: text(source, 'reportTemplate', DEFAULTS.reportTemplate),
    quoteTemplate: text(source, 'quoteTemplate', DEFAULTS.quoteTemplate),
    technician: text(source, 'technician', DEFAULTS.technician),
    billingEntity: text(source, 'billingEntity', DEFAULTS.billingEntity),
    reportPrefix: text(source, 'reportPrefix', DEFAULTS.reportPrefix).toUpperCase(),
    quotePrefix: text(source, 'quotePrefix', DEFAULTS.quotePrefix).toUpperCase(),
    paymentSchedule: text(source, 'paymentSchedule', DEFAULTS.paymentSchedule),
    terms: text(source, 'terms', DEFAULTS.terms),
    provider: text(source, 'provider', ''),
    model: text(source, 'model', ''),
    maxTokens: integer(source, 'maxTokens', DEFAULTS.maxTokens, BOUNDS.maxTokens),
    pythonPath: text(source, 'pythonPath', ''),
    dbMode: oneOf(source, 'dbMode', ['local', 'server'], DEFAULTS.dbMode),
    dbDriver: oneOf(source, 'dbDriver', ['sqlserver', 'postgres'], DEFAULTS.dbDriver),
    dbServer: text(source, 'dbServer', '').replace(/^tcp:/i, ''),
    dbPort: optionalInteger(source, 'dbPort', BOUNDS.dbPort),
    dbName: text(source, 'dbName', ''),
    dbUser: text(source, 'dbUser', ''),
    dbSchema: text(source, 'dbSchema', ''),
    dbClientPath: text(source, 'dbClientPath', ''),
    dbEncrypt: flag(source, 'dbEncrypt', DEFAULTS.dbEncrypt),
    syncEnabled: flag(source, 'syncEnabled', DEFAULTS.syncEnabled),
    syncSeconds: integer(source, 'syncSeconds', DEFAULTS.syncSeconds, BOUNDS.syncSeconds)
  }
  return settings
}

/** Absolute path to a template: an absolute setting wins, else the template folder. */
export function resolveTemplate(settings, which) {
  const name = which === 'quote' ? settings.quoteTemplate : settings.reportTemplate
  return path.isAbsolute(name) ? name : path.join(settings.templateDir, name)
}

/** The settings file location, derived from the root folder. */
export function settingsFile(settings) {
  return path.join(settings.rootDir, 'settings.json')
}

/**
 * Fields shown in the Setup tab. Kept as data so the UI renders a form instead
 * of a pile of inputs, and so a test can assert every setting is reachable.
 *
 * `kind` is a contract with the renderer, not a decoration:
 *   text      one line
 *   textarea  a paragraph (payment schedule, terms)
 *   number    bounded; `nullable` allows an empty value
 *   path      a folder, with a Browse button
 *   choice    one of `options` (static) or `optionsFrom` (fetched: providers, models)
 *   secret    never rendered back; the value lives in the credential store
 */
export const SETTING_FIELDS = Object.freeze([
  { key: 'technician', label: 'Technician name', kind: 'text', group: 'documents', hint: 'Pre-filled on every service report.' },
  { key: 'billingEntity', label: 'Billing entity', kind: 'text', group: 'documents', hint: 'Appears in quotes as the provider and the payee.' },
  { key: 'reportPrefix', label: 'Service report number prefix', kind: 'text', group: 'documents', hint: 'SC → SC-2026-008.' },
  { key: 'quotePrefix', label: 'Quote number prefix', kind: 'text', group: 'documents', hint: 'FC-Q → FC-Q-2026-001.' },
  { key: 'paymentSchedule', label: 'Default payment schedule', kind: 'textarea', group: 'documents', wide: true },
  { key: 'terms', label: 'Default terms', kind: 'textarea', group: 'documents', wide: true },

  { key: 'provider', label: 'Model provider', kind: 'choice', group: 'ai', optionsFrom: 'providers', allowBlank: true, blankLabel: 'Follow the chat model', hint: 'Leave blank to use whichever model the chat is on.' },
  { key: 'model', label: 'Model', kind: 'choice', group: 'ai', optionsFrom: 'models', allowBlank: true, blankLabel: 'Follow the chat model', dependsOn: 'provider', hint: 'Listed from the provider, so a model that exists elsewhere cannot be typed in by mistake.' },
  { key: 'maxTokens', label: 'Max tokens per AI call', kind: 'number', group: 'ai', min: BOUNDS.maxTokens.min, max: BOUNDS.maxTokens.max },

  { key: 'templateDir', label: 'Template folder', kind: 'path', group: 'paths', hint: 'Where the two .docx templates live. Edit or replace the files there.' },
  { key: 'outputDir', label: 'Output folder', kind: 'path', group: 'paths', hint: 'Generated .docx and .pdf land here.' },
  { key: 'dataDir', label: 'Data folder', kind: 'path', group: 'paths', hint: 'The local database (hub.sqlite) and the one-time import of older JSON records.' },
  { key: 'pythonPath', label: 'Python interpreter (optional)', kind: 'path', group: 'paths', browse: false, hint: 'Blank means auto-detect. Only set this if detection picks the wrong one.' },

  { key: 'dbMode', label: 'Where records live', kind: 'choice', group: 'database', options: [
    { value: 'local', label: 'This computer only' },
    { value: 'server', label: 'Shared server' }
  ], hint: 'Local always works. Shared adds the team list when the server is reachable.' },
  { key: 'dbDriver', label: 'Server type', kind: 'choice', group: 'database', options: [
    { value: 'sqlserver', label: 'SQL Server' },
    { value: 'postgres', label: 'PostgreSQL' }
  ], hint: 'Only used in shared mode.' },
  { key: 'dbServer', label: 'Server', kind: 'text', group: 'database', hint: 'MACHINE or MACHINE\\INSTANCE for SQL Server; a host name for PostgreSQL.' },
  { key: 'dbPort', label: 'Port (optional)', kind: 'number', group: 'database', nullable: true, min: BOUNDS.dbPort.min, max: BOUNDS.dbPort.max, hint: 'Blank uses 1433 for SQL Server, 5432 for PostgreSQL. A named instance finds its own port.' },
  { key: 'dbName', label: 'Database', kind: 'text', group: 'database', hint: 'The one database every workstation points at. Create it once.' },
  { key: 'dbUser', label: 'User name (optional)', kind: 'text', group: 'database', hint: 'Blank signs in as the Windows account (SQL Server only).' },
  { key: 'dbSchema', label: 'Schema (optional)', kind: 'text', group: 'database', hint: 'Blank uses dbo on SQL Server, public on PostgreSQL.' },
  { key: 'dbClientPath', label: 'Database client (optional)', kind: 'path', group: 'database', hint: 'The folder holding psql.exe or sqlcmd.exe (a folder with bin\\ inside works too). Blank looks in the plugin tools folder, then on PATH.' },
  { key: 'dbEncrypt', label: 'Encrypt the connection', kind: 'choice', group: 'database', boolean: true, options: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' }
  ], hint: 'Turn this off only when the server has a self-signed certificate on a LAN you own.' },

  { key: 'syncEnabled', label: 'Sync with the shared server', kind: 'choice', group: 'sync', boolean: true, options: [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' }
  ], hint: 'Work is saved locally first, so a lost connection never loses an edit.' },
  { key: 'syncSeconds', label: 'Sync every', kind: 'number', group: 'sync', min: BOUNDS.syncSeconds.min, max: BOUNDS.syncSeconds.max, hint: 'Seconds between attempts while the server is reachable.' }
])

/** Section order and copy for the Setup tab. */
export const SETTING_GROUPS = Object.freeze([
  { id: 'documents', label: 'Documents', hint: 'What a generated report and quote say about you.' },
  { id: 'ai', label: 'Model', hint: 'Which model polishes notes and drafts quotes.' },
  { id: 'paths', label: 'Folders', hint: 'Where templates, records and generated files live on this computer.' },
  { id: 'database', label: 'Team database', hint: 'Leave this on "This computer only" and the hub still works. Point it at the shop server to share one list.' },
  { id: 'sync', label: 'Sync', hint: 'How this computer hands work to the shared server and picks up everyone else\'s.' }
])
