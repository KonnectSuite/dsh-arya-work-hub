#!/usr/bin/env node
// Write the real strings from the hub store to an untracked deny list, so the
// data guard can refuse them by value instead of by shape.
//
// The file this writes (`.data-guard.local.json`) never enters git and never
// ships: it is the one place a real name is allowed to sit, in scratch, on the
// machine that already holds the store. `npm run check` reads it when it is
// there and says so; CI has none and falls back to shapes.
//
// Usage: npm run guard:live [-- <path to hub.sqlite>]

import { writeFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { valueOffenders } from './check-data.mjs'

const storePath = process.argv[2] ||
  path.join(os.homedir(), '.dsh-frommconnect', 'data', 'hub.sqlite')
const target = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..', '.data-guard.local.json')

let DatabaseSync
try {
  ({ DatabaseSync } = await import('node:sqlite'))
} catch (error) {
  console.error('node:sqlite is not available in this Node build; run with --experimental-sqlite')
  process.exit(2)
}

const db = new DatabaseSync(storePath, { readOnly: true })
const out = { customers: [], people: [], assets: [] }
const add = (list, value) => {
  if (!value) return
  const text = String(value).trim()
  if (text.length < 6) return
  if (list.includes(text)) return
  list.push(text)
}

// A default record name is a label, not an identity, and is a common phrase in
// the UI: excluding it avoids flagging every "New customer" button.
const GENERIC = new Set(['new customer', 'new contact', 'new asset'])

for (const row of db.prepare('select name from customers').all()) {
  if (GENERIC.has(String(row.name).toLowerCase())) continue
  add(out.customers, row.name)
}
for (const row of db.prepare('select first_name, last_name, name from contacts').all()) {
  if (row.first_name && row.last_name) add(out.people, `${row.first_name} ${row.last_name}`)
  if (GENERIC.has(String(row.name).toLowerCase())) continue
  add(out.people, row.name)
}
for (const row of db.prepare('select name from assets').all()) add(out.assets, row.name)

writeFileSync(target, JSON.stringify(out, null, 2), 'utf8')

const total = out.customers.length + out.people.length + out.assets.length
console.log(`wrote ${total} values (customers ${out.customers.length}, people ${out.people.length}, assets ${out.assets.length})`)

// Prove the guard refuses one of them without printing any of them.
const sample = [...out.customers, ...out.people, ...out.assets].sort((a, b) => b.length - a.length)[0]
if (sample) {
  const hits = valueOffenders(`const record = '${sample}'`, [{ value: sample, category: 'proof' }])
  console.log(hits.length ? 'PROOF: a live value is caught by the guard' : 'PROOF FAILED: a live value passed')
  if (!hits.length) process.exit(1)
}
console.log('done; now run npm run check')