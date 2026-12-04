// Growing a picklist without leaving the form, and sections that start closed.
//
// The browser half cannot import from lib/, so client.js carries the same three
// rules inline between `@mirror` markers. These tests check the canonical
// implementation and then execute the browser copy and compare it, so the two
// cannot drift apart unnoticed.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'

import { ADD_NEW, optionsWithAdd, resolvePick } from '../lib/picklists.js'
import { initialDisclosure, isOpen, openCount, toggleDisclosure } from '../lib/disclosure.js'

const CLIENT = path.join(import.meta.dirname, '..', 'client.js')

test('a name already on the list is selected, not created twice', () => {
  const options = [
    { value: 'travel', label: 'Travel' },
    { value: 'labor-onsite', label: 'Labor — on site' }
  ]
  assert.deepEqual(resolvePick(options, 'travel'), { ok: true, value: 'travel', created: false })
  assert.deepEqual(resolvePick(options, '  TRAVEL '), { ok: true, value: 'travel', created: false })
  // Matched on the label as well as the stored value.
  assert.deepEqual(resolvePick(options, 'labor — on site'), { ok: true, value: 'labor-onsite', created: false })
  assert.deepEqual(resolvePick(options, 'Training'), { ok: true, value: 'Training', created: true })
  assert.equal(resolvePick(options, '   ').ok, false)
})

test('the add-new row is last, and always there', () => {
  const options = optionsWithAdd([{ value: 'a', label: 'A' }], 'Add role')
  assert.equal(options.length, 2)
  assert.equal(options[1].value, ADD_NEW)
  assert.equal(options[1].label, 'Add role')
})

test('sections start closed and open one at a time', () => {
  const state = initialDisclosure(['dependencies', 'paths'])
  assert.equal(isOpen(state, 'dependencies'), false)
  assert.equal(isOpen(state, 'paths'), false)
  assert.equal(openCount(state, ['dependencies', 'paths']), 0)

  const opened = toggleDisclosure(state, 'dependencies')
  assert.equal(isOpen(opened, 'dependencies'), true)
  assert.equal(isOpen(opened, 'paths'), false)
  assert.equal(openCount(opened, ['dependencies', 'paths']), 1)

  const closed = toggleDisclosure(opened, 'dependencies')
  assert.equal(isOpen(closed, 'dependencies'), false)
  // An id nobody has touched reads as closed, not undefined.
  assert.equal(isOpen(state, 'never-mentioned'), false)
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

test('the browser copy of the picklist rules agrees with the library', async () => {
  const browser = await clientMirror('picklists', ['resolvePick', 'ADD_NEW'])
  const cases = [
    [[], 'Travel'],
    [[], '   '],
    [[{ value: 'travel', label: 'Travel' }], ' travel '],
    [[{ value: 'travel', label: 'Travel' }], 'TRAVEL'],
    [[{ value: 'a', label: 'Accounts  payable' }], 'accounts payable'],
    [['Primary contact'], 'primary contact'],
    [['Primary contact'], 'Other']
  ]
  for (const [options, typed] of cases) {
    assert.deepEqual(browser.resolvePick(options, typed), resolvePick(options, typed), `${typed} on ${JSON.stringify(options)}`)
  }
  assert.equal(browser.ADD_NEW, ADD_NEW)
})

test('the browser copy of the disclosure rules agrees with the library', async () => {
  const browser = await clientMirror('disclosure', ['initialDisclosure', 'toggleDisclosure', 'isOpen'])
  const start = browser.initialDisclosure(['dependencies', 'paths'])
  assert.deepEqual(start, initialDisclosure(['dependencies', 'paths']))
  assert.equal(browser.isOpen(start, 'dependencies'), false)
  const open = browser.toggleDisclosure(start, 'paths')
  assert.deepEqual(open, toggleDisclosure(start, 'paths'))
  assert.equal(browser.isOpen(open, 'paths'), true)
  assert.equal(browser.isOpen(open, 'dependencies'), false)
})