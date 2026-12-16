// Talking to scripts/fc_docx.py and to the Host's DOCX→PDF converter.
//
// Two rules shape this module. First, the payload travels to Python in a file,
// never on the command line: quote payloads are long, contain quotes and
// non-ASCII, and Windows command lines break on all of it. Second, the
// interpreter is always invoked with `-I` (isolated) from its own directory,
// because an ambient PYTHONPATH/PYTHONHOME is exactly what makes an otherwise
// healthy interpreter fail to start.

import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'fc_docx.py')

export class DocxError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'DocxError'
    this.code = code
  }
}

function run(file, args, { cwd, timeoutMs }) {
  return new Promise(resolve => {
    const env = { ...process.env }
    delete env.PYTHONHOME
    delete env.PYTHONPATH
    execFile(file, args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        code: error ? (typeof error.code === 'number' ? error.code : error.errno ?? -1) : 0,
        timedOut: Boolean(error && error.killed),
        spawnError: error && !stdout && !stderr ? error.message : undefined,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? '')
      })
    })
  })
}

/**
 * Run one subcommand of fc_docx.py and parse its JSON reply on stdout.
 * Diagnostics are reported separately from the result so a warning never looks
 * like a failure to the caller.
 */
export async function runScript({ python, args, timeoutMs = 120_000 }) {
  if (!python) throw new DocxError('no_python', 'No working Python interpreter. Open Setup to see why.')
  const result = await run(python, ['-I', SCRIPT, ...args], {
    cwd: path.dirname(SCRIPT),
    timeoutMs
  })
  if (result.timedOut) throw new DocxError('timeout', `The template tool timed out after ${Math.round(timeoutMs / 1000)}s.`)
  if (result.spawnError) throw new DocxError('no_python', `${python}: ${result.spawnError}`)

  let payload = null
  try {
    payload = JSON.parse(result.stdout.trim())
  } catch {
    // fall through to the error branch below
  }
  if (!payload) {
    const detail = (result.stderr || result.stdout || '').trim().split(/\r?\n/).slice(-6).join(' | ')
    throw new DocxError('tool_failed', `The template tool failed${result.ok ? '' : ` (exit ${result.code})`}: ${detail.slice(0, 500)}`)
  }
  if (payload.error) throw new DocxError(payload.code ?? 'tool_failed', payload.error)
  return payload
}

/** [{ index, style, text }] for a template — also what the model is shown. */
export async function outline({ python, template }) {
  const payload = await runScript({ python, args: ['outline', '--template', template] })
  return { paragraphs: payload.paragraphs ?? [], warnings: payload.warnings ?? [] }
}

/**
 * Fill a template. The payload is written to `tmpDir` first; the returned
 * `warnings` list is what the UI shows when a user has edited a template so
 * much that an anchor disappeared.
 */
export async function fill({ python, template, mode, payload, out, tmpDir }) {
  await fs.mkdir(tmpDir, { recursive: true })
  const payloadPath = path.join(tmpDir, `${path.basename(out).replace(/\W+/g, '-')}.payload.json`)
  await fs.writeFile(payloadPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  try {
    return await runScript({
      python,
      args: ['fill', '--template', template, '--mode', mode, '--payload', payloadPath, '--out', out],
      timeoutMs: 180_000
    })
  } finally {
    await fs.rm(payloadPath, { force: true }).catch(() => {})
  }
}

/**
 * DOCX → PDF through the Host's officeKit service (AryaCode 0.3.0+; earlier hosts:
 * officeToPdf), backed by LibreOffice Kit.
 *
 * The converter wants a source descriptor rather than a path, so the bytes are
 * read here; `version` is the file's mtime, which is what the converter's cache
 * key uses to decide whether it may reuse a previous render.
 */
export async function toPdf({ officeKit, docxPath, pdfPath }) {
  if (!officeKit) throw new DocxError('no_office', 'The Host has no PDF converter (officeKit). The Word draft was still written.')
  const stats = await fs.stat(docxPath)
  const version = String(Math.round(stats.mtimeMs))
  const result = await officeKit.convert({
    extension: 'docx',
    priority: 'foreground',
    source: {
      key: path.basename(docxPath),
      version,
      read: async () => ({ bytes: new Uint8Array(await fs.readFile(docxPath)), version })
    }
  })
  await fs.mkdir(path.dirname(pdfPath), { recursive: true })
  await fs.writeFile(pdfPath, result.pdf)
  return { missingFonts: result.missingFonts ?? [] }
}
