// A dropdown that stays usable when the register is long.
//
// Three things have to hold together, and they are the three things the person
// hit in the live window:
//
//   * typing filters on any part of a name, so "gro" reaches Grosmont;
//   * the rows scroll inside a fixed height, so the last name is wheeled to
//     rather than missing;
//   * the create row is outside that scrolling area, so a long list can never
//     push it out of reach.
//
// The third is arithmetic, not opinion: the popup's ceiling minus the scroll
// area's ceiling has to leave room for the fixed row. The numbers are read off
// the stylesheet in client.js below, so a change that eats that room fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { ADD_NEW, filterPicks, optionsWithAdd, resolvePick } from '../lib/picklists.js'
import { openDb, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

const CLIENT = path.join(import.meta.dirname, '..', 'client.js')

/** A register long enough to be the problem the picker was built for. */
function register(size = 48) {
  return Array.from({ length: size }, (_, index) => ({
    value: `cus-${index + 1}`,
    label: `Example Customer ${String(index + 1).padStart(2, '0')}`
  })).concat([
    { value: 'cus-90', label: 'Grosmont Packaging' },
    { value: 'cus-91', label: 'Hartline Foods' }
  ])
}

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-pickers-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

test('typing finds a name by any part of it, not just the start', () => {
  const list = register()
  assert.equal(filterPicks(list, 'gro').length, 1)
  assert.equal(filterPicks(list, 'gro')[0].label, 'Grosmont Packaging')
  // Any part of the word, in any case.
  assert.equal(filterPicks(list, 'SMONT')[0].label, 'Grosmont Packaging')
  assert.equal(filterPicks(list, 'pack')[0].label, 'Grosmont Packaging')
  assert.equal(filterPicks(list, 'foods')[0].label, 'Hartline Foods')
  // An empty query keeps everything, in the order the caller gave it.
  assert.equal(filterPicks(list, '').length, list.length)
  assert.equal(filterPicks(list, '   ').length, list.length)
  assert.equal(filterPicks(list, 'no such customer').length, 0)
  // Plain strings work as well as option objects.
  assert.deepEqual(filterPicks(['Press 2', 'Press Line 3'], 'line'), [{ value: 'Press Line 3', label: 'Press Line 3' }])
  assert.deepEqual(filterPicks(undefined, 'x'), [])
})

test('filtering can never hide or duplicate the create row', () => {
  const list = register()
  for (const query of ['', 'gro', 'zzz', 'example']) {
    const rows = filterPicks(list, query)
    assert.equal(rows.some(row => row.value === ADD_NEW), false, `no sentinel for ${JSON.stringify(query)}`)
    // The create row is not an option, so the count of rows is the count of
    // options that matched: filtering shrinks the list instead of growing it.
    assert.equal(rows.length, filterPicks(list, query).length)
  }
  // And when it is used on the older <select> path it is always the last row.
  const withAdd = optionsWithAdd(list, 'Add customer')
  assert.equal(withAdd.length, list.length + 1)
  assert.equal(withAdd[withAdd.length - 1].value, ADD_NEW)
})

test('a row keeps its id and its note, so a picked record stays linked', () => {
  // The picker hands back the row it showed. Rebuilding rows as {value,label}
  // lost the link on anything that already existed - a customer, a contact or a
  // machine - while a freshly created one kept it, which is the worst kind of
  // bug: it only appeared the second time you used the field.
  const list = [
    { value: 'Jane Doe', label: 'Jane Doe', id: 'con-1', meta: 'Primary contact' },
    { value: 'Press Line 3', label: 'Press Line 3', id: 'ast-1', meta: '2 calls' }
  ]
  const person = filterPicks(list, 'jane')[0]
  assert.equal(person.id, 'con-1')
  assert.equal(person.meta, 'Primary contact')
  const machine = filterPicks(list, 'press')[0]
  assert.equal(machine.id, 'ast-1')
  // Unfiltered too: what the list shows is what choosing it gives back.
  assert.equal(filterPicks(list, '')[1].id, 'ast-1')
  assert.equal(filterPicks(list, '')[1].meta, '2 calls')
})

test('a name already on the list is selected instead of created twice', () => {
  const list = register()
  assert.deepEqual(resolvePick(list, '  grosmont   PACKAGING '), { ok: true, value: 'cus-90', created: false })
  assert.deepEqual(resolvePick(list, 'New Customer Ltd'), { ok: true, value: 'New Customer Ltd', created: true })
  assert.equal(resolvePick(list, '  ').ok, false)
})

test('the popup scrolls, and leaves room outside the scroll for the create row', async () => {
  const source = await fs.readFile(CLIENT, 'utf8')
  const rule = selector => {
    const at = source.indexOf(selector + '{')
    assert.ok(at >= 0, `${selector} is styled`)
    return source.slice(at, source.indexOf('}', at))
  }
  const pop = rule('.fc-picker-pop')
  const scroll = rule('.fc-picker-scroll')

  // The list itself scrolls inside a fixed height...
  assert.match(scroll, /max-height:\s*236px/)
  assert.match(scroll, /overflow-y:\s*auto/)
  // ...and the popup's ceiling leaves more than a row's height above it, which
  // is what keeps the create row on screen while 48 names scroll past.
  assert.match(pop, /max-height:\s*288px/)
  assert.match(pop, /overflow:\s*hidden/)
  assert.match(pop, /flex-direction:\s*column/)
  const room = Number(pop.match(/max-height:\s*(\d+)px/)[1]) - Number(scroll.match(/max-height:\s*(\d+)px/)[1])
  assert.ok(room >= 34, `room for the fixed create row (got ${room}px)`)

  // The rows the scroll holds come from the filtered list, and the create row
  // is rendered after that list, as its sibling - not as one of its rows.
  assert.match(source, /const rows = filterPicks\(options \?\? \[\], query\)/)
  const scrollAt = source.indexOf("className: 'fc-picker-scroll'")
  const addAt = source.indexOf("className: 'fc-picker-addrow'")
  assert.ok(scrollAt > 0 && addAt > scrollAt, 'the create row is rendered after the scrolling list')
})

test('a contact picker is scoped to the customer that was chosen', dbSkip, async t => {
  const db = await tempStore(t)
  const foods = db.createCustomer({ name: 'Example Foods' })
  const metals = db.createCustomer({ name: 'Example Metals' })

  const dana = db.createContact({ customerId: foods.id, firstName: 'Jane', lastName: 'Doe' })
  db.createContact({ customerId: metals.id, firstName: 'Chris', lastName: 'Roe' })

  // What the picker is fed: this customer's people and nobody else's.
  const forFoods = db.contacts(foods.id)
  assert.deepEqual(forFoods.map(row => row.id), [dana.id])
  assert.equal(forFoods[0].name, 'Jane Doe')

  // Adding one inline lands under the customer that was open, and appears there
  // straight away - which is what makes "add new" usable mid-call.
  const sam = db.createContact({ customerId: foods.id, firstName: 'Sam', lastName: 'Smith' })
  assert.equal(db.contacts(foods.id).length, 2)
  assert.equal(db.contacts(metals.id).length, 1)
  assert.ok(db.contacts(foods.id).some(row => row.id === sam.id))

  // Both people fields on a call come from that same list.
  db.saveCall({
    id: 'SC-2026-501', customer: 'Example Foods',
    contactId: dana.id, callerId: sam.id
  })
  const call = db.call('SC-2026-501')
  assert.equal(call.contactId, dana.id)
  assert.equal(call.callerId, sam.id)
  assert.ok(db.contacts(foods.id).some(row => row.id === call.contactId))
  assert.ok(db.contacts(foods.id).some(row => row.id === call.callerId))

  // A reference to somebody who is not there is dropped rather than stored as a
  // link to nothing, so the field shows empty instead of a broken name.
  db.saveCall({ id: 'SC-2026-502', customer: 'Example Foods', contactId: 'con-not-real', callerId: '' })
  assert.equal(db.call('SC-2026-502').contactId, null)
  assert.equal(db.call('SC-2026-502').callerId, null)
})

test('the browser copy of the filtering agrees with the library', async () => {
  const source = await fs.readFile(CLIENT, 'utf8')
  const begin = '// @mirror picklists:begin'
  const end = '// @mirror picklists:end'
  const from = source.indexOf(begin)
  const to = source.indexOf(end)
  assert.ok(from >= 0 && to > from, 'picklists mirror block is present in client.js')
  const browser = new Function(`${source.slice(from, to)}\nreturn { filterPicks }`)()
  const list = register()
  for (const query of ['', 'gro', 'SMONT', 'zzz', 'example customer 1']) {
    assert.deepEqual(browser.filterPicks(list, query), filterPicks(list, query), `query ${JSON.stringify(query)}`)
  }
})