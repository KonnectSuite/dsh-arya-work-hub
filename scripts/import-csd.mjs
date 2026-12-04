#!/usr/bin/env node
// Loads the CSD customer data into the register: the CSD number, the payment
// terms, and the address as parts (plus the one line the customer screen
// draws).
//
//   node scripts/import-csd.mjs --csv <file> [--db <hub.sqlite>] [--dry-run]
//                               [--keep-short-name]
//
// Matching is by name, case-insensitive and exact. A guessed or fuzzy match
// would put one customer's CSD number on another customer's record, and a
// wrong number on an invoice is worse than a blank one, so anything that does
// not match by name is reported and skipped.
//
// Notes are never written by this script. The payment terms have a field of
// their own; the register's Notes column stays empty.
//
// Before this field existed the CSD number was kept in "Short name". A row
// whose Short name is exactly the CSD number has that value moved into the new
// field and the Short name cleared, so the number is not shown twice; pass
// --keep-short-name to leave the box alone. The CSV still holds every number,
// so this is reversible.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { openDb } from '../lib/db.js'

function parseCsv(source) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (ch !== '\r') field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter(line => line.some(cell => cell.trim() !== ''))
}

function args(argv) {
  const out = { csv: '', db: '', dryRun: false, keepShortName: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--csv') out.csv = argv[++i] ?? ''
    else if (arg === '--db') out.db = argv[++i] ?? ''
    else if (arg === '--dry-run') out.dryRun = true
    else if (arg === '--keep-short-name') out.keepShortName = true
    else if (arg === '--help' || arg === '-h') out.help = true
  }
  return out
}

const help = `Usage: node scripts/import-csd.mjs --csv <file> [--db <hub.sqlite>] [--dry-run]

  --csv              the CSD export (name,csd_number,csd_name,address_line1,
                     address_line2,city,state,zip,country,payment_terms,source)
  --db               the register to write; default is the one the hub uses here
  --dry-run          say what would change and write nothing
  --keep-short-name  do not clear a Short name that is just the CSD number`

const options = args(process.argv.slice(2))
if (options.help || !options.csv) {
  console.log(help)
  process.exit(options.help ? 0 : 2)
}
if (!fs.existsSync(options.csv)) {
  console.error(`No such file: ${options.csv}`)
  process.exit(2)
}
const dbFile = options.db || path.join(os.homedir(), '.dsh-frommconnect', 'data', 'hub.sqlite')
if (!fs.existsSync(dbFile)) {
  console.error(`No register at ${dbFile}. Point --db at the hub's hub.sqlite.`)
  process.exit(2)
}

const rows = parseCsv(fs.readFileSync(options.csv, 'utf8'))
const header = rows.shift().map(cell => cell.trim().toLowerCase())
const column = name => header.indexOf(name)
for (const needed of ['name', 'csd_number', 'payment_terms', 'address_line1', 'city', 'state', 'zip']) {
  if (column(needed) < 0) {
    console.error(`The CSV has no "${needed}" column; refusing to guess.`)
    process.exit(2)
  }
}
const cell = (line, name) => {
  const at = column(name)
  return at < 0 ? '' : String(line[at] ?? '').trim()
}

const db = openDb(dbFile)
const report = {
  read: rows.length, matched: 0, updated: 0, unchanged: 0,
  movedFromShortName: 0, unmatched: [], nameDiffers: []
}

for (const line of rows) {
  const name = cell(line, 'name')
  if (!name) continue
  const customer = db.findCustomerByName(name)
  if (!customer) { report.unmatched.push(name); continue }
  report.matched += 1

  const csdNumber = cell(line, 'csd_number')
  const patch = {
    csdNumber,
    paymentTerms: cell(line, 'payment_terms'),
    addressLine1: cell(line, 'address_line1'),
    addressLine2: cell(line, 'address_line2'),
    city: cell(line, 'city'),
    state: cell(line, 'state'),
    zip: cell(line, 'zip'),
    country: cell(line, 'country')
  }
  const same = Object.entries(patch).every(([key, value]) => (customer[key] ?? '') === value)
  if (same) { report.unchanged += 1 } else {
    if (!options.dryRun) db.updateCustomer(customer.id, patch)
    report.updated += 1
  }

  if (!options.keepShortName && csdNumber && customer.code === csdNumber) {
    if (!options.dryRun) db.updateCustomer(customer.id, { code: '' })
    report.movedFromShortName += 1
  }

  const csdName = cell(line, 'csd_name')
  if (csdName && csdName.toLowerCase() !== name.toLowerCase()) {
    report.nameDiffers.push({ register: name, csd: csdName })
  }
}

// The one thing this script must never do: put anything in Notes.
const noted = db.raw.prepare("SELECT COUNT(*) AS n FROM customers WHERE notes <> ''").get().n
const addresses = db.raw.prepare("SELECT COUNT(*) AS n FROM customers WHERE address <> ''").get().n
const numbered = db.raw.prepare("SELECT COUNT(*) AS n FROM customers WHERE csd_number <> ''").get().n
const parted = db.raw.prepare("SELECT COUNT(*) AS n FROM customers WHERE address_line1 <> ''").get().n
const total = db.raw.prepare('SELECT COUNT(*) AS n FROM customers').get().n
db.close()

const wrote = options.dryRun ? 'would change' : 'updated'
console.log(`${options.dryRun ? '(dry run) ' : ''}read ${report.read} rows, matched ${report.matched}, ` +
  `${report.updated} ${wrote}, ${report.unchanged} already current`)
if (report.movedFromShortName) {
  console.log(`${report.movedFromShortName} CSD number(s) ${options.dryRun ? 'would move' : 'moved'} out of ` +
    `"Short name" into the CSD number field (pass --keep-short-name to leave them)`)
}
console.log(`register now: ${total} customers, ${numbered} with a CSD number, ${addresses} with an address, ` +
  `${parted} with address parts, ${noted} with notes`)
if (report.unmatched.length) console.log(`no customer with these names: ${report.unmatched.join('; ')}`)
if (report.nameDiffers.length) {
  console.log('names CSD spells differently (left as they are; rename on the screen if you want):')
  for (const pair of report.nameDiffers) console.log(`  ${pair.register}  <-  ${pair.csd}`)
}
if (noted > 0) console.log(`WARNING: ${noted} customers have text in Notes. This script wrote none; it was already there.`)