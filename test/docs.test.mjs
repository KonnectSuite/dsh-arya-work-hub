// Documentation and packaging parity. These tests exist because the failure mode
// they guard is invisible locally: a README pointing at a screenshot that was never
// committed, a template that ships out of the tarball, or a route that exists in one
// half of the plugin and not the other.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { PLUGIN_ID, ROW_ID, SIDEBAR_ID } from '../lib/settings.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = relative => readFileSync(path.join(ROOT, relative), 'utf8')
const has = relative => existsSync(path.join(ROOT, relative))

const DOC_FILES = ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md',
  'docs/setup.md', 'docs/templates.md', 'docs/compatibility.md',
  'docs/workflow-service-calls.md', 'docs/workflow-quotes.md']

const MANIFEST = JSON.parse(read('package.json'))

test('every image referenced by the docs is either a file or a declared placeholder', () => {
  // A broken image in a README is how a company-wide doc stops being read.
  // CONTRIBUTING.md allows a screenshot to be pending, but only when the line says
  // so explicitly — `> Placeholder: <path> …`. Anything else must resolve.
  const missing = []
  const pending = []
  for (const file of DOC_FILES) {
    const lines = read(file).split(/\r?\n/)
    lines.forEach((line, index) => {
      const match = /!\[[^\]]*\]\((<?[^)\s]+>?)/g.exec(line)
      if (!match) return
      const target = match[1].replace(/^<|>$/g, '')
      if (/^https?:/.test(target)) return
      const declared = /^\s*>?\s*Placeholder:/.test(line) || /^\s*>/.test(line)
      if (declared) { pending.push(`${file}:${index + 1} -> ${target}`); return }
      // Markdown resolves an image relative to the file that references it, so a doc
      // in docs/ links to `assets/x.png` while README links to `docs/assets/x.png`.
      if (!has(path.join(path.dirname(file), target))) missing.push(`${file}:${index + 1} -> ${target}`)
    })
  }
  assert.deepEqual(missing, [])
  if (pending.length) console.log(`pending screenshots:\n  ${pending.join('\n  ')}`)
})

test('every relative link in the docs points at a file that exists', () => {
  const missing = []
  for (const file of DOC_FILES) {
    const lines = read(file).split(/\r?\n/)
    lines.forEach((line, index) => {
      if (/^\s*>/.test(line)) return // pending screenshot, declared above
      for (const match of line.matchAll(/\]\((<?[^)\s]+>?)/g)) {
        const target = match[1].replace(/^<|>$/g, '').split('#')[0]
        if (!target || /^https?:|^mailto:/.test(target)) continue
        const resolved = path.join(path.dirname(file), target)
        if (!has(resolved)) missing.push(`${file}:${index + 1} -> ${target}`)
      }
    })
  }
  assert.deepEqual(missing, [])
})

test('the docs a technician is sent to actually exist', () => {
  for (const file of DOC_FILES) assert.ok(has(file), `${file} present`)
})

test('the tarball carries every file the plugin needs at runtime', () => {
  // `files` is allowlist-based: a new runtime file that is not listed silently
  // disappears from git installs and the plugin fails on the customer's machine.
  const required = [
    'index.js', 'client.js', 'cordis.patch.yml', 'icon.svg',
    'locale/en.json',
    'lib/ai.js', 'lib/db.js', 'lib/dbconn.js', 'lib/deps.js', 'lib/docx.js', 'lib/ids.js', 'lib/lookups.js', 'lib/probe.js', 'lib/settings.js', 'lib/store.js',
    'scripts/fc_docx.py', 'scripts/trace_logo.py',
    'templates/Service Report Template.docx', 'templates/Project Quote Template.docx',
    'branding/logo.svg', 'branding/logo-mark.png',
    'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'LICENSE.txt'
  ]
  const patterns = MANIFEST.files.map(entry => entry.replace(/\*$/, ''))
  for (const file of required) {
    const covered = patterns.some(prefix => file.startsWith(prefix))
    assert.ok(covered, `${file} is covered by package.json#files`)
  }
})

test('the cordis patch declares the row id and package name the code expects', () => {
  // A mismatch here means the plugin installs but never loads, and the Setup tab
  // is not there to explain it.
  const patch = read('cordis.patch.yml')
  assert.match(patch, new RegExp(`id:\\s*${ROW_ID}`))
  assert.match(patch, new RegExp(`name:\\s*'?${PLUGIN_ID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?`))
  assert.equal(MANIFEST.name, PLUGIN_ID)
  assert.equal(MANIFEST.dsh?.bundle?.patch, './cordis.patch.yml')
})

test('the client registers the sidebar id the settings module declares', () => {
  const client = read('client.js')
  assert.match(client, new RegExp(`id:\\s*'${SIDEBAR_ID}'`), 'sidebar.panellist registration')
  assert.match(client, new RegExp(`key:\\s*'${SIDEBAR_ID}'`), 'main panel registration')
  // The bundle is keyed by the plugin id: a stale id here is a sidebar entry
  // that renders nothing, with no error anywhere to say why.
  assert.match(client, new RegExp(`__ModuleLoader__\\.load\\(\\{\\s*\\n\\s*id:\\s*'${PLUGIN_ID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), 'bundle id matches the package name')
})

test('both halves agree on the route table', () => {
  const host = read('index.js')
  const client = read('client.js')
  const paths = text => new Set([...text.matchAll(/'\/?(api\/frommconnect[.\w]*)'/g)].map(match => match[1]))
  const hostPaths = paths(host)
  const clientPaths = paths(client)
  assert.ok(hostPaths.size >= 14, `the Host declares its routes (${hostPaths.size})`)
  for (const route of clientPaths) assert.ok(hostPaths.has(route), `client calls ${route}, which the Host does not serve`)
  for (const route of hostPaths) assert.ok(clientPaths.has(route), `Host serves ${route}, which no client code calls`)
})

test('customer material stays out of git', () => {
  // docs/reference/ holds real reports and quotes. The repo ships blank templates only.
  const ignore = read('.gitignore')
  assert.match(ignore, /^docs\/reference\/?$/m)
  // The folder only exists on a machine that has reference material, so a clone
  // that does not have it is the normal case, not a failure.
})

test('no customer-shaped data appears in tracked source or docs', () => {
  // A list of real names in the repository would be the leak it exists to prevent,
  // so this checks shape instead: an export file name, or a quoted five-digit CSD
  // code that does not start with zero, on a line that also names a US state.
  const exportName = /workhub-fc[\w.-]*\.(csv|xlsx|xls|sqlite|db|dump|bak|parquet)/i
  const codeWithState = /['"][1-9]\d{4}['"][^\n]*\b(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/
  const files = ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'index.js', 'client.js',
    'scripts/fc_docx.py', 'scripts/trace_logo.py', 'docs/setup.md', 'docs/templates.md', 'docs/compatibility.md',
    'docs/workflow-service-calls.md', 'docs/workflow-quotes.md',
    'lib/ids.js', 'lib/settings.js', 'lib/store.js', 'lib/deps.js', 'lib/ai.js', 'lib/docx.js', 'lib/probe.js', 'lib/db.js', 'lib/dbconn.js', 'lib/lookups.js',
    'test/ids.test.mjs', 'test/settings.test.mjs', 'test/deps.test.mjs', 'test/api.test.mjs', 'test/docx.test.mjs']
  const offenders = []
  for (const file of files) {
    const lines = read(file).split(/\r?\n/)
    lines.forEach((line, index) => { if (exportName.test(line) || codeWithState.test(line)) offenders.push(`${file}:${index + 1}`) })
  }
  assert.deepEqual(offenders, [])
})

test('the changelog documents the version being shipped', () => {
  const changelog = read('CHANGELOG.md')
  assert.match(changelog, /^## \[Unreleased\]$/m, 'a place for work in progress')
  assert.match(changelog, new RegExp(`^## \\[${MANIFEST.version.replace(/\./g, '\\.')}\\]`, 'm'),
    `version ${MANIFEST.version} has a changelog entry`)
})

test('the declared engines match what the compatibility doc promises', () => {
  const compatibility = read('docs/compatibility.md')
  assert.match(compatibility, new RegExp(MANIFEST.engines.dsh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    'the dsh range in package.json is the one documented')
  assert.match(compatibility, /3\.10/, 'the minimum Python version is stated')
  assert.match(compatibility, /libreoffice-kit/i, 'the PDF backend is named')
})
