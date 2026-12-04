// Manual time entry: the arithmetic a forgotten start needs.
//
// The shape is the one the timer already writes (a start/end pair in
// milliseconds), so a hand-entered visit and a timed one are the same kind of
// row and add up to one total.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { entryMinutes, localStamp, manualEntry, splitStamp, totalMinutes } from '../lib/timeentry.js'
import { openDb, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'
import { createApi, ROUTES } from '../index.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

test('a date and two clock times become one entry', () => {
  const built = manualEntry({ date: '2026-03-04', start: '08:15', end: '11:45', category: 'travel' })
  assert.equal(built.ok, true)
  assert.equal(built.minutes, 210)
  assert.equal(built.entry.category, 'travel')
  assert.equal(built.entry.startedAtMs < built.entry.endedAtMs, true)
  assert.equal(built.entry.startedAt, '2026-03-04T08:15:00')
  assert.equal(built.entry.endedAt, '2026-03-04T11:45:00')
})

test('a call that ends after midnight is a night call, not an error', () => {
  const built = manualEntry({ date: '2026-03-04', start: '22:00', end: '01:30', category: 'labor-onsite' })
  assert.equal(built.ok, true)
  assert.equal(built.minutes, 210)
  // The end lands on the next day, which is what the report should print.
  assert.equal(splitStamp(built.entry.endedAtMs).date, '2026-03-05')
})

test('input that cannot be a visit is refused with a sentence', () => {
  assert.equal(manualEntry({ date: '2026-03-04', start: '09:00', end: '09:00', category: 'travel' }).ok, false)
  assert.equal(manualEntry({ date: '2026-02-31', start: '09:00', end: '10:00', category: 'travel' }).ok, false)
  assert.equal(manualEntry({ date: '2026-03-04', start: '9:00', end: '25:00', category: 'travel' }).ok, false)
  assert.match(manualEntry({ date: '2026-03-04', start: '09:00', end: '10:00' }).error, /category/i)
  assert.equal(localStamp('2026-03-04', '8:05') !== null, true)
})

test('a total is the sum of its entries, rounded once', () => {
  const entries = [
    { startedAtMs: 0, endedAtMs: 30 * 60_000 },
    { startedAtMs: 0, endedAtMs: 45 * 60_000 },
    { startedAtMs: 100, endedAtMs: 100 }
  ]
  assert.equal(totalMinutes(entries), 75)
  // Three forty-second segments are two minutes together, not zero and not three.
  const slices = [0, 1, 2].map(index => ({ startedAtMs: index * 60_000, endedAtMs: (index * 60_000) + 40_000 }))
  assert.equal(totalMinutes(slices), 2)
  assert.equal(totalMinutes(null), 0)
  assert.equal(entryMinutes({ startedAtMs: 0, endedAtMs: 0 }), 0)
  assert.equal(entryMinutes({}), 0)
})

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-time-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

/** An API over a scratch folder, the way the other route tests build one. */
async function tempApi(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-time-api-'))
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
  // The route table is matched on the path, so a query string rides on the URL
  // while the handler is looked up by the bare route.
  const call = async (route, body, method = 'POST', search = '') => {
    const request = new Request(`http://localhost${route}${search}`, method === 'GET'
      ? undefined
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return (await api.invoke(route, request)).json()
  }
  return { api, call }
}

test('a service call takes time logged by hand and totals it', dbSkip, async t => {
  const { call } = await tempApi(t)
  const created = await call(ROUTES.record, { kind: 'calls', record: { customer: 'Example Foods' } })
  const id = created.record.id

  const first = await call(ROUTES.timer, {
    kind: 'call', id, action: 'manual', date: '2026-03-04', start: '08:15', end: '11:45', category: 'travel'
  })
  assert.equal(first.ok, true)
  assert.equal(first.record.totalMinutes, 210)
  assert.equal(first.record.timeEntries.length, 1)

  const second = await call(ROUTES.timer, {
    kind: 'call', id, action: 'manual', date: '2026-03-04', start: '13:00', end: '15:30', category: 'labor-onsite'
  })
  assert.equal(second.record.totalMinutes, 210 + 150)

  // Correcting a row by index re-totals from the entries rather than adjusting
  // the old total, so nothing drifts.
  const corrected = await call(ROUTES.timer, {
    kind: 'call', id, action: 'manual', index: 0, date: '2026-03-04', start: '08:00', end: '11:45', category: 'travel'
  })
  assert.equal(corrected.record.totalMinutes, 225 + 150)

  const removed = await call(ROUTES.timer, { kind: 'call', id, action: 'entry-delete', index: 1 })
  assert.equal(removed.record.totalMinutes, 225)
  assert.equal(removed.record.timeEntries.length, 1)

  // A reload proves it was stored, not just echoed back.
  const reloaded = await call(ROUTES.record, null, 'GET', `?kind=calls&id=${encodeURIComponent(id)}`)
  assert.equal(reloaded.record.totalMinutes, 225)
  assert.equal(reloaded.record.timeEntries[0].category, 'travel')
})

test('the timer still produces the same row it always did', dbSkip, async t => {
  const { call } = await tempApi(t)
  const created = await call(ROUTES.record, { kind: 'calls', record: { customer: 'Example Metals' } })
  const id = created.record.id

  const started = await call(ROUTES.timer, { kind: 'call', id, action: 'start', category: 'travel' })
  assert.equal(Boolean(started.record.timer?.startedAtMs), true)
  assert.equal(started.record.timeEntries.length, 0)

  const stopped = await call(ROUTES.timer, { kind: 'call', id, action: 'stop' })
  assert.equal(stopped.record.timer, null)
  assert.equal(stopped.record.timeEntries.length, 1)
  assert.equal(stopped.record.timeEntries[0].category, 'travel')
  // A timer that ran for less than a second is 0 minutes, not a stored nothing.
  assert.equal(typeof stopped.record.totalMinutes, 'number')
})

test('a manual entry in a category that is not on the list is refused', dbSkip, async t => {
  const { call } = await tempApi(t)
  const created = await call(ROUTES.record, { kind: 'calls', record: { customer: 'Example Castings' } })
  const answer = await call(ROUTES.timer, {
    kind: 'call', id: created.record.id, action: 'manual',
    date: '2026-03-04', start: '08:00', end: '09:00', category: 'not-a-category'
  })
  assert.match(String(answer.error), /not on the time category list/)
})

test('a hand-entered hour is stored in the same table the timer writes', dbSkip, async t => {
  const db = await tempStore(t)
  const built = manualEntry({ date: '2026-03-04', start: '06:30', end: '07:00', category: 'travel' })
  assert.equal(built.ok, true)

  const saved = db.saveCall({
    id: 'SC-2026-601',
    customer: 'Example Foods',
    timeEntries: [{ ...built.entry, id: 'x-1' }],
    totalMinutes: built.minutes
  })
  assert.equal(saved.totalMinutes, 30)
  assert.equal(saved.timeEntries.length, 1)
  assert.equal(saved.timeEntries[0].startedAtMs, built.entry.startedAtMs)
  assert.equal(saved.timeEntries[0].endedAtMs, built.entry.endedAtMs)
})