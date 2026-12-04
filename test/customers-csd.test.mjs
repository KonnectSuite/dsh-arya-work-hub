// The CSD fields a customer gained, the migration that fills their address
// parts from the one line the register already held, and the defect they
// replace: a "Short name" written under the key `code` and read on screen
// under the key `shortName`, so a saved value rendered as an empty box.
//
// Names here are invented, like every fixture in this repo: the rule is that
// no real customer appears in tracked source.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'

import { composeAddress, openDb, SCHEMA_VERSION, splitAddress } from '../lib/db.js'
import { createApi, ROUTES } from '../index.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

/**
 * A store in a throwaway folder. The close is registered in the same hook as
 * the cleanup: on Windows the folder cannot be removed while SQLite still holds
 * the file, and the hooks run in the order they were added.
 */
async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-csd-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

/** A database shaped like schema 3, before a customer had CSD fields. */
function legacyDatabase(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX customers_name ON customers (lower(name));
  `)
  db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '3')").run()
  db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', '2026-01-01T00:00:00.000Z')").run()
  db.prepare(`INSERT INTO customers (id, name, code, address, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    'cus-legacy', 'Example Foods', '00000',
    'PO BOX 100, 1 TEST ST, FICTIONVILLE, PA 00000', '',
    '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')
  db.close()
}

test('a one-line address splits into the parts the register needed', () => {
  assert.deepEqual(splitAddress('PO BOX 100, 1 TEST ST, FICTIONVILLE, PA 00000'), {
    line1: 'PO BOX 100', line2: '1 TEST ST', city: 'FICTIONVILLE', state: 'PA', zip: '00000', country: ''
  })
  assert.deepEqual(splitAddress('1 EXAMPLE RD, TESTVILLE, PA 00000-0000'), {
    line1: '1 EXAMPLE RD', line2: '', city: 'TESTVILLE', state: 'PA', zip: '00000-0000', country: ''
  })
})

test('an address it cannot read is kept as a line rather than guessed at', () => {
  assert.equal(splitAddress('Bay 4, Industrial Park, Ontario, Canada'), null)
  assert.equal(splitAddress('Loading dock 2'), null)
  assert.equal(splitAddress(''), null)
})

test('the line the page draws is rebuilt from the parts', () => {
  assert.equal(composeAddress({
    line1: 'PO BOX 100', line2: '1 TEST ST', city: 'FICTIONVILLE', state: 'PA', zip: '00000'
  }), 'PO BOX 100, 1 TEST ST, FICTIONVILLE, PA 00000')
  // A country other than the United States is kept; "USA" is not printed.
  assert.equal(composeAddress({ line1: '1 Main St', city: 'Toronto', state: 'ON', zip: 'M5V', country: 'Canada' }),
    '1 Main St, Toronto, ON M5V, Canada')
  assert.equal(composeAddress({ line1: '1 Main St', city: 'Springfield', state: 'PA', zip: '00000', country: 'USA' }),
    '1 Main St, Springfield, PA 00000')
})

test('an installed database gains the CSD fields, with its addresses already in them', dbSkip, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-csd-legacy-'))
  const file = path.join(dir, 'hub.sqlite')
  legacyDatabase(file)
  const db = openDb(file)
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const customer = db.customer('cus-legacy')
  assert.equal(customer.csdNumber, '')
  assert.equal(customer.paymentTerms, '')
  assert.equal(customer.addressLine1, 'PO BOX 100')
  assert.equal(customer.addressLine2, '1 TEST ST')
  assert.equal(customer.city, 'FICTIONVILLE')
  assert.equal(customer.state, 'PA')
  assert.equal(customer.zip, '00000')
  // The line the page draws is untouched, and the fields derived from it are
  // not dressed up as an edit: re-stamping would push every record to the server.
  assert.equal(customer.address, 'PO BOX 100, 1 TEST ST, FICTIONVILLE, PA 00000')
  assert.equal(customer.updatedAt, '2026-01-02T00:00:00.000Z')
  // A number that lived in Short name stays exactly where it was.
  assert.equal(customer.code, '00000')
  assert.equal(customer.notes, '')
  assert.equal(db.meta('schema_version'), String(SCHEMA_VERSION))
})

test('CSD number and payment terms are fields of their own, and notes stay empty', dbSkip, async t => {
  const db = await tempStore(t)

  const created = db.createCustomer({
    name: 'Example Metals', code: 'EMET', csdNumber: '00000', paymentTerms: 'T000 - N00',
    addressLine1: 'PO BOX 200', city: 'TESTVILLE', state: 'PA', zip: '00000-0000'
  })
  assert.equal(created.csdNumber, '00000')
  assert.equal(created.paymentTerms, 'T000 - N00')
  assert.equal(created.code, 'EMET')
  assert.equal(created.address, 'PO BOX 200, TESTVILLE, PA 00000-0000')
  assert.equal(created.notes, '')

  // Editing one part recomposes the line and leaves the other fields alone.
  const edited = db.updateCustomer(created.id, { ...created, city: 'TESTVILLE TOWNSHIP' })
  assert.equal(edited.city, 'TESTVILLE TOWNSHIP')
  assert.equal(edited.address, 'PO BOX 200, TESTVILLE TOWNSHIP, PA 00000-0000')
  assert.equal(edited.csdNumber, '00000')
  assert.equal(edited.notes, '')
})

test('a customer given only a line gets the parts split out of it', dbSkip, async t => {
  const db = await tempStore(t)

  const created = db.createCustomer({
    name: 'Example Castings', address: 'PO BOX 300, FICTIONVILLE, PA 00000'
  })
  assert.equal(created.addressLine1, 'PO BOX 300')
  assert.equal(created.city, 'FICTIONVILLE')
  assert.equal(created.state, 'PA')
  assert.equal(created.zip, '00000')
})

test('the register can be searched by CSD number', dbSkip, async t => {
  const db = await tempStore(t)
  db.createCustomer({ name: 'Example Metals', csdNumber: '00000' })
  db.createCustomer({ name: 'Example Castings', csdNumber: '00002' })

  assert.deepEqual(db.customers({ search: '00000' }).map(row => row.name), ['Example Metals'])
  assert.deepEqual(db.customers({ search: 'castings' }).map(row => row.name), ['Example Castings'])
})

test('the shared record carries the CSD fields and the address parts', dbSkip, async t => {
  const db = await tempStore(t)
  const created = db.createCustomer({
    name: 'Example Foods', csdNumber: '00002', paymentTerms: 'T001 - P00',
    addressLine1: 'PO BOX 100', addressLine2: '1 TEST ST', city: 'FICTIONVILLE', state: 'PA', zip: '00000'
  })
  const payload = db.syncPayload('customers', created.id)
  assert.equal(payload.csdNumber, '00002')
  assert.equal(payload.paymentTerms, 'T001 - P00')
  assert.equal(payload.addressLine1, 'PO BOX 100')
  assert.equal(payload.addressLine2, '1 TEST ST')
  assert.equal(payload.city, 'FICTIONVILLE')
  assert.equal(payload.state, 'PA')
  assert.equal(payload.zip, '00000')
  assert.equal(payload.notes, '')
})

test('a customer travels to another workstation with its CSD fields intact', dbSkip, async t => {
  const source = await tempStore(t)
  const target = await tempStore(t)
  const created = source.createCustomer({
    name: 'Example Metals', code: 'EMET', csdNumber: '00000', paymentTerms: 'T000 - N00',
    addressLine1: 'PO BOX 200', city: 'TESTVILLE', state: 'PA', zip: '00000-0000'
  })

  const changed = source.syncChanges('customers', '')
  assert.ok(changed.some(row => row.id === created.id), 'the new customer is offered to the exchange')
  for (const row of changed) target.syncApply('customers', row)

  const arrived = target.customer(created.id)
  assert.equal(arrived.csdNumber, '00000')
  assert.equal(arrived.paymentTerms, 'T000 - N00')
  assert.equal(arrived.code, 'EMET')
  assert.equal(arrived.addressLine1, 'PO BOX 200')
  assert.equal(arrived.city, 'TESTVILLE')
  assert.equal(arrived.state, 'PA')
  assert.equal(arrived.zip, '00000-0000')
  assert.equal(arrived.address, 'PO BOX 200, TESTVILLE, PA 00000-0000')
  assert.equal(arrived.notes, '')
})

test('the route the customer screen reads returns the fields it draws', dbSkip, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-csd-api-'))
  let stored = null
  const api = createApi({
    paths: { here: path.resolve(import.meta.dirname, '..'), home: dir },
    settingsStore: { read: async () => stored, write: async value => { stored = value } },
    runtime: {}
  })
  t.after(async () => {
    api.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const dataDir = path.join(dir, 'data')
  await fs.mkdir(dataDir, { recursive: true })
  await api.saveSettings({ dataDir, outputDir: path.join(dir, 'output'), templateDir: path.join(dir, 'templates') })

  const post = body => new Request(`http://localhost${ROUTES.customers}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  })
  const created = await (await api.invoke(ROUTES.customers, post({
    customer: {
      name: 'Example Foods', code: 'EFOO', csdNumber: '00002', paymentTerms: 'T001 - P00',
      addressLine1: 'PO BOX 100', addressLine2: '1 TEST ST', city: 'FICTIONVILLE', state: 'PA', zip: '00000'
    }
  }))).json()
  assert.equal(created.ok, true)
  assert.equal(created.customer.csdNumber, '00002')
  assert.equal(created.customer.address, 'PO BOX 100, 1 TEST ST, FICTIONVILLE, PA 00000')
  assert.equal(created.customer.notes, '')

  const list = await (await api.invoke(ROUTES.customers,
    new Request(`http://localhost${ROUTES.customers}`))).json()
  const row = list.customers.find(entry => entry.name === 'Example Foods')
  // Every key the customer screen binds to, present and filled.
  for (const key of ['code', 'csdNumber', 'paymentTerms', 'addressLine1', 'addressLine2', 'city', 'state', 'zip', 'country', 'address', 'notes']) {
    assert.equal(typeof row[key], 'string', `${key} is missing from the row the screen reads`)
  }
  assert.equal(row.code, 'EFOO')
  assert.equal(row.csdNumber, '00002')
  assert.equal(row.paymentTerms, 'T001 - P00')
  assert.equal(row.city, 'FICTIONVILLE')
})