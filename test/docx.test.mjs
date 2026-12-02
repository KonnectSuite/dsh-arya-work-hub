// The Word filler, driven for real. These are the only tests that touch python
// and the shipped templates, so they skip rather than fail when no interpreter
// is available — but on any machine with one they check the thing that actually
// matters: a generated document with no unfilled prompt text left in it.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { probePython } from '../lib/probe.js'
import { fill as fillDocx, outline as outlineDocx } from '../lib/docx.js'

const HERE = path.resolve(import.meta.dirname, '..')
const REPORT_TEMPLATE = path.join(HERE, 'templates', 'Service Report Template.docx')
const QUOTE_TEMPLATE = path.join(HERE, 'templates', 'Project Quote Template.docx')

// The same discovery the plugin uses at runtime, not a hardcoded path.
const probed = await probePython({ settings: { pythonPath: '' }, homedir: os.homedir() })
const python = probed.interpreter?.path
const ready = Boolean(python) && probed.docx?.installed !== false

const SKIP = ready ? false : 'no working Python interpreter with python-docx on this machine'

/** Any bracketed prompt the template author left, ignoring the figure marker. */
function unresolved(paragraphs) {
  return paragraphs
    .filter(paragraph => /\[[^\]]{3,80}\]/.test(paragraph.text ?? ''))
    .filter(paragraph => !/^\s*\[Figure/i.test(paragraph.text ?? ''))
    .map(paragraph => paragraph.text.trim())
}

async function tempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix))
}

test('the shipped templates exist and are readable', { skip: SKIP }, async () => {
  for (const template of [REPORT_TEMPLATE, QUOTE_TEMPLATE]) {
    const outline = await outlineDocx({ python, template })
    assert.ok(outline.paragraphs.length > 5, `${path.basename(template)} has content`)
    assert.ok(outline.paragraphs.some(paragraph => /\[/.test(paragraph.text ?? '')), `${path.basename(template)} still has its placeholders`)
  }
})

test("the filler's own selftest passes against the shipped templates", { skip: SKIP }, async () => {
  const { runScript } = await import('../lib/docx.js')
  const result = await runScript({ python, args: ['selftest'], timeoutMs: 120_000 })
  assert.equal(result.ok, true, JSON.stringify(result.problems ?? []))
  for (const [mode, outcome] of Object.entries(result.results ?? {})) {
    assert.deepEqual(outcome.unresolved ?? [], [], `${mode} left placeholders`)
    assert.deepEqual(outcome.warnings ?? [], [], `${mode} warned`)
  }
})

test('a filled service report contains the technician text and no prompt text', { skip: SKIP }, async () => {
  const dir = await tempDir('fc-report-')
  const out = path.join(dir, 'SC-2026-999-service-report.docx')
  const result = await fillDocx({
    python,
    template: REPORT_TEMPLATE,
    mode: 'report',
    payload: {
      title: 'Service Report',
      header: {
        client: 'Example Automation — Springfield, OH',
        serviceDates: '2026-03-04 to 2026-03-05',
        contactedBy: 'R. Ortiz (Maintenance Supervisor)',
        technician: 'Kim Phung',
        serviceType: 'Electrical Troubleshooting'
      },
      sections: {
        issueSummary: 'The Line 3 conveyor stalled with fault 214 on a cold start.',
        troubleshootingSteps: 'Checked the 24 VDC supply at the junction box and traced the safety circuit.',
        findings: 'A loosened terminal on the safety relay input intermittently dropped the circuit.',
        correctiveAction: 'Re-torqued the terminal and added a tag to the PM checklist.',
        recommendations: 'Include the junction box terminals in the quarterly panel inspection.'
      }
    },
    out,
    tmpDir: dir
  })
  assert.equal(result.out, out)
  assert.deepEqual(result.warnings ?? [], [], 'no unmatched fields')

  const outline = await outlineDocx({ python, template: out })
  assert.deepEqual(unresolved(outline.paragraphs), [])
  const text = outline.paragraphs.map(paragraph => paragraph.text).join('\n')
  for (const fragment of ['Example Automation — Springfield, OH', 'fault 214', 'Re-torqued the terminal', 'Kim Phung']) {
    assert.ok(text.includes(fragment), `the report contains "${fragment}"`)
  }
  assert.ok(!/Service Report Template/.test(text), 'the template title is not carried into a customer document')
})

test('a filled quote carries the drafted wording and scales the activity bullets', { skip: SKIP }, async () => {
  const dir = await tempDir('fc-quote-')
  const out = path.join(dir, 'FC-Q-2026-999-quote.docx')
  const activities = [
    'Review the existing HMI application and I/O list',
    'Develop seven (7) operator screens in FactoryTalk View SE',
    'Build the alarm and event structure',
    'Configure historical data logging',
    'Commission the application at the line',
    'Provide as-built documentation',
    'Train two (2) operators per shift'
  ]
  const result = await fillDocx({
    python,
    template: QUOTE_TEMPLATE,
    mode: 'quote',
    payload: {
      fields: {
        title: 'QUOTE FOR Line 3 Controls Upgrade',
        customer: 'Example Automation',
        projectName: 'Line 3 Controls Upgrade',
        technology: 'Allen-Bradley ControlLogix / PointIO',
        licensing: 'Not applicable (migration project)',
        scopeShort: 'Replace eight (8) obsolete legacy HMI dashboards with FactoryTalk View SE.',
        summary: 'The upgrade restores process visibility on line three and removes a failed spare dependency.',
        scopeProse: 'Example Automation has requested FrommConnect provide a proposal for a ControlLogix Line 3 upgrade to restore line visibility. This HMI application will provide operators a single consistent view of the line.',
        activities,
        providerResponsibilities: ['Provide as-built documentation', 'Perform remote engineering'],
        customerResponsibilities: ['Provide updated electrical drawings', 'Grant network access to the line'],
        assumptions: ['Controllers are compatible with the platform data access'],
        deliveryRemote: 'Engineering will be performed remotely by FrommConnect engineers.',
        deliveryOnSite: 'On-site commissioning support may be provided upon request.',
        paymentSchedule: '50% upon project kickoff; 50% upon project completion and acceptance',
        terms: 'Net 30 days from invoice date',
        billingEntity: 'FrommConnect'
      }
    },
    out,
    tmpDir: dir
  })
  assert.deepEqual(result.warnings ?? [], [], 'no unmatched fields')

  const outline = await outlineDocx({ python, template: out })
  assert.deepEqual(unresolved(outline.paragraphs), [])

  const text = outline.paragraphs.map(paragraph => paragraph.text).join('\n')
  for (const fragment of ['QUOTE FOR Line 3 PROCESS CONTROLS UPGRADE'.slice(0, 10), 'Example Automation', 'Net 30 days from invoice date', 'All purchase orders should be made out to FrommConnect']) {
    assert.ok(text.toLowerCase().includes(fragment.toLowerCase()), `the quote contains "${fragment}"`)
  }

  // The bullet block grew from the template's eight prompts to the seven activities.
  const lines = outline.paragraphs
  const start = lines.findIndex(paragraph => /will perform the following activities/i.test(paragraph.text ?? ''))
  assert.ok(start >= 0, 'the activities anchor is still present')
  const end = lines.findIndex((paragraph, index) => index > start && /^Project Delivery/i.test((paragraph.text ?? '').trim()))
  const bullets = lines.slice(start + 1, end === -1 ? undefined : end).filter(paragraph => paragraph.style === 'List Bullet')
  assert.equal(bullets.length, activities.length, 'one bullet per activity')
  assert.match(bullets[0].text, /Review the existing HMI/)
  assert.match(bullets.at(-1).text, /Train two \(2\) operators/)
})

test('a template the user replaced does not crash the fill; it warns instead', { skip: SKIP }, async () => {
  // A company that rewrites the template must get a document plus a warning list,
  // not an exception: the filler matches on anchors it may no longer recognise.
  const dir = await tempDir('fc-custom-')
  const custom = path.join(dir, 'Custom Quote.docx')
  const script = [
    'from docx import Document',
    'doc = Document()',
    'doc.add_paragraph("QUOTE FOR [DASHBOARD/PROJECT NAME]")',
    'doc.add_paragraph("Customer: [Customer Name]")',
    `doc.save(${JSON.stringify(custom)})`
  ].join('\n')
  const scriptPath = path.join(dir, 'make_blank.py')
  await fs.writeFile(scriptPath, script, 'utf8')
  const { execFile } = await import('node:child_process')
  await new Promise((resolve, reject) => execFile(python, ['-I', scriptPath], error => (error ? reject(error) : resolve())))

  const out = path.join(dir, 'custom-filled.docx')
  const result = await fillDocx({
    python,
    template: custom,
    mode: 'quote',
    payload: { fields: { title: 'QUOTE FOR TEST', customer: 'Test Customer', activities: ['One thing'] } },
    out,
    tmpDir: dir
  })
  assert.ok(await fs.stat(out), 'a document was still produced')
  assert.ok(Array.isArray(result.warnings), 'and the unmatched parts were reported')

  const outline = await outlineDocx({ python, template: out })
  assert.match(outline.paragraphs[0].text, /TEST/)
  assert.match(outline.paragraphs[1].text, /Test Customer/)
})
