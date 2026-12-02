// Settings normalisation. The Setup tab writes whatever a person types straight
// into these fields, so this module is the only thing standing between a typo in
// a path and a plugin that cannot find its templates.

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'

import {
  DEFAULTS, BOUNDS, SETTING_FIELDS, SETTING_GROUPS, PLUGIN_ID, ROW_ID, SIDEBAR_ID,
  expandPath, normalizeSettings, resolveTemplate, settingsFile
} from '../lib/settings.js'

const HOME = path.resolve(path.sep, 'Users', 'kimphung')

test('the plugin, row and sidebar identifiers are the ones the patch and manifest declare', () => {
  assert.equal(PLUGIN_ID, '@aryacode/dsh-arya-frommconnect-hub')
  assert.equal(ROW_ID, 'frommconnect-hub')
  assert.equal(SIDEBAR_ID, 'frommconnect')
})

test('normalizeSettings is safe on nothing at all', () => {
  for (const input of [undefined, null, 'string', 42, []]) {
    const settings = normalizeSettings(input, { home: HOME })
    assert.ok(settings.templateDir, 'templateDir resolved')
    assert.equal(settings.technician, DEFAULTS.technician)
    assert.equal(settings.maxTokens, DEFAULTS.maxTokens)
  }
})

test('the three folders hang off the root unless they are set', () => {
  const settings = normalizeSettings({}, { home: HOME })
  const root = settings.rootDir
  assert.equal(settings.templateDir, path.join(root, 'templates'))
  assert.equal(settings.dataDir, path.join(root, 'data'))
  assert.equal(settings.outputDir, path.join(root, 'output'))
  assert.equal(settingsFile(settings), path.join(root, 'settings.json'))
})

test('a root set on its own moves all three folders with it', () => {
  const root = path.resolve(path.sep, 'D', 'frommconnect')
  const settings = normalizeSettings({ rootDir: root }, { home: HOME })
  assert.equal(settings.templateDir, path.join(root, 'templates'))
  assert.equal(settings.dataDir, path.join(root, 'data'))
})

test('an individual folder can still be overridden separately', () => {
  const settings = normalizeSettings(
    { rootDir: path.resolve(path.sep, 'D', 'fc'), outputDir: path.resolve(path.sep, 'E', 'quotes') },
    { home: HOME }
  )
  assert.equal(settings.outputDir, path.resolve(path.sep, 'E', 'quotes'))
  assert.equal(settings.templateDir, path.join(path.resolve(path.sep, 'D', 'fc'), 'templates'))
})

test('expandPath understands the three home spellings people actually paste', () => {
  assert.equal(expandPath('~/templates', { home: HOME }), path.join(HOME, 'templates'))
  assert.equal(expandPath('~\\templates', { home: HOME }), path.join(HOME, 'templates'))
  assert.equal(expandPath('%USERPROFILE%\\templates', { home: HOME }), path.join(HOME, 'templates'))
  assert.equal(expandPath('$HOME/templates', { home: HOME }), path.join(HOME, 'templates'))
})

test('expandPath resolves a relative path against the plugin root, not the process cwd', () => {
  // The Host's working directory is not ours; a relative path that resolved there
  // would make the plugin look for templates next to AryaCode's own files.
  const base = path.resolve(path.sep, 'D', 'fc')
  assert.equal(expandPath('templates', { home: HOME, base }), path.join(base, 'templates'))
})

test('expandPath returns empty for blank input rather than the current directory', () => {
  assert.equal(expandPath('', { home: HOME }), '')
  assert.equal(expandPath('   ', { home: HOME }), '')
  assert.equal(expandPath(null, { home: HOME }), '')
})

test('maxTokens is clamped into the documented bounds', () => {
  assert.equal(normalizeSettings({ maxTokens: 1 }, { home: HOME }).maxTokens, BOUNDS.maxTokens.min)
  assert.equal(normalizeSettings({ maxTokens: 999999 }, { home: HOME }).maxTokens, BOUNDS.maxTokens.max)
  assert.equal(normalizeSettings({ maxTokens: '8192' }, { home: HOME }).maxTokens, 8192)
  assert.equal(normalizeSettings({ maxTokens: 'banana' }, { home: HOME }).maxTokens, DEFAULTS.maxTokens)
  // Regression: Number('') is 0, which used to clamp an omitted or blank field to
  // the minimum instead of leaving the default alone.
  assert.equal(normalizeSettings({ maxTokens: '' }, { home: HOME }).maxTokens, DEFAULTS.maxTokens)
  assert.equal(normalizeSettings({ maxTokens: null }, { home: HOME }).maxTokens, DEFAULTS.maxTokens)
})

test('number prefixes are upper-cased so ids match the examples', () => {
  const settings = normalizeSettings({ reportPrefix: 'sc', quotePrefix: 'fc-q' }, { home: HOME })
  assert.equal(settings.reportPrefix, 'SC')
  assert.equal(settings.quotePrefix, 'FC-Q')
})

test('a blank or whitespace value falls back to the default instead of erasing it', () => {
  const settings = normalizeSettings({ technician: '   ', billingEntity: '' }, { home: HOME })
  assert.equal(settings.technician, DEFAULTS.technician)
  assert.equal(settings.billingEntity, DEFAULTS.billingEntity)
})

test('resolveTemplate takes an absolute name over the template folder', () => {
  const settings = normalizeSettings({ quoteTemplate: path.resolve(path.sep, 'shared', 'Corp Quote.docx') }, { home: HOME })
  assert.equal(resolveTemplate(settings, 'quote'), path.resolve(path.sep, 'shared', 'Corp Quote.docx'))

  const relative = normalizeSettings({}, { home: HOME })
  assert.equal(resolveTemplate(relative, 'report'), path.join(relative.templateDir, DEFAULTS.reportTemplate))
})

test('every field the Setup tab renders has a default and a place in DEFAULTS', () => {
  // Without this, adding a row to SETTING_FIELDS silently produces an input that
  // saves into a key normalizeSettings throws away, or one that lands in a
  // section the renderer never draws.
  const KINDS = ['text', 'textarea', 'number', 'path', 'choice', 'secret']
  const groups = new Set(SETTING_GROUPS.map(group => group.id))
  for (const field of SETTING_FIELDS) {
    assert.ok(field.key, 'field has a key')
    assert.ok(field.label, `${field.key} has a label`)
    assert.ok(KINDS.includes(field.kind), `${field.key} has a known kind`)
    assert.ok(groups.has(field.group), `${field.key} belongs to a group the Setup tab draws`)
    assert.ok(Object.hasOwn(DEFAULTS, field.key), `${field.key} exists in DEFAULTS`)
    if (field.kind === 'choice') {
      assert.ok(field.options?.length || field.optionsFrom, `${field.key} offers options`)
    }
  }
})

test('the folder fields the Setup tab renders offer a Browse button', () => {
  // pythonPath is the one folder that must stay typed: a chooser cannot point
  // at an interpreter file, only at a folder.
  for (const field of SETTING_FIELDS.filter(entry => entry.kind === 'path')) {
    const expected = field.key !== 'pythonPath'
    assert.equal(field.browse !== false, expected, `${field.key} browse state`)
  }
})

test('the database fields default to a local database that always works', () => {
  const settings = normalizeSettings({}, { home: HOME })
  assert.equal(settings.dbMode, 'local')
  assert.equal(settings.dbDriver, 'sqlserver')
  assert.equal(settings.dbPort, '')
  assert.equal(settings.dbEncrypt, true)
  assert.equal(settings.syncEnabled, true)

  const server = normalizeSettings({ dbMode: 'server', dbServer: 'tcp:shop-sql', dbPort: 14330 }, { home: HOME })
  assert.equal(server.dbMode, 'server')
  assert.equal(server.dbServer, 'shop-sql', 'a pasted tcp: prefix is stripped')
  assert.equal(server.dbPort, '14330', 'the port is kept as text so a blank field stays blank')

  assert.equal(normalizeSettings({ dbMode: 'sideways' }, { home: HOME }).dbMode, 'local')
  assert.equal(normalizeSettings({ dbPort: 'not a port' }, { home: HOME }).dbPort, '')
  // Bounded like every other number: the clamp is visible in the field on the
  // next render, so a mistyped port cannot silently reach a different server.
  assert.equal(normalizeSettings({ dbPort: 99999 }, { home: HOME }).dbPort, String(BOUNDS.dbPort.max))
})

test('every numeric field declares the bounds it is clamped to', () => {
  for (const field of SETTING_FIELDS.filter(entry => entry.kind === 'number')) {
    assert.ok(Number.isFinite(field.min), `${field.key} declares min`)
    assert.ok(Number.isFinite(field.max), `${field.key} declares max`)
    assert.ok(field.max > field.min, `${field.key} max above min`)
  }
})

test('the round trip through a saved settings file is stable', () => {
  const first = normalizeSettings({ technician: 'J. Rivera', quotePrefix: 'q' }, { home: HOME })
  const second = normalizeSettings(JSON.parse(JSON.stringify(first)), { home: HOME })
  assert.deepEqual(second, first)
})
