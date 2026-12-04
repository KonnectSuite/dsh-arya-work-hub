// The database on its own: the migration path an installed copy walks through,
// and the fields a quote gained when intake was moved beyond service calls.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'

import { openDb, SCHEMA_VERSION } from '../lib/db.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

async function tempDb(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-db-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return path.join(dir, 'hub.sqlite')
}

test('a quote remembers the request that started it', dbSkip, async t => {
  const file = await tempDb(t)
  const db = openDb(file)
  const saved = db.saveQuote({
    id: 'FC-Q-2026-001',
    customer: 'Riverbend Packaging Co.',
    intakeFrom: 'Alex Sample',
    intakeReceivedOn: '2026-11-18',
    intakeNotes: 'Called about the EXAMPLEDIM dashboards. Wants pricing before the budget review.'
  })
  assert.equal(saved.intakeFrom, 'Alex Sample')
  assert.equal(saved.intakeReceivedOn, '2026-11-18')
  assert.match(saved.intakeNotes, /budget review/)
  db.close()

  const reopened = openDb(file)
  const quote = reopened.quote('FC-Q-2026-001')
  assert.equal(quote.intakeFrom, 'Alex Sample')
  assert.equal(quote.intakeNotes, 'Called about the EXAMPLEDIM dashboards. Wants pricing before the budget review.')
  reopened.close()
})

test('an installed database gains the quote intake columns on open', dbSkip, async t => {
  const file = await tempDb(t)
  const db = openDb(file)
  assert.equal(db.meta('schema_version'), String(SCHEMA_VERSION))
  db.saveQuote({ id: 'FC-Q-2026-002', customer: 'Acme Foods' })
  db.close()

  // Rewind to what a 1.1.0 file looks like: no intake columns, no tombstones, version 1.
  const raw = new DatabaseSync(file)
  raw.exec('ALTER TABLE quotes DROP COLUMN intake_notes')
  raw.exec('ALTER TABLE quotes DROP COLUMN intake_received_on')
  raw.exec('ALTER TABLE quotes DROP COLUMN intake_from')
  raw.prepare("UPDATE meta SET value = '1' WHERE key = 'schema_version'").run()
  raw.close()

  const migrated = openDb(file)
  assert.equal(migrated.meta('schema_version'), String(SCHEMA_VERSION))
  const quote = migrated.quote('FC-Q-2026-002')
  assert.equal(quote.intakeFrom, '')
  assert.equal(quote.intakeReceivedOn, '')
  assert.equal(quote.intakeNotes, '')

  migrated.saveQuote({ ...quote, intakeNotes: 'back again' })
  assert.equal(migrated.quote('FC-Q-2026-002').intakeNotes, 'back again')
  migrated.close()
})

test('a document group lists the Word file before the PDF made from it', dbSkip, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-docs-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  db.saveCall({ id: 'SC-2026-008', customer: 'Acme Foods' })

  const docx = path.join(dir, 'SC-2026-008-service-report.docx')
  const pdf = path.join(dir, 'SC-2026-008-service-report.pdf')
  await fs.writeFile(docx, 'docx')
  await fs.writeFile(pdf, 'pdf')

  // The PDF is written second, so it carries the later timestamp - and the page
  // still has to offer the Word file first, because that is the one to edit.
  db.recordDocument({ number: 'SC-2026-008', base: 'SC-2026-008-service-report', kind: 'docx', filePath: docx })
  await new Promise(resolve => setTimeout(resolve, 5))
  db.recordDocument({ number: 'SC-2026-008', base: 'SC-2026-008-service-report', kind: 'pdf', filePath: pdf })

  const [group] = db.call('SC-2026-008').files
  assert.deepEqual(group.files.map(file => file.kind), ['docx', 'pdf'])

  // A newer group still sorts above it, whichever file inside it is newest.
  const newer = path.join(dir, 'SC-2026-008-quote.docx')
  await fs.writeFile(newer, 'docx')
  db.recordDocument({ number: 'SC-2026-008', base: 'SC-2026-008-second', kind: 'docx', filePath: newer })
  assert.deepEqual(db.call('SC-2026-008').files.map(g => g.base), ['SC-2026-008-second', 'SC-2026-008-service-report'])
  db.close()
})
test('a customer that a quote still names cannot be deleted', dbSkip, async t => {
  const file = await tempDb(t)
  const db = openDb(file)
  const customer = db.createCustomer({ name: 'Example Automation' })
  db.saveQuote({ id: 'FC-Q-2026-001', customer: 'Example Automation' })

  const refused = db.deleteCustomer(customer.id)
  assert.equal(refused.removed, null)
  assert.deepEqual(refused.usage.quotes, ['FC-Q-2026-001'])
  assert.ok(db.customer(customer.id), 'the row is still there')
  db.close()
})

test('a customer nothing points at goes, and its contacts go with it', dbSkip, async t => {
  const file = await tempDb(t)
  const db = openDb(file)
  const customer = db.createCustomer({ name: 'Nobody Ltd' })
  const contact = db.createContact({ customerId: customer.id, name: 'Sam Reed' })

  const done = db.deleteCustomer(customer.id)
  assert.equal(done.removed.name, 'Nobody Ltd')
  assert.equal(db.customer(customer.id), null)
  assert.deepEqual(db.contacts(customer.id), [])

  // Both rows are tombstones for the exchange: a delete has to travel too.
  const customers = db.syncChanges('customers', '1970-01-01T00:00:00.000Z')
  const contacts = db.syncChanges('contacts', '1970-01-01T00:00:00.000Z')
  assert.ok(customers.some(row => row.id === customer.id && row.deleted))
  assert.ok(contacts.some(row => row.id === contact.id && row.deleted))
  db.close()
})

test('a contact that a call still names cannot be deleted', dbSkip, async t => {
  const file = await tempDb(t)
  const db = openDb(file)
  const customer = db.createCustomer({ name: 'Example Automation' })
  const contact = db.createContact({ customerId: customer.id, name: 'Alex Sample' })
  db.saveCall({ id: 'SC-2026-008', customer: 'Example Automation', contact: 'Alex Sample' })

  const refused = db.deleteContact(contact.id)
  assert.equal(refused.removed, null)
  assert.deepEqual(refused.usage.calls, ['SC-2026-008'])
  assert.equal(db.contacts(customer.id).length, 1)
  db.close()
})
