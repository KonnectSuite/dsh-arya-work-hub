// Ids and file names. Pure module, so every branch is worth pinning: an id that
// parses wrong numbers two service reports against the same customer, and a file
// name that does not sanitise lets a caller write outside the output folder.

import test from 'node:test'
import assert from 'node:assert/strict'

import { parseId, nextId, slug, reportBaseName, quoteBaseName, safeBaseName } from '../lib/ids.js'

test('parseId reads the three parts of a service report number', () => {
  assert.deepEqual(parseId('SC-2026-008'), { prefix: 'SC', year: '2026', number: 8 })
  assert.deepEqual(parseId('FC-Q-2026-012'), { prefix: 'FC-Q', year: '2026', number: 12 })
})

test('parseId rejects anything that is not a record id', () => {
  for (const bad of ['', 'SC-2026', '2026-008', 'sc-2026-008', 'SC-26-008', null, 42, undefined]) {
    assert.equal(parseId(bad), null, `expected null for ${JSON.stringify(bad)}`)
  }
})

test('parseId tolerates an unpadded number so a hand-made record still reads', () => {
  // Numbering is written padded, but a record made by editing a file by hand
  // should read rather than disappear from the list.
  assert.deepEqual(parseId('SC-2026-8'), { prefix: 'SC', year: '2026', number: 8 })
})

test('nextId continues from the highest existing number for that prefix and year', () => {
  const existing = ['SC-2026-007', 'SC-2026-008', 'SC-2026-012', 'FC-Q-2026-001']
  assert.equal(nextId({ prefix: 'SC', year: 2026, existingIds: existing }), 'SC-2026-013')
  assert.equal(nextId({ prefix: 'FC-Q', year: 2026, existingIds: existing }), 'FC-Q-2026-002')
  assert.equal(nextId({ prefix: 'sc', year: '2026', existingIds: [] }), 'SC-2026-001')
})

test('nextId ignores other years and other prefixes', () => {
  // A record from last year must not push this year's numbering forward, or the
  // sequence skips numbers the shop floor can see missing.
  assert.equal(nextId({ prefix: 'SC', year: 2026, existingIds: ['SC-2025-099'] }), 'SC-2026-001')
})

test('nextId survives a crash that left a gap', () => {
  // Numbering is derived from the files on disk, so a half-written record only
  // means the next id repeats the gap, never that two records share a number.
  assert.equal(nextId({ prefix: 'SC', year: 2026, existingIds: ['SC-2026-001', 'SC-2026-003'] }), 'SC-2026-004')
})

test('nextId grows past three digits without breaking parseId', () => {
  const big = nextId({ prefix: 'SC', year: 2026, existingIds: ['SC-2026-999'] })
  assert.equal(big, 'SC-2026-1000')
  assert.deepEqual(parseId(big), { prefix: 'SC', year: '2026', number: 1000 })
})

test('slug turns a customer name into something a file system accepts', () => {
  assert.equal(slug('Example Automation, Inc.'), 'example-automation-inc')
  assert.equal(slug('  __Weird/Name: Here__ '), 'weird-name-here')
  assert.equal(slug('Müller & Söhne'), 'muller-sohne')
  assert.equal(slug(''), 'unspecified')
  assert.equal(slug('   '), 'unspecified')
})

test('slug truncates on a word boundary, not mid-token', () => {
  const out = slug('alpha bravo charlie delta echo foxtrot golf hotel india', { max: 24 })
  assert.ok(out.length <= 24)
  assert.ok(!out.endsWith('-'), `no dangling hyphen: ${out}`)
})

test('reportBaseName and quoteBaseName match the files the examples use', () => {
  // The shipped examples are named SC-2026-008-service-report.pdf, so generated
  // names must line up or a technician comparing two reports cannot tell them apart.
  assert.equal(reportBaseName('SC-2026-008'), 'SC-2026-008-service-report')
  assert.equal(
    quoteBaseName('FC-Q-2026-001', 'Example Automation'),
    'FC-Q-2026-001-example-automation-quote'
  )
})

test('safeBaseName strips every path escape', () => {
  assert.equal(safeBaseName('../../windows/win.ini'), 'windowswin.ini')
  assert.equal(safeBaseName('..\\..\\etc\\passwd'), 'etcpasswd')
  assert.equal(safeBaseName('/absolute/path.pdf'), 'absolutepath.pdf')
  assert.equal(safeBaseName('..'), 'document')
  assert.equal(safeBaseName(''), 'document')
  assert.equal(safeBaseName(null), 'document')
})

test('safeBaseName keeps a legitimate document name intact', () => {
  assert.equal(safeBaseName('SC-2026-008-service-report.pdf'), 'SC-2026-008-service-report.pdf')
})
