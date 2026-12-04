#!/usr/bin/env node
// Guard against customer data reaching the repository or the published package.
//
// The rule this enforces: no real customer belongs in tracked source, and
// nothing that ships may carry one. Test fixtures use invented names, a CSD
// number of 00000 and an address on "1 TEST ST, FICTIONVILLE". This check makes
// that rule mechanical instead of a thing somebody remembers.
//
// It is deliberately built from shapes and from invented placeholders, never
// from a list of real values: a marker file naming the customers would itself
// be the leak it is meant to prevent. The shapes are:
//
//   * a five-digit code quoted as a string, on a line that also quotes a US
//     state code - the way a CSD number and a state sit side by side in a
//     fixture;
//   * a five-digit value assigned to csdNumber / zip / postalCode;
//   * a customer-export file name, or a database, dump or spreadsheet in the
//     tree at all;
//   * a person's name - shape-valid "First Last" - assigned to a name field,
//     unless it is one of the invented placeholders below.
//
// A five-digit value that begins with a zero is the invented form and passes.
// Real CSD numbers do not begin with a zero.
//
// Two things it cannot do by shape alone, and both are covered separately:
//   * a real value that happens to look invented. `scripts/guard-live.mjs`
//     writes the real strings from the hub store to an untracked file
//     (`.data-guard.local.json`), and this check then refuses any of them
//     appearing anywhere in the tree or the package. CI has no such file and
//     skips that pass, which is stated in its output.
//   * the package's own file list: `npm pack` ships what is on disk, not what
//     git tracks, so the packed list is scanned too.

import { execFileSync, execSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

const STATES = new Set(('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN ' +
  'MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC').split(' '))

/** A file that should never be committed: an export, a dump, a spreadsheet. */
const FORBIDDEN_PATH = /\.(csv|sqlite|sqlite3|db|dump|bak|parquet|xlsx|xls)$/i

/** The name of the register's own export. */
const EXPORT_NAME = /workhub-fc[\w.-]*\.csv/i

/** Source text worth scanning; everything else is binary or data. */
const TEXT_FILE = /\.(mjs|cjs|js|jsx|ts|json|md|py|ya?ml|txt|html|css|svg|xml)$/i

/** A five-digit code quoted as a string, and a two-letter state in quotes. */
const QUOTED_FIVE = /['"][1-9]\d{4}['"]/
const QUOTED_STATE = /['"]([A-Z]{2})['"]/g

/** A five-digit value assigned to one of the address or CSD fields. */
const FIVE_TO_FIELD = /(csdNumber|csd_number|zip|postalCode|postal_code)\s*[:=]\s*['"][1-9]\d{4}/i

/** A value assigned to a field that holds a person's name. */
const PERSON_FIELD = /(?:firstName|first_name|lastName|last_name|contact|caller|intakeFrom|intake_from|contactedBy|name)\s*[:=]\s*(['"])([^'"]{3,80})\1/g

/** "First Last", optionally multi-word or hyphenated: the shape of a person. */
const PERSON_SHAPE = /^[A-Z][a-z]+(?:[ .-][A-Z][a-z]+)+$/

/**
 * The invented names this repository's fixtures use. Everything here is
 * fiction; the list exists so a real name in a fixture cannot hide among it.
 */
export const INVENTED_NAMES = new Set([
  'Jane Doe', 'John Doe', 'Ann Doe', 'Mary Ann Doe', 'Doe-Smith',
  'Chris Roe', 'Sam Smith', 'Rosa de la Cruz', 'Acme',
  'Alex Sample', 'Sam Reed', 'Nobody Ltd', 'Qwen Cloud'
])

/** Invented values are allowed to start with this word. */
const INVENTED_PREFIX = 'Example'

export function lineOffenders(line) {
  const reasons = []
  if (EXPORT_NAME.test(line)) reasons.push('names the customer export')
  if (FIVE_TO_FIELD.test(line)) reasons.push('a five-digit CSD number or ZIP in a field, not the invented 00000 form')
  if (QUOTED_FIVE.test(line)) {
    for (const match of line.matchAll(QUOTED_STATE)) {
      if (STATES.has(match[1])) {
        reasons.push('a five-digit code beside a US state: fixture data that is not the invented form')
        break
      }
    }
  }
  for (const match of line.matchAll(PERSON_FIELD)) {
    const value = match[2].trim()
    if (!PERSON_SHAPE.test(value)) continue
    if (value.startsWith(INVENTED_PREFIX)) continue
    if (INVENTED_NAMES.has(value)) continue
    reasons.push('a person-shaped name outside the invented set')
  }
  return reasons
}

/** Every line of `text` that contains one of `values`, by category only. */
export function valueOffenders(text, values) {
  const hits = []
  const lines = text.split(/\r?\n/)
  for (const { value, category } of values) {
    if (!value || value.length < 4) continue
    const needle = value.toLowerCase()
    lines.forEach((line, index) => {
      if (line.toLowerCase().includes(needle)) hits.push({ line: index + 1, category })
    })
  }
  return hits
}

/** The untracked deny list, when this machine has one. Never shipped. */
export function localDeny(root = ROOT) {
  const file = path.join(root, '.data-guard.local.json')
  if (!existsSync(file)) return null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    const values = []
    for (const [category, list] of Object.entries(raw)) {
      if (!Array.isArray(list)) continue
      for (const value of list) values.push({ value: String(value), category })
    }
    return values
  } catch {
    return null
  }
}

function walk(dir, prefix = '') {
  const found = []
  for (const entry of readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const next = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...walk(dir, next))
    else found.push(next)
  }
  return found
}

export function trackedFiles(root = ROOT) {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
      .split('\0').filter(Boolean)
  } catch {
    return walk(root)
  }
}

/**
 * The files `npm pack` would ship. Packing ships what is on disk, so this is
 * the only honest answer to "what does a user download".
 */
export function packedFiles(root = ROOT) {
  try {
    const raw = execSync('npm pack --dry-run --json --ignore-scripts', {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    })
    const start = raw.indexOf('[')
    const end = raw.lastIndexOf(']')
    if (start < 0 || end < 0) return []
    const parsed = JSON.parse(raw.slice(start, end + 1))
    return parsed[0].files.map(entry => entry.path)
  } catch {
    return []
  }
}

/** Where the scan actually looks, so the coverage can be printed and tested. */
export function describeScope(root = ROOT) {
  const files = trackedFiles(root)
  const packed = packedFiles(root)
  const count = (prefix) => files.filter(file => file.startsWith(prefix)).length
  return {
    tracked: files.length,
    packed: packed.length,
    lib: count('lib/'),
    test: count('test/'),
    docs: count('docs/'),
    scripts: count('scripts/'),
    files,
    packedList: packed
  }
}

/**
 * Every offence: `file:line  reason`, or `file  reason` when the problem is the
 * file itself. An empty list means nothing was found.
 */
export function findOffenders(root = ROOT, options = {}) {
  const offenders = []
  const deny = options.denyValues !== undefined ? options.denyValues : localDeny(root)
  const seen = new Set()

  const inspect = (file, label) => {
    if (seen.has(file)) return
    seen.add(file)
    if (FORBIDDEN_PATH.test(file)) {
      offenders.push(`${label}${file}  a data file that would ship (exports, dumps and spreadsheets stay outside the checkout)`)
      return
    }
    if (!TEXT_FILE.test(file)) return
    if (file === 'scripts/check-data.mjs') return
    let text
    try {
      text = readFileSync(path.join(root, file), 'utf8')
    } catch {
      return
    }
    text.split(/\r?\n/).forEach((line, index) => {
      for (const reason of lineOffenders(line)) offenders.push(`${label}${file}:${index + 1}  ${reason}`)
    })
    if (deny && deny.length) {
      for (const hit of valueOffenders(text, deny)) {
        offenders.push(`${label}${file}:${hit.line}  a real value from the hub store (${hit.category})`)
      }
    }
  }

  for (const file of trackedFiles(root)) inspect(file, '')
  for (const file of packedFiles(root)) inspect(file, 'packed: ')
  return offenders
}

function main() {
  const scope = describeScope()
  const deny = localDeny()
  const offenders = findOffenders()
  console.log(`scanned ${scope.tracked} tracked files (lib ${scope.lib}, test ${scope.test}, docs ${scope.docs}, ` +
    `scripts ${scope.scripts}) and ${scope.packed} packed files`)
  console.log(deny ? `live deny list: ${deny.length} values from the hub store` :
    'live deny list: absent, so real values are checked by shape only (run scripts/guard-live.mjs to add one)')
  if (!offenders.length) {
    console.log('no customer data found in tracked files or in the package')
    return 0
  }
  console.error('customer data found:\n  ' + offenders.join('\n  '))
  return 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(main())
}