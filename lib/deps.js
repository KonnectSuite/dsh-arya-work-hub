// Turns raw probe results into the dependency table the Setup tab renders.
//
// Pure module: it never touches the filesystem, `ctx` or a clock. That is what
// makes the table testable — test/deps.test.mjs feeds it probe-shaped objects
// and asserts the state and the action for every row.
//
// The `action` field is load-bearing: the button is only rendered when an
// action is present, so the UI cannot offer something the Host would refuse.

import { PYTHON_DOCX_NAME, PYTHON_DOCX_SPEC } from './probe.js'

export const STATES = Object.freeze(['ok', 'missing', 'broken', 'outdated', 'unknown'])

export const DEPENDENCY_ROWS = Object.freeze([
  { id: 'connection', label: 'Route carrier (connection.fetch)', required: true },
  { id: 'llm', label: 'Model access (llm + a configured provider)', required: true },
  { id: 'office', label: 'PDF conversion (officeKit)', required: true },
  { id: 'python', label: 'Python interpreter (3.10 or newer)', required: true },
  { id: 'python-docx', label: `${PYTHON_DOCX_NAME} (${PYTHON_DOCX_SPEC.slice(PYTHON_DOCX_NAME.length)})`, required: true },
  { id: 'templates', label: 'Word templates present', required: true },
  { id: 'dirs', label: 'Writable folders', required: true },
  { id: 'dbclient', label: 'Database client (psql or sqlcmd, only in shared mode)', required: false },
  { id: 'git', label: 'git (only needed to install from GitHub)', required: false }
])

function row(id, { state, detail, action, command }) {
  const meta = DEPENDENCY_ROWS.find(entry => entry.id === id)
  return {
    id,
    label: meta.label,
    required: meta.required,
    state: STATES.includes(state) ? state : 'unknown',
    detail: detail ?? '',
    action: action ?? null,
    command: command ?? null
  }
}

/**
 * @param features   { connection, llm, officeKit, providers }
 * @param python     result of lib/probe.js probePython(), or null when not probed
 * @param templates  [{ name, path, exists, size }]
 * @param dirs       [{ name, path, writable, error }]
 * @param git        { state, version } or null
 */
export function buildDependencyReport({ features = {}, python = null, templates = [], dirs = [], git = null, database = null } = {}) {
  const rows = []

  rows.push(
    features.connection
      ? row('connection', { state: 'ok', detail: 'Plugin routes are reachable from the browser.' })
      : row('connection', {
        state: 'missing',
        detail: 'The Host does not expose connection.fetch. Update AryaCode / DeepSeek Harness.',
        action: null
      })
  )

  if (!features.llm) {
    rows.push(row('llm', {
      state: 'missing',
      detail: 'The Host has no llm service. Update AryaCode / DeepSeek Harness.',
      action: null
    }))
  } else if (!features.providers) {
    rows.push(row('llm', {
      state: 'missing',
      detail: 'No model provider is configured. Add one in Settings, or pick a chat model and press Test model.',
      action: 'test-model'
    }))
  } else {
    rows.push(row('llm', {
      state: 'ok',
      detail: `${features.providers} provider(s) available.${features.model ? ` Using ${features.model}.` : ' Following the chat model.'}`
    }))
  }

  rows.push(
    features.officeKit
      ? row('office', { state: 'ok', detail: 'LibreOffice Kit ships inside AryaCode; nothing to install.' })
      : row('office', {
        state: 'missing',
        detail: 'The Host exposes neither the officeKit (AryaCode 0.3.0+) nor the officeToPdf PDF service, so DOCX cannot be converted to PDF. Word drafts are still generated. Update AryaCode / DeepSeek Harness.',
        action: null
      })
  )

  if (!python) {
    rows.push(row('python', { state: 'unknown', detail: 'Not probed yet. Press Re-detect.', action: 're-detect' }))
    rows.push(row('python-docx', { state: 'unknown', detail: 'Needs a working interpreter first.', action: null }))
  } else if (!python.interpreter) {
    const seen = (python.candidates ?? []).map(c => `${c.path} (${c.state === 'broken' ? 'broken' : 'not found'})`).join('; ')
    rows.push(row('python', {
      state: 'missing',
      detail: `No interpreter could be started. Tried: ${seen || 'nothing'}. Install Python 3.10+ or point "Python interpreter" at a working one.`,
      action: null
    }))
    rows.push(row('python-docx', { state: 'missing', detail: 'Needs a working interpreter first.', action: null }))
  } else {
    if (python.configuredProblem) {
      // A working fallback exists, so the plugin runs — but the interpreter the user
      // named deliberately is broken. Reporting "ok" would hide that from them.
      rows.push(row('python', {
        state: 'broken',
        detail: `Configured path ${python.configuredProblem.path} is ${python.configuredProblem.state} (${python.configuredProblem.detail ?? 'no detail'}). Using ${python.interpreter.path} instead — clear the setting or repair that install.`,
        action: 're-detect'
      }))
    } else {
      rows.push(row('python', {
        state: 'ok',
        detail: `${python.interpreter.version} — ${python.interpreter.path}`
      }))
    }

    if (python.docx?.installed) {
      const version = python.docx.version
      // python-docx 1.2 introduced nothing this plugin depends on, but the
      // template filler relies on run-level text round-tripping that predates
      // it; the floor is what we have actually tested.
      const below = version !== 'unknown' && /^0\./.test(version)
      rows.push(row('python-docx', {
        state: below ? 'outdated' : 'ok',
        detail: `${version} installed in ${python.interpreter.path}`,
        action: below ? 'pip-upgrade' : null,
        command: `"${python.interpreter.path}" -m pip install --upgrade "${PYTHON_DOCX_SPEC}"`
      }))
    } else {
      rows.push(row('python-docx', {
        state: 'missing',
        detail: `Not importable from ${python.interpreter.path}. Install it with the button below (writes into that interpreter's site-packages).`,
        action: 'pip-install',
        command: `"${python.interpreter.path}" -m pip install "${PYTHON_DOCX_SPEC}"`
      }))
    }
  }

  const missingTemplates = templates.filter(entry => !entry.exists || !entry.size)
  if (templates.length === 0) {
    rows.push(row('templates', { state: 'unknown', detail: 'Not probed yet. Press Re-detect.', action: 'restore-templates' }))
  } else if (missingTemplates.length) {
    rows.push(row('templates', {
      state: 'missing',
      detail: `Missing: ${missingTemplates.map(entry => entry.name).join(', ')} in ${templates[0].dir ?? 'the template folder'}. Restore the bundled copies or put your own files there.`,
      action: 'restore-templates'
    }))
  } else {
    rows.push(row('templates', {
      state: 'ok',
      detail: `${templates.length} template(s) in ${templates[0].dir ?? 'the template folder'}. Edit them freely; the filler matches on labels, not byte offsets.`
    }))
  }

  const badDirs = dirs.filter(entry => !entry.writable)
  if (dirs.length === 0) {
    rows.push(row('dirs', { state: 'unknown', detail: 'Not probed yet. Press Re-detect.', action: 're-detect' }))
  } else if (badDirs.length) {
    rows.push(row('dirs', {
      state: 'broken',
      detail: `Not writable: ${badDirs.map(entry => `${entry.name} (${entry.path})${entry.error ? ` — ${entry.error}` : ''}`).join('; ')}. Change the path in Settings or fix the folder permissions.`,
      action: null
    }))
  } else {
    rows.push(row('dirs', { state: 'ok', detail: `${dirs.length} folder(s) ready: ${dirs.map(entry => entry.path).join(', ')}` }))
  }

  // The client that talks to the shared server. It is invisible while records
  // live on this computer — which is exactly why it belongs in this table: the
  // day someone switches to "Shared server", a missing psql must be a red row
  // here, not a mystery on the first sync.
  const client = database?.client ?? 'psql'
  const install = database?.install ?? null
  // Formatted here, not in lib/tools.js, so this module stays free of `fs`.
  const mb = bytes => (Number(bytes) || 0) < 1048576
    ? `${Math.max(1, Math.round((Number(bytes) || 0) / 1024))} KB`
    : `${Math.round((Number(bytes) || 0) / 1048576)} MB`
  const dbClientRow = (() => {
    if (!database) return row('dbclient', { state: 'unknown', detail: 'Not probed.' })
    if (!database.shared) {
      return row('dbclient', { state: 'ok', detail: 'Not needed while records live on this computer.' })
    }
    if (database.location?.found) {
      return row('dbclient', { state: 'ok', detail: `${database.location.command}` })
    }
    // While the download runs the row keeps saying "missing" — it is not
    // installed yet — but the detail carries the only thing the reader wants.
    if (install?.state === 'running') {
      const percent = install.total ? Math.floor((install.received / install.total) * 100) : 0
      const detail = install.stage === 'unpacking'
        ? `Installing ${client}: unpacking the download…`
        : `Installing ${client}: ${percent}% — ${mb(install.received)} of ${mb(install.total)}. This takes a few minutes.`
      return row('dbclient', { state: 'missing', detail })
    }
    const looked = (database.location?.looked ?? []).slice(0, 3).join('; ')
    const failed = install?.state === 'failed' ? ` Last attempt failed: ${install.error}` : ''
    return row('dbclient', {
      state: 'missing',
      detail: `${client} is not installed${looked ? ` (looked in ${looked})` : ''}. Install the ${database.driver === 'postgres' ? 'PostgreSQL client tools' : 'SQL Server command-line tools'}, or set "Database client" under Folders.${failed}`,
      // Only psql can be fetched from here; sqlcmd comes with the SQL Server
      // tooling and is installed by hand.
      action: database.installable ? 'install-dbclient' : null
    })
  })()
  rows.push(dbClientRow)

  if (!git) {
    rows.push(row('git', { state: 'unknown', detail: 'Not probed.' }))
  } else if (git.state === 'ok') {
    rows.push(row('git', { state: 'ok', detail: `git ${git.version}` }))
  } else {
    rows.push(row('git', {
      state: 'missing',
      detail: 'git is only needed to install this plugin from GitHub; the plugin itself does not call it.',
      action: null
    }))
  }

  return summarise(rows)
}

export function summarise(rows) {
  const required = rows.filter(entry => entry.required)
  const ready = required.filter(entry => entry.state === 'ok').length
  const attention = required.filter(entry => entry.state !== 'ok')
  return {
    rows,
    summary: {
      total: required.length,
      ready,
      attention: attention.length,
      // Only items with a button can be fixed from inside the plugin; the rest
      // need an AryaCode update or a system install, and the banner should not
      // imply otherwise.
      fixable: attention.filter(entry => entry.action).length,
      attentionIds: attention.map(entry => entry.id)
    }
  }
}
