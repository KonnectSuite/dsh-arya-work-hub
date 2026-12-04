// A contact's name kept as the two fields it actually has, and the migration
// that splits what the register already held.
//
// Names here are invented, like every fixture in this repo.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { composeContactName, planContactSplit, splitContactName } from '../lib/people.js'
import { openDb, SCHEMA_VERSION } from '../lib/db.js'

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-people-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

test('one name string splits on the first space and never drops a word', () => {
  assert.deepEqual(splitContactName('Dana Whitfield'), { firstName: 'Dana', lastName: 'Whitfield' })
  // The split is on the first space, so a multi-word surname stays whole and
  // no word is dropped.
  assert.deepEqual(splitContactName('Ana van der Berg'), { firstName: 'Ana', lastName: 'van der Berg' })
  assert.deepEqual(splitContactName('Mary Ann Whitfield'), { firstName: 'Mary', lastName: 'Ann Whitfield' })
  // A single word is a valid contact with no surname.
  assert.deepEqual(splitContactName('Dana'), { firstName: 'Dana', lastName: '' })
  assert.deepEqual(splitContactName('  Dana   Whitfield  '), { firstName: 'Dana', lastName: 'Whitfield' })
  assert.deepEqual(splitContactName(''), { firstName: '', lastName: '' })
})

test('the display name is rebuilt from the parts, and one part is enough', () => {
  assert.equal(composeContactName('Dana', 'Whitfield'), 'Dana Whitfield')
  assert.equal(composeContactName('Dana', ''), 'Dana')
  assert.equal(composeContactName('', 'Whitfield'), 'Whitfield')
  assert.equal(composeContactName('', ''), '')
})

test('the split is planned before it runs, and counts what it will leave alone', () => {
  const plan = planContactSplit([
    { id: 'a', name: 'Dana Whitfield', first_name: '', last_name: '' },
    { id: 'b', name: 'Chris', first_name: '', last_name: '' },
    { id: 'c', name: 'Sam Ortiz', first_name: 'Sam', last_name: 'Ortiz' }
  ])
  assert.equal(plan.converted, 1)
  assert.deepEqual(plan.singleWord.map(row => row.id), ['b'])
  assert.equal(plan.unchanged, 1)
  assert.deepEqual(plan.updates.map(row => row.id), ['a', 'b'])
})

/** A database shaped like schema 4: contacts with one name string. */
function schemaFourDatabase(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE customers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '',
      csd_number TEXT NOT NULL DEFAULT '', payment_terms TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '', address_line1 TEXT NOT NULL DEFAULT '',
      address_line2 TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '', zip TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE contacts (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      name TEXT NOT NULL, role TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `)
  db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', '4')").run()
  db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', '2026-01-01T00:00:00.000Z')").run()
  db.prepare(`INSERT INTO customers (id, name, created_at, updated_at) VALUES ('cus-1', 'Example Foods', ?, ?)`)
    .run('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
  const insert = db.prepare(`INSERT INTO contacts (id, customer_id, name, role, email, phone, notes, created_at, updated_at)
    VALUES (?, 'cus-1', ?, ?, '', '', '', ?, ?)`)
  insert.run('con-1', 'Dana Whitfield', 'Purchasing', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
  insert.run('con-2', 'Chris', 'Engineering', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
  db.close()
}

test('an installed database gains the name fields with every contact still intact', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-people-legacy-'))
  const file = path.join(dir, 'hub.sqlite')
  schemaFourDatabase(file)
  const db = openDb(file)
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const contacts = db.contacts('cus-1')
  assert.equal(contacts.length, 2)
  const dana = contacts.find(row => row.id === 'con-1')
  assert.equal(dana.firstName, 'Dana')
  assert.equal(dana.lastName, 'Whitfield')
  // The display string is untouched: the parts are derived, not a rewrite.
  assert.equal(dana.name, 'Dana Whitfield')
  // A one-word contact keeps its word and stays valid.
  const chris = contacts.find(row => row.id === 'con-2')
  assert.equal(chris.firstName, 'Chris')
  assert.equal(chris.lastName, '')
  assert.equal(chris.name, 'Chris')
  // The counts the upgrade reports are on the record.
  assert.equal(db.meta('contact_split_converted'), '1')
  assert.equal(db.meta('contact_split_single_word'), '1')
  assert.equal(db.meta('schema_version'), String(SCHEMA_VERSION))
})

test('a contact is created and found by its parts', async t => {
  const db = await tempStore(t)
  const customer = db.createCustomer({ name: 'Example Metals' })

  const created = db.createContact({ customerId: customer.id, firstName: 'Dana', lastName: 'Whitfield', role: 'Purchasing' })
  assert.equal(created.name, 'Dana Whitfield')
  assert.equal(created.firstName, 'Dana')
  assert.equal(created.lastName, 'Whitfield')

  // A contact with only a first name is a contact.
  const single = db.createContact({ customerId: customer.id, firstName: 'Chris' })
  assert.equal(single.name, 'Chris')
  assert.equal(single.lastName, '')

  // An older caller that knows only the one string still lands correctly.
  const legacy = db.createContact({ customerId: customer.id, name: 'Sam Ortiz' })
  assert.equal(legacy.firstName, 'Sam')
  assert.equal(legacy.lastName, 'Ortiz')
})

test('editing one part of a name leaves the other where it was', async t => {
  const db = await tempStore(t)
  const customer = db.createCustomer({ name: 'Example Castings' })
  const created = db.createContact({ customerId: customer.id, firstName: 'Dana', lastName: 'Whitfield' })

  const renamed = db.updateContact(created.id, { firstName: 'Dana' , lastName: 'Whitfield-Ortiz' })
  assert.equal(renamed.name, 'Dana Whitfield-Ortiz')
  const cleared = db.updateContact(created.id, { firstName: 'Dana', lastName: '' })
  assert.equal(cleared.name, 'Dana')
  assert.equal(cleared.lastName, '')
})

test('a role in use cannot be deleted, and renaming it moves the contacts with it', async t => {
  const db = await tempStore(t)
  const customer = db.createCustomer({ name: 'Example Foods' })
  db.createContact({ customerId: customer.id, firstName: 'Dana', role: 'Purchasing' })

  assert.throws(() => db.deleteLookup('contact_role', 'Purchasing'), /still use this role/)
  assert.equal(db.contacts(customer.id)[0].role, 'Purchasing')

  db.renameLookup('contact_role', 'Purchasing', 'Buying')
  assert.equal(db.contacts(customer.id)[0].role, 'Buying')

  // Once nobody uses it, it can go.
  db.updateContact(db.contacts(customer.id)[0].id, { role: 'Other' })
  assert.equal(db.deleteLookup('contact_role', 'Buying'), true)
})

test('the role list is seeded with what this work actually asks for', async t => {
  const db = await tempStore(t)
  const roles = db.lookups('contact_role').map(row => row.label)
  assert.ok(roles.includes('Primary contact'))
  assert.ok(roles.includes('Plant / maintenance manager'))
  assert.ok(roles.includes('Accounts payable'))
  assert.ok(roles.includes('Other'))
})

test('a contact travels with its name parts, and an older peer still lands', async t => {
  const source = await tempStore(t)
  const target = await tempStore(t)
  const customer = source.createCustomer({ name: 'Example Metals' })
  const created = source.createContact({ customerId: customer.id, firstName: 'Dana', lastName: 'Whitfield', role: 'Purchasing' })

  for (const row of source.syncChanges('customers', '')) target.syncApply('customers', row)
  const contactRows = source.syncChanges('contacts', '')
  const payload = contactRows.find(row => row.id === created.id).payload
  assert.equal(payload.firstName, 'Dana')
  assert.equal(payload.lastName, 'Whitfield')

  for (const row of contactRows) target.syncApply('contacts', row)
  const arrived = target.contacts(customer.id).find(row => row.id === created.id)
  assert.equal(arrived.firstName, 'Dana')
  assert.equal(arrived.lastName, 'Whitfield')
  assert.equal(arrived.name, 'Dana Whitfield')

  // A row written by a build that knew only `name` is split on arrival rather
  // than stored as a contact with no parts.
  target.syncApply('contacts', {
    id: 'con-legacy', updatedAt: '2026-02-01T00:00:00.000Z', deleted: false,
    payload: {
      id: 'con-legacy', customerId: customer.id, name: 'Chris Alvarez', role: 'Engineering',
      email: '', phone: '', notes: '', createdAt: '2026-02-01T00:00:00.000Z'
    }
  })
  const legacy = target.contacts(customer.id).find(row => row.id === 'con-legacy')
  assert.equal(legacy.firstName, 'Chris')
  assert.equal(legacy.lastName, 'Alvarez')
})
test('a name typed into a picker is split, and the same person is not added twice', async t => {
  const db = await tempStore(t)
  const customer = db.createCustomer({ name: 'Example Foods' })

  // This is the shape the call picker posts: the one string a technician types.
  const dana = db.createContact({ customerId: customer.id, name: 'Dana Whitfield' })
  assert.equal(dana.firstName, 'Dana')
  assert.equal(dana.lastName, 'Whitfield')
  assert.equal(dana.name, 'Dana Whitfield')

  // The same person typed again, in any case, is the same contact.
  const again = db.createContact({ customerId: customer.id, name: 'dana whitfield' })
  assert.equal(again.id, dana.id)
  assert.equal(db.contacts(customer.id).length, 1)

  // A different customer may of course have somebody with the same name.
  const other = db.createCustomer({ name: 'Example Metals' })
  const elsewhere = db.createContact({ customerId: other.id, name: 'Dana Whitfield' })
  assert.notEqual(elsewhere.id, dana.id)
})

test('the call pickers post the typed name as a name, never as a first name', async () => {
  const source = await fs.readFile(new URL('../client.js', import.meta.url), 'utf8')
  assert.ok(source.includes('body: { contact: { customerId, name } }'))
  // The bug this pins: the whole string went into firstName, so the store saw
  // a person called "Dana Whitfield" with no surname.
  assert.ok(!source.includes('firstName: name'))
})
