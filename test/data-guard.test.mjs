import test from 'node:test'
import assert from 'node:assert/strict'
import {
  INVENTED_NAMES, describeScope, lineOffenders, localDeny, valueOffenders
} from '../scripts/check-data.mjs'

// The shape rule is about *shape*, not about any particular person, so the
// sample is assembled at runtime: a literal here would itself be a name in the
// tree, which is exactly what this guard exists to refuse.
const sample = ['Zelda', 'Quimby'].join(' ')

test('a person-shaped name outside the invented set is refused', () => {
  const line = `  const row = { name: '${sample}' }`
  const reasons = lineOffenders(line)
  assert.equal(reasons.length, 1)
  assert.match(reasons[0], /person-shaped name/)
})

test('the invented placeholders every fixture uses are accepted', () => {
  const lines = [
    "  const row = { name: 'Jane Doe' }",
    "  const row = { firstName: 'Chris', lastName: 'Roe' }",
    "  const row = { name: 'Example Foods' }",
    "  const row = { name: 'Mary Ann Doe' }",
    "  db.createContact({ name: 'Sam Smith' })"
  ]
  for (const line of lines) assert.deepEqual(lineOffenders(line), [], line)
})

test('a single-word label is not mistaken for a person', () => {
  assert.deepEqual(lineOffenders("  const row = { name: 'Acme' }"), [])
  assert.deepEqual(lineOffenders("  const row = { name: 'New customer' }"), [])
})

test('a value on the deny list is refused, and the report names only the category', () => {
  const hits = valueOffenders(`const record = '${sample}'`, [{ value: sample, category: 'people' }])
  assert.equal(hits.length, 1)
  assert.equal(hits[0].category, 'people')
  assert.deepEqual(Object.keys(hits[0]).sort(), ['category', 'line'])
})

test('a value that is not on the deny list passes', () => {
  const hits = valueOffenders("const record = 'Example Foods'", [{ value: sample, category: 'people' }])
  assert.deepEqual(hits, [])
})

test('the scan reaches lib/ and test/, not just the top level', () => {
  const scope = describeScope()
  assert.ok(scope.lib > 0, 'lib/ is scanned')
  assert.ok(scope.test > 0, 'test/ is scanned')
  assert.ok(scope.files.includes('lib/people.js'))
  assert.ok(scope.files.includes('lib/assets.js'))
  assert.ok(scope.files.includes('test/people.test.mjs'))
  assert.ok(scope.files.includes('test/pickers.test.mjs'))
})

test('the package file list is scanned too, because pack ships what is on disk', () => {
  const scope = describeScope()
  assert.ok(scope.packed > 0, 'npm pack reports files')
  assert.ok(scope.packedList.includes('lib/people.js'))
  assert.ok(scope.packedList.includes('docs/UI-TLC-FINDINGS.md'))
  const dataFile = scope.packedList.find(file => /\.(csv|sqlite|sqlite3|db|dump|bak|parquet|xlsx|xls)$/i.test(file))
  assert.equal(dataFile, undefined, `a data file would ship: ${dataFile}`)
})

test('a real value from the hub store is caught when this machine has the store', t => {
  const deny = localDeny()
  if (!deny || !deny.length) {
    t.skip('no .data-guard.local.json on this machine; run npm run guard:live to add one')
    return
  }
  const longest = [...deny].sort((a, b) => b.value.length - a.value.length)[0]
  const hits = valueOffenders(`const record = '${longest.value}'`, deny)
  assert.ok(hits.length > 0, 'a live store value was not caught')
})