#!/usr/bin/env node
// Guard against customer data reaching the repository.
//
// The rule this enforces: no real customer belongs in tracked source. Test
// fixtures use invented names, a CSD number of 00000 and an address on
// "1 TEST ST, FICTIONVILLE". This check makes that rule mechanical instead of
// a thing somebody remembers.
//
// It is deliberately built from shapes, never from a list of real values: a
// marker file naming the customers would itself be the leak it is meant to
// prevent. The shapes are:
//
//   * a five-digit code quoted as a string, on a line that also quotes a US
//     state code - the way a CSD number and a state sit side by side in a
//     fixture;
//   * a five-digit value assigned to csdNumber / zip / postalCode;
//   * a customer-export file name, or a database, dump or spreadsheet in the
//     tree at all.
//
// A five-digit value that begins with a zero is the invented form and passes.
// Real CSD numbers do not begin with a zero.

import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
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
  return reasons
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
 * Every offence in the tree: `file:line  reason`, or `file  reason` when the
 * problem is the file itself. An empty list means nothing was found.
 */
export function findOffenders(root = ROOT) {
  const offenders = []
  const files = trackedFiles(root)
  for (const file of files) {
    if (FORBIDDEN_PATH.test(file)) {
      offenders.push(`${file}  a data file in the tree (exports, dumps and spreadsheets stay outside the checkout)`)
      continue
    }
    if (!TEXT_FILE.test(file)) continue
    if (file === 'scripts/check-data.mjs') continue
    let text
    try {
      text = readFileSync(path.join(root, file), 'utf8')
    } catch {
      continue
    }
    text.split(/\r?\n/).forEach((line, index) => {
      for (const reason of lineOffenders(line)) offenders.push(`${file}:${index + 1}  ${reason}`)
    })
  }
  return offenders
}

function main() {
  const offenders = findOffenders()
  if (!offenders.length) {
    console.log('no customer data found in tracked files')
    return 0
  }
  console.error('customer data found in tracked files:\n  ' + offenders.join('\n  '))
  return 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exit(main())
}