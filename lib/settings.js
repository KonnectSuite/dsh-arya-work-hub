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
  pythonPath: ''
})

export const BOUNDS = Object.freeze({
  maxTokens: { min: 512, max: 32768 }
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
    pythonPath: text(source, 'pythonPath', '')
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
 */
export const SETTING_FIELDS = Object.freeze([
  { key: 'technician', label: 'Technician name', kind: 'text', hint: 'Pre-filled on every service report.' },
  { key: 'billingEntity', label: 'Billing entity', kind: 'text', hint: 'Appears in quotes as the provider and the payee.' },
  { key: 'reportPrefix', label: 'Service report number prefix', kind: 'text', hint: 'SC → SC-2026-008.' },
  { key: 'quotePrefix', label: 'Quote number prefix', kind: 'text', hint: 'FC-Q → FC-Q-2026-001.' },
  { key: 'paymentSchedule', label: 'Default payment schedule', kind: 'text' },
  { key: 'terms', label: 'Default terms', kind: 'text' },
  { key: 'provider', label: 'Model provider', kind: 'text', hint: 'Leave blank to follow the chat model.' },
  { key: 'model', label: 'Model', kind: 'text', hint: 'Leave blank to follow the chat model.' },
  { key: 'maxTokens', label: 'Max tokens per AI call', kind: 'number', min: BOUNDS.maxTokens.min, max: BOUNDS.maxTokens.max },
  { key: 'pythonPath', label: 'Python interpreter (optional)', kind: 'path', hint: 'Blank means auto-detect. Only set this if detection picks the wrong one.' },
  { key: 'templateDir', label: 'Template folder', kind: 'path', hint: 'Where the two .docx templates live. Edit or replace the files there.' },
  { key: 'outputDir', label: 'Output folder', kind: 'path', hint: 'Generated .docx and .pdf land here.' },
  { key: 'dataDir', label: 'Data folder', kind: 'path', hint: 'Service call and quote records, one JSON file each.' }
])
