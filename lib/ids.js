// Record ids and file names for FrommConnect Hub.
//
// Pure module: no `ctx`, no I/O, no clock. The caller supplies the list of ids
// that already exist and the current year, so numbering is crash-safe without
// a counter file: the number is whatever the existing records imply, plus one.

const ID_PATTERN = /^([A-Z0-9-]+?)-(\d{4})-(\d+)$/

/**
 * `SC-2026-008` → `{ prefix: 'SC', year: '2026', number: 8 }`, or null.
 */
export function parseId(id) {
  if (typeof id !== 'string') return null
  const match = ID_PATTERN.exec(id.trim())
  if (!match) return null
  return { prefix: match[1], year: match[2], number: Number(match[3]) }
}

/**
 * The next free id for a prefix and year.
 *
 * Scans existing ids rather than trusting a counter, so a crash between writing
 * a record and updating a counter cannot produce two records with one number.
 * Padding is three digits because that is what the existing service reports use
 * (`SC-2026-008`); it grows naturally past 999.
 */
export function nextId({ prefix, year, existingIds = [] }) {
  const cleanPrefix = String(prefix).toUpperCase()
  let max = 0
  for (const id of existingIds) {
    const parsed = parseId(id)
    if (!parsed || parsed.prefix !== cleanPrefix || parsed.year !== String(year)) continue
    if (parsed.number > max) max = parsed.number
  }
  return `${cleanPrefix}-${year}-${String(max + 1).padStart(3, '0')}`
}

/**
 * Make a string safe to embed in a file name on Windows, macOS and Linux.
 *
 * Windows forbids `\ / : * ? " < > |` and trailing dots/spaces; everything else
 * is collapsed to a hyphen so a customer name like `Example Automation, Inc.`
 * becomes `example-automation-inc`.
 */
export function slug(value, { max = 48 } = {}) {
  const base = String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base.slice(0, max).replace(/-+$/, '') || 'unspecified'
}

/** `SC-2026-008` → `SC-2026-008-service-report`. */
export function reportBaseName(id) {
  return `${id}-service-report`
}

/** `FC-Q-2026-001` + `Example Automation` → `FC-Q-2026-001-example-automation-quote`. */
export function quoteBaseName(id, customer) {
  return `${id}-${slug(customer)}-quote`
}

/**
 * Guard against path escape: a caller must never be able to name a file
 * outside the output folder. Returns the sanitised base name only.
 */
export function safeBaseName(value) {
  const cleaned = String(value ?? '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\.\./g, '')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
  return cleaned || 'document'
}
