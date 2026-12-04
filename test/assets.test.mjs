// Equipment as a record that accumulates, instead of a sentence on one call.
//
// The rules worth pinning down are the ones that keep one machine's history from
// splitting into four: how a name is compared, which customer it belongs to,
// what the backfill makes of text already written, and what the summary says
// when the same press has been down before.
//
// Names here are invented, like every fixture in this repo.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  MAX_ASSET_NAME, cleanAssetName, foldAssetName, isoDay,
  planAssetBackfill, summariseAssetHistory
} from '../lib/assets.js'
import { openDb, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-assets-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

test('a name is stored on one line, and compared without case or extra spaces', () => {
  assert.equal(cleanAssetName('  Press   Line 3 '), 'Press Line 3')
  assert.equal(cleanAssetName('Press\tLine\n3'), 'Press Line 3')
  assert.equal(cleanAssetName('a\u0000b'), 'a b')
  assert.equal(cleanAssetName(null), '')
  assert.equal(cleanAssetName('   '), '')
  assert.equal(cleanAssetName('x'.repeat(300)).length, MAX_ASSET_NAME)
  // The comparison key is what stops "press line 3" becoming a second machine.
  assert.equal(foldAssetName('Press Line 3'), foldAssetName('  press   LINE 3 '))
  assert.notEqual(foldAssetName('Press Line 3'), foldAssetName('Press Line 4'))
})

test('a stored timestamp and a plain day both name the same day', () => {
  assert.equal(isoDay('2026-03-04T12:30:00.000Z'), '2026-03-04')
  assert.equal(isoDay('2026-03-04'), '2026-03-04')
  assert.equal(isoDay(' 2026-03-04 '), '2026-03-04')
  assert.equal(isoDay('March 4, 2026'), '')
  assert.equal(isoDay(''), '')
})

test('the backfill groups repeated spellings and keeps customers apart', () => {
  const plan = planAssetBackfill([
    { number: 'SC-1', customerId: 'cus-1', equipment: 'Press Line 3' },
    { number: 'SC-2', customerId: 'cus-1', equipment: 'press  line 3' },
    { number: 'SC-3', customerId: 'cus-2', equipment: 'Press Line 3' },
    // Nothing to learn from these: no name, no customer, no call number.
    { number: 'SC-4', customerId: 'cus-1', equipment: '   ' },
    { number: 'SC-5', customerId: '', equipment: 'Press' },
    { number: '', customerId: 'cus-1', equipment: 'Press' }
  ])
  // Two machines, not three: one customer's two spellings are one machine, and
  // the other customer's identical name is genuinely a different machine.
  assert.equal(plan.creates.length, 2)
  const first = plan.creates.find(entry => entry.customerId === 'cus-1')
  assert.equal(first.name, 'Press Line 3')
  assert.deepEqual(first.callNumbers, ['SC-1', 'SC-2'])
  assert.equal(plan.creates.find(entry => entry.customerId === 'cus-2').callNumbers.length, 1)
  // Only the calls that taught us something are linked.
  assert.deepEqual(plan.links.map(link => link.number), ['SC-1', 'SC-2', 'SC-3'])
})

test('the history summary counts every visit and dates the ones it can', () => {
  const summary = summariseAssetHistory([
    { number: 'SC-2', lastService: '2026-04-02' },
    { number: 'SC-1', lastService: '2026-01-10' },
    // A visit with no date still happened.
    { number: 'SC-3', lastService: '' }
  ])
  assert.equal(summary.count, 3)
  assert.equal(summary.dated, 2)
  assert.equal(summary.firstService, '2026-01-10')
  assert.equal(summary.lastService, '2026-04-02')
  assert.deepEqual(summary.numbers, ['SC-2', 'SC-1', 'SC-3'])

  const empty = summariseAssetHistory([])
  assert.equal(empty.count, 0)
  assert.equal(empty.lastService, '')
})

test('an asset belongs to one customer, and typing its name again selects it', dbSkip, async t => {
  const db = await tempStore(t)
  const foods = db.createCustomer({ name: 'Example Foods' })
  const metals = db.createCustomer({ name: 'Example Metals' })

  const made = db.createAsset({ customerId: foods.id, name: 'Press Line 3' })
  assert.equal(made.created, true)
  assert.equal(made.name, 'Press Line 3')
  assert.equal(made.customerId, foods.id)

  // The same machine typed differently is the same machine: no second record.
  const again = db.createAsset({ customerId: foods.id, name: '  press   LINE 3 ' })
  assert.equal(again.created, false)
  assert.equal(again.id, made.id)
  assert.equal(db.assets(foods.id).length, 1)

  // The other customer's identical name is a different machine.
  const theirs = db.createAsset({ customerId: metals.id, name: 'Press Line 3' })
  assert.equal(theirs.created, true)
  assert.notEqual(theirs.id, made.id)
  assert.equal(db.assets().length, 2)
  assert.equal(db.findAssetByName(foods.id, 'PRESS LINE 3').id, made.id)
  assert.equal(db.findAssetByName(metals.id, 'Press Line 3').id, theirs.id)

  // What an asset cannot be.
  assert.throws(() => db.createAsset({ name: 'Press' }), /customer is required/)
  assert.throws(() => db.createAsset({ customerId: foods.id, name: '   ' }), /needs a name/)
})

test('calls on an asset stack up into its history', dbSkip, async t => {
  const db = await tempStore(t)
  const foods = db.createCustomer({ name: 'Example Foods' })
  const metals = db.createCustomer({ name: 'Example Metals' })
  const binder = db.createAsset({ customerId: foods.id, name: 'Press Line 3' })
  const oven = db.createAsset({ customerId: metals.id, name: 'Press Line 3' })

  db.saveCall({
    id: 'SC-2026-101', customer: 'Example Foods', assetId: binder.id, equipment: 'Press Line 3',
    openedOn: '2026-01-10', serviceDates: ['2026-01-10'], status: 'closed'
  })
  db.saveCall({
    id: 'SC-2026-102', customer: 'Example Foods', assetId: binder.id, equipment: 'Press Line 3',
    openedOn: '2026-04-02', serviceDates: ['2026-04-02'], status: 'closed'
  })
  // A call on the other customer's machine must not appear in this one's history.
  db.saveCall({
    id: 'SC-2026-103', customer: 'Example Metals', assetId: oven.id, equipment: 'Press Line 3',
    openedOn: '2026-02-01', serviceDates: ['2026-02-01'], status: 'closed'
  })

  const history = db.assetHistory(binder.id)
  assert.equal(history.asset.id, binder.id)
  assert.deepEqual(history.calls.map(call => call.number).sort(), ['SC-2026-101', 'SC-2026-102'])
  assert.equal(history.summary.count, 2)
  assert.equal(history.summary.lastService, '2026-04-02')
  // The list on the customer page carries the same numbers without a second read.
  const listed = db.assets(foods.id).find(asset => asset.id === binder.id)
  assert.equal(listed.callCount, 2)
  assert.equal(listed.lastService, '2026-04-02')
  assert.equal(db.asset('ast-does-not-exist'), null)
  assert.equal(db.assetHistory('ast-does-not-exist'), null)
})

test('a machine on a call cannot be deleted, and renaming one reaches its calls', dbSkip, async t => {
  const db = await tempStore(t)
  const foods = db.createCustomer({ name: 'Example Foods' })
  const binder = db.createAsset({ customerId: foods.id, name: 'Press Line 3' })
  const press = db.createAsset({ customerId: foods.id, name: 'Press 2' })

  db.saveCall({ id: 'SC-2026-201', customer: 'Example Foods', assetId: binder.id, equipment: 'Press Line 3' })

  // Refused while a call still names it, the same way a role in use is refused.
  const blocked = db.deleteAsset(binder.id)
  assert.equal(blocked.removed, null)
  assert.deepEqual(blocked.usage.calls, ['SC-2026-201'])
  assert.equal(db.assets(foods.id).length, 2)

  // A rename reaches the calls that print the name, so the report and the
  // history cannot disagree about what the machine is called.
  db.updateAsset(binder.id, { name: 'Press Line 3 (rebuild)' })
  assert.equal(db.call('SC-2026-201').equipment, 'Press Line 3 (rebuild)')

  // Two assets of one customer cannot share a name.
  assert.throws(() => db.updateAsset(press.id, { name: 'press line 3 (rebuild)' }), /already has an asset/)

  // Once nothing names it, it goes.
  db.deleteCall('SC-2026-201')
  const gone = db.deleteAsset(binder.id)
  assert.equal(gone.removed.id, binder.id)
  assert.equal(db.assets(foods.id).length, 1)
  assert.equal(db.deleteAsset('ast-does-not-exist').removed, null)
})

test('an asset and its tombstone travel between workstations', dbSkip, async t => {
  const source = await tempStore(t)
  const target = await tempStore(t)
  const foods = source.createCustomer({ name: 'Example Metals' })
  const made = source.createAsset({ customerId: foods.id, name: 'Press Line 3', make: 'Acme', serial: 'SN-1' })

  source.saveCall({ id: 'SC-2026-301', customer: 'Example Metals', assetId: made.id, equipment: 'Press Line 3' })

  for (const row of source.syncChanges('customers', '')) target.syncApply('customers', row)
  const assetRows = source.syncChanges('assets', '')
  assert.equal(assetRows.length, 1)
  assert.equal(assetRows[0].payload.name, 'Press Line 3')
  assert.equal(assetRows[0].payload.customerId, foods.id)
  assert.equal(assetRows[0].payload.serial, 'SN-1')
  for (const row of assetRows) assert.equal(target.syncApply('assets', row), true)

  const arrived = target.assets()
  assert.equal(arrived.length, 1)
  assert.equal(arrived[0].id, made.id)
  assert.equal(arrived[0].name, 'Press Line 3')
  assert.equal(arrived[0].customerId, foods.id)

  // A delete is a tombstone, not a silence: it has to reach the other machine.
  source.deleteCall('SC-2026-301')
  source.deleteAsset(made.id)
  const tombstones = source.syncChanges('assets', '').filter(row => row.deleted)
  assert.equal(tombstones.length, 1)
  assert.equal(target.syncApply('assets', tombstones[0]), true)
  assert.equal(target.assets().length, 0)
})

test('the register counts assets, so a sync report can show them', dbSkip, async t => {
  const db = await tempStore(t)
  const foods = db.createCustomer({ name: 'Example Foods' })
  db.createAsset({ customerId: foods.id, name: 'Press Line 3' })
  db.createAsset({ customerId: foods.id, name: 'Press 2' })
  assert.equal(db.stats().assets, 2)
})