// Service dates as two real days on screen, one list in the record.
//
// The screen used to ask for the list as text ("2026-03-04, 2026-03-05"), which
// is a date picker's job. What matters is that the record keeps the list shape
// the report and the CSV already read, and that a record written before this
// change — one carrying a day in the middle — does not silently lose it.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  applyDateRange, dateRange, dayOf, describeRange, isIsoDate, normaliseDates
} from '../lib/dates.js'
import { openDb, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

const CLIENT = path.join(import.meta.dirname, '..', 'client.js')

test('only a real year-month-day counts as a date', () => {
  assert.equal(isIsoDate('2026-03-04'), true)
  assert.equal(isIsoDate(' 2026-03-04 '), true)
  assert.equal(isIsoDate('2026-3-4'), false)
  assert.equal(isIsoDate('2026-13-01'), true) // shape only; the control owns the calendar
  assert.equal(isIsoDate('2026-03-04x'), false)
  assert.equal(isIsoDate(''), false)
  assert.equal(isIsoDate(null), false)
  assert.equal(dayOf('2026-03-04T08:15:00.000Z'), '2026-03-04')
  assert.equal(dayOf('not a date'), '')
})

test('the list is de-duplicated and ordered as given', () => {
  assert.deepEqual(normaliseDates(['2026-03-04', '2026-03-04', '', null, '2026-03-05']), ['2026-03-04', '2026-03-05'])
  assert.deepEqual(normaliseDates(['2026-03-05', '2026-03-04']), ['2026-03-05', '2026-03-04'])
  assert.deepEqual(normaliseDates('nope'), [])
})

test('a start and an end are read off the same list the record keeps', () => {
  assert.deepEqual(dateRange([]), { start: '', end: '', middle: [] })
  assert.deepEqual(dateRange(['2026-03-04']), { start: '2026-03-04', end: '', middle: [] })
  assert.deepEqual(dateRange(['2026-03-04', '2026-03-05', '2026-03-06']), {
    start: '2026-03-04', end: '2026-03-06', middle: ['2026-03-05']
  })
})

test('moving one end keeps the day in the middle', () => {
  const three = ['2026-03-04', '2026-03-05', '2026-03-06']
  // Extending the end keeps the middle day: a record written under the old
  // text field must not lose what nobody looked at.
  assert.deepEqual(applyDateRange(three, 'end', '2026-03-07'), ['2026-03-04', '2026-03-05', '2026-03-07'])
  assert.deepEqual(applyDateRange(three, 'start', '2026-03-03'), ['2026-03-03', '2026-03-05', '2026-03-06'])
  // The first day typed into an empty record is the start.
  assert.deepEqual(applyDateRange([], 'start', '2026-03-04'), ['2026-03-04'])
  // An end with no start yet is still the one day the visit happened.
  assert.deepEqual(applyDateRange([], 'end', '2026-03-05'), ['2026-03-05'])
})

test('clearing an end removes it rather than leaving a hole', () => {
  assert.deepEqual(applyDateRange(['2026-03-04', '2026-03-05'], 'end', ''), ['2026-03-04'])
  assert.deepEqual(applyDateRange(['2026-03-04', '2026-03-05'], 'start', ''), ['2026-03-05'])
  // Junk from a paste is a clear, not a new date.
  assert.deepEqual(applyDateRange(['2026-03-04'], 'start', '4 March'), [])
})

test('the one-line form the report and CSV read is unchanged', () => {
  assert.equal(describeRange([]), '')
  assert.equal(describeRange(['2026-03-04']), '2026-03-04')
  assert.equal(describeRange(['2026-03-04', '2026-03-05']), '2026-03-04 to 2026-03-05')
  assert.equal(describeRange(['2026-03-04', '2026-03-04']), '2026-03-04')
})

test('a call stores the days as a list, whatever the screen did', dbSkip, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-dates-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })

  db.createCustomer({ name: 'Example Foods' })
  db.saveCall({ id: 'SC-2026-401', customer: 'Example Foods', serviceDates: ['2026-03-04', '2026-03-05'] })
  assert.deepEqual(db.call('SC-2026-401').serviceDates, ['2026-03-04', '2026-03-05'])
  assert.equal(describeRange(db.call('SC-2026-401').serviceDates), '2026-03-04 to 2026-03-05')

  // A two-day visit has no day in between: moving its end replaces that end.
  const next = applyDateRange(db.call('SC-2026-401').serviceDates, 'end', '2026-03-06')
  db.saveCall({ id: 'SC-2026-401', customer: 'Example Foods', serviceDates: next })
  assert.deepEqual(db.call('SC-2026-401').serviceDates, ['2026-03-04', '2026-03-06'])

  // A record that really carried a day in the middle keeps it through a save.
  db.saveCall({ id: 'SC-2026-403', customer: 'Example Foods', serviceDates: ['2026-05-01', '2026-05-02', '2026-05-03'] })
  const extended = applyDateRange(db.call('SC-2026-403').serviceDates, 'end', '2026-05-04')
  db.saveCall({ id: 'SC-2026-403', customer: 'Example Foods', serviceDates: extended })
  assert.deepEqual(db.call('SC-2026-403').serviceDates, ['2026-05-01', '2026-05-02', '2026-05-04'])

  // A record with no dates at all stays empty rather than becoming a stray day.
  db.saveCall({ id: 'SC-2026-402', customer: 'Example Foods' })
  assert.deepEqual(db.call('SC-2026-402').serviceDates, [])
})

/** Runs a marked block of client.js and hands back what it defines. */
async function clientMirror(name, exported) {
  const source = await fs.readFile(CLIENT, 'utf8')
  const begin = `// @mirror ${name}:begin`
  const end = `// @mirror ${name}:end`
  const from = source.indexOf(begin)
  const to = source.indexOf(end)
  assert.ok(from >= 0 && to > from, `${name} mirror block is present in client.js`)
  const block = source.slice(from, to)
  const factory = new Function(`${block}\nreturn { ${exported.join(', ')} }`)
  return factory()
}

test('the browser copy of the date rules agrees with the library', async () => {
  const browser = await clientMirror('dates', ['dateRange', 'applyDateRange', 'normaliseDates'])
  const cases = [
    [],
    ['2026-03-04'],
    ['2026-03-04', '2026-03-05'],
    ['2026-03-04', '2026-03-05', '2026-03-06']
  ]
  for (const list of cases) {
    assert.deepEqual(browser.dateRange(list), dateRange(list), `range of ${JSON.stringify(list)}`)
    assert.deepEqual(browser.normaliseDates(list), normaliseDates(list), `list ${JSON.stringify(list)}`)
    for (const which of ['start', 'end']) {
      for (const value of ['', '2026-03-09', 'junk']) {
        assert.deepEqual(
          browser.applyDateRange(list, which, value),
          applyDateRange(list, which, value),
          `${which}=${value || 'clear'} on ${JSON.stringify(list)}`
        )
      }
    }
  }
})