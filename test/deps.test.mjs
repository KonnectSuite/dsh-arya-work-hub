// The dependency table. This is the only screen that tells a technician whether
// the plugin can produce a PDF today, so the state and — more importantly — the
// presence or absence of a button are pinned here rather than eyeballed.

import test from 'node:test'
import assert from 'node:assert/strict'

import { STATES, DEPENDENCY_ROWS, buildDependencyReport, summarise } from '../lib/deps.js'
import { PYTHON_DOCX_SPEC } from '../lib/probe.js'

const HEALTHY_PYTHON = {
  interpreter: { path: 'C:\\python\\python.exe', version: '3.12.14', state: 'ok' },
  docx: { installed: true, version: '1.2.0' },
  candidates: []
}

const TEMPLATES = [
  { name: 'Service Report Template.docx', dir: 'C:\\fc\\templates', path: 'C:\\fc\\templates\\Service Report Template.docx', exists: true, size: 14_118 },
  { name: 'Project Quote Template.docx', dir: 'C:\\fc\\templates', path: 'C:\\fc\\templates\\Project Quote Template.docx', exists: true, size: 48_427 }
]

const DIRS = [
  { name: 'Templates', path: 'C:\\fc\\templates', writable: true },
  { name: 'Data', path: 'C:\\fc\\data', writable: true },
  { name: 'Output', path: 'C:\\fc\\output', writable: true }
]

const ALL_GOOD = {
  features: { connection: true, llm: true, officeToPdf: true, providers: 2, model: 'qwencloud-token-plan/deepseek-v4.1-flash-1017' },
  python: HEALTHY_PYTHON,
  templates: TEMPLATES,
  dirs: DIRS,
  git: { state: 'ok', version: '2.54.0' }
}

function rowById(report, id) {
  const found = report.rows.find(entry => entry.id === id)
  assert.ok(found, `row ${id} present`)
  return found
}

test('every declared row is emitted exactly once', () => {
  const report = buildDependencyReport(ALL_GOOD)
  assert.equal(report.rows.length, DEPENDENCY_ROWS.length)
  for (const meta of DEPENDENCY_ROWS) {
    const matches = report.rows.filter(entry => entry.id === meta.id)
    assert.equal(matches.length, 1, `${meta.id} appears once`)
    assert.equal(matches[0].required, meta.required)
    assert.equal(matches[0].label, meta.label)
  }
})

test('a healthy install shows every required row as ok and nothing to fix', () => {
  const report = buildDependencyReport(ALL_GOOD)
  for (const meta of DEPENDENCY_ROWS.filter(entry => entry.required)) {
    assert.equal(rowById(report, meta.id).state, 'ok', `${meta.id} ok`)
  }
  assert.deepEqual(report.summary, { total: 7, ready: 7, attention: 0, fixable: 0, attentionIds: [] })
})

test('states are always drawn from the known vocabulary', () => {
  const report = buildDependencyReport({ features: {}, python: undefined })
  for (const entry of report.rows) {
    assert.ok(STATES.includes(entry.state), `${entry.id} has a known state, got ${entry.state}`)
  }
})

test('a missing interpreter is reported as missing with no install button', () => {
  // Installing a package needs an interpreter to install it INTO. Offering the
  // button here would fire pip at nothing and blame pip for the failure.
  const report = buildDependencyReport({ ...ALL_GOOD, python: { interpreter: null, docx: null, candidates: [{ path: 'python', state: 'broken' }] } })
  assert.equal(rowById(report, 'python').state, 'missing')
  assert.equal(rowById(report, 'python').action, null)
  assert.match(rowById(report, 'python').detail, /broken/, 'the detail says which candidate failed')
  assert.equal(rowById(report, 'python-docx').state, 'missing')
  assert.equal(rowById(report, 'python-docx').action, null)
})

test('python-docx missing offers pip-install with the exact command', () => {
  const report = buildDependencyReport({ ...ALL_GOOD, python: { ...HEALTHY_PYTHON, docx: { installed: false } } })
  const row = rowById(report, 'python-docx')
  assert.equal(row.state, 'missing')
  assert.equal(row.action, 'pip-install')
  assert.ok(row.command.includes(HEALTHY_PYTHON.interpreter.path), 'command targets the probed interpreter')
  assert.ok(row.command.includes(PYTHON_DOCX_SPEC), 'command installs the declared spec')
})

test('a pre-1.0 python-docx is flagged outdated with pip-upgrade', () => {
  const report = buildDependencyReport({ ...ALL_GOOD, python: { ...HEALTHY_PYTHON, docx: { installed: true, version: '0.8.11' } } })
  assert.equal(rowById(report, 'python-docx').state, 'outdated')
  assert.equal(rowById(report, 'python-docx').action, 'pip-upgrade')
})

test('a deleted template offers restore, and says which one', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    templates: [{ ...TEMPLATES[0], exists: false, size: 0 }, TEMPLATES[1]]
  })
  const row = rowById(report, 'templates')
  assert.equal(row.state, 'missing')
  assert.equal(row.action, 'restore-templates')
  assert.match(row.detail, /Service Report Template\.docx/)
})

test('an unwritable output folder is broken and has no button, because only the user can fix permissions', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    dirs: [DIRS[0], DIRS[1], { name: 'Output', path: 'N:\\readonly', writable: false, error: 'EPERM' }]
  })
  const row = rowById(report, 'dirs')
  assert.equal(row.state, 'broken')
  assert.equal(row.action, null)
  assert.match(row.detail, /Output/)
  assert.match(row.detail, /EPERM/)
})

test('git is the only optional row and never counts toward the attention banner', () => {
  const report = buildDependencyReport({ ...ALL_GOOD, git: { state: 'missing' } })
  assert.equal(rowById(report, 'git').state, 'missing')
  assert.equal(rowById(report, 'git').required, false)
  assert.deepEqual(report.summary, { total: 7, ready: 7, attention: 0, fixable: 0, attentionIds: [] })
})

test('no model provider is fixable from inside the plugin; no route carrier is not', () => {
  const noProvider = buildDependencyReport({ ...ALL_GOOD, features: { connection: true, llm: true, officeToPdf: true, providers: 0 } })
  assert.equal(rowById(noProvider, 'llm').action, 'test-model')

  const noCarrier = buildDependencyReport({ ...ALL_GOOD, features: { connection: false, llm: true, officeToPdf: true, providers: 2 } })
  assert.equal(rowById(noCarrier, 'connection').state, 'missing')
  assert.equal(rowById(noCarrier, 'connection').action, null, 'an AryaCode update is not something this plugin can do')

  assert.equal(noProvider.summary.fixable, 1)
  assert.equal(noCarrier.summary.fixable, 0)
  assert.deepEqual(noCarrier.summary.attentionIds, ['connection'])
})

test('unprobed rows say so instead of guessing', () => {
  const report = buildDependencyReport({})
  assert.equal(rowById(report, 'python').state, 'unknown')
  assert.equal(rowById(report, 'python').action, 're-detect')
  assert.equal(rowById(report, 'templates').state, 'unknown')
  assert.equal(rowById(report, 'dirs').state, 'unknown')
  assert.equal(rowById(report, 'git').state, 'unknown')
})

test('summarise ignores optional rows and counts only actionable problems as fixable', () => {
  const rows = [
    { id: 'a', required: true, state: 'ok', action: null },
    { id: 'b', required: true, state: 'missing', action: 'pip-install' },
    { id: 'c', required: true, state: 'broken', action: null },
    { id: 'd', required: false, state: 'missing', action: 're-detect' }
  ]
  assert.deepEqual(summarise(rows).summary, { total: 3, ready: 1, attention: 2, fixable: 1, attentionIds: ['b', 'c'] })
})

test('a configured interpreter that cannot start is reported even when a fallback works', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    python: {
      ...HEALTHY_PYTHON,
      configuredProblem: {
        path: 'C:\\bad\\python.exe',
        state: 'broken',
        detail: "Fatal Python error: init_fs_encoding"
      }
    }
  })
  const pythonRow = rowById(report, 'python')
  assert.equal(pythonRow.state, 'broken', 'a deliberately configured path must not be reported ok just because a fallback ran')
  assert.match(pythonRow.detail, /C:\\bad\\python\.exe/)
  assert.match(pythonRow.detail, /init_fs_encoding/)
  assert.match(pythonRow.detail, /C:\\python\\python\.exe/, 'the detail names the interpreter actually in use')
  assert.equal(pythonRow.action, 're-detect')
  // python-docx still reads from the working interpreter, so that row stays ok.
  assert.equal(rowById(report, 'python-docx').state, 'ok')
  assert.deepEqual(report.summary.attentionIds, ['python'])
})

test('the database client is only a problem when records are shared', () => {
  const local = buildDependencyReport({ ...ALL_GOOD, database: { shared: false, client: 'psql' } })
  assert.equal(rowById(local, 'dbclient').state, 'ok')
  assert.match(rowById(local, 'dbclient').detail, /Not needed/)

  const missing = buildDependencyReport({
    ...ALL_GOOD,
    database: { shared: true, driver: 'postgres', client: 'psql', installable: true, location: { found: false, looked: ['C:\\x\\psql\\bin\\psql.exe'] } }
  })
  assert.equal(rowById(missing, 'dbclient').state, 'missing')
  assert.match(rowById(missing, 'dbclient').detail, /psql is not installed/)
  assert.equal(rowById(missing, 'dbclient').action, 'install-dbclient', 'psql can be fetched from the row')

  const found = buildDependencyReport({
    ...ALL_GOOD,
    database: { shared: true, driver: 'postgres', client: 'psql', location: { found: true, command: 'C:\\tools\\psql\\bin\\psql.exe' } }
  })
  assert.equal(rowById(found, 'dbclient').state, 'ok')
  assert.match(rowById(found, 'dbclient').detail, /psql\.exe/)
})

test('sqlcmd is named but never offered as a download, because only psql is fetched', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    database: { shared: true, driver: 'sqlserver', client: 'sqlcmd', installable: false, location: { found: false, looked: [] } }
  })
  const row = rowById(report, 'dbclient')
  assert.equal(row.state, 'missing')
  assert.equal(row.action, null)
  assert.match(row.detail, /SQL Server command-line tools/)
})

test('a running install shows its percentage without claiming the client works', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    database: {
      shared: true,
      driver: 'postgres',
      client: 'psql',
      installable: true,
      location: { found: false, looked: [] },
      install: { state: 'running', stage: 'downloading', received: 162 * 1048576, total: 386 * 1048576 }
    }
  })
  const row = rowById(report, 'dbclient')
  assert.equal(row.state, 'missing', 'a download in progress is not an installed client')
  assert.equal(row.action, null, 'no second install while one runs')
  assert.match(row.detail, /41%/)
  assert.match(row.detail, /162 MB of 386 MB/)

  const unpacking = buildDependencyReport({
    ...ALL_GOOD,
    database: { shared: true, driver: 'postgres', client: 'psql', installable: true, location: { found: false, looked: [] }, install: { state: 'running', stage: 'unpacking', received: 0, total: 0 } }
  })
  assert.match(rowById(unpacking, 'dbclient').detail, /unpacking/)
})

test('a failed install says why, and still offers the button', () => {
  const report = buildDependencyReport({
    ...ALL_GOOD,
    database: {
      shared: true,
      driver: 'postgres',
      client: 'psql',
      installable: true,
      location: { found: false, looked: ['C:\\x\\psql\\bin\\psql.exe'] },
      install: { state: 'failed', error: 'The download did not finish.' }
    }
  })
  const row = rowById(report, 'dbclient')
  assert.match(row.detail, /Last attempt failed: The download did not finish\./)
  assert.equal(row.action, 'install-dbclient')
})
