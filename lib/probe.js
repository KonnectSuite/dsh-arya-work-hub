// Dependency probing for FrommConnect Hub: find a Python that actually runs,
// read its package versions, and install the one package we need.
//
// The hard lesson this module encodes: a path on PATH is not proof of health.
// On the machine this plugin was developed on, `python` resolves to an
// installation whose stdlib resolution is broken — it dies with
//   Fatal Python error: init_fs_encoding: failed to get the Python codec of
//   the filesystem encoding / ModuleNotFoundError: No module named 'encodings'
// before it can import anything. So every candidate interpreter is accepted
// only after it has been executed successfully.

import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** The single Python package this plugin needs. */
export const PYTHON_DOCX_SPEC = 'python-docx>=1.2,<2'
export const PYTHON_DOCX_NAME = 'python-docx'

/** Older interpreters work in practice, but the pinned python-docx wants 3.10+. */
export const PYTHON_MIN = Object.freeze({ major: 3, minor: 10 })

const DEFAULT_TIMEOUT_MS = 20_000
const PIP_TIMEOUT_MS = 300_000

/**
 * execFile wrapped so a failed process still gives us its output, and so the
 * console window Windows would otherwise flash is suppressed.
 */
function run(file, args, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS, env } = {}) {
  return new Promise(resolve => {
    const child = execFile(
      file,
      args,
      {
        cwd,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        env: cleanEnv(env)
      },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error ? (typeof error.code === 'number' ? error.code : error.errno ?? -1) : 0,
          timedOut: Boolean(error && error.killed),
          spawnError: error && !stdout && !stderr ? error.message : undefined,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? '')
        })
      }
    )
    if (!child) resolve({ ok: false, code: -1, timedOut: false, stdout: '', stderr: 'spawn failed' })
  })
}

/**
 * Strip the Python environment variables a previous tool may have exported.
 * PYTHONHOME/PYTHONPATH pointing somewhere stale is exactly what produces the
 * `No module named 'encodings'` failure above.
 */
function cleanEnv(overrides) {
  const env = { ...process.env, ...overrides }
  delete env.PYTHONHOME
  delete env.PYTHONPATH
  return env
}

/** First non-empty line of a blob, trimmed — enough to show a real error. */
export function firstLine(text) {
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (line) return line.slice(0, 400)
  }
  return ''
}

function parseVersion(text) {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text ?? ''))
  if (!match) return null
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3] ?? 0), raw: match[0] }
}

export function versionAtLeast(version, minimum = PYTHON_MIN) {
  if (!version) return false
  if (version.major !== minimum.major) return version.major > minimum.major
  return version.minor >= minimum.minor
}

/**
 * Ordered candidate interpreters: explicit setting, then the DSH bundled
 * runtime (which ships python-docx), then whatever is on PATH.
 */
export async function candidateInterpreters({ settings, platform = process.platform, homedir = os.homedir() } = {}) {
  const executable = platform === 'win32' ? 'python.exe' : 'python3'
  const candidates = []
  const push = value => {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed)
  }

  push(settings?.pythonPath)
  push(process.env.DSH_PYTHON)

  const runtimesRoot = path.join(homedir, '.aryacode', 'dsh-runtimes')
  try {
    const entries = await fs.readdir(runtimesRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      for (const name of [executable, 'python']) {
        push(path.join(runtimesRoot, entry.name, 'dependencies', 'python', name))
      }
    }
  } catch {
    // No bundled runtime: fall through to PATH.
  }

  push(platform === 'win32' ? 'python' : 'python3')
  if (platform !== 'win32') push('python')

  return candidates
}

/**
 * Run one candidate and report what happened. `broken` means the file exists
 * but cannot start — distinguished from `missing` so the UI can tell the user
 * to fix or deselect it instead of installing something that is already there.
 */
export async function inspectInterpreter(candidate, { platform = process.platform } = {}) {
  const isBare = !candidate.includes('/') && !candidate.includes('\\') && !path.isAbsolute(candidate)
  const probe = await run(candidate, ['-I', '-c', 'import sys; print(sys.version.split()[0])'], {
    cwd: isBare ? undefined : path.dirname(candidate)
  })
  const version = parseVersion(probe.stdout)
  if (probe.ok && version) {
    return { path: candidate, state: versionAtLeast(version) ? 'ok' : 'outdated', version: version.raw, major: version.major, minor: version.minor }
  }
  const detail = firstLine(probe.stderr) || probe.spawnError || firstLine(probe.stdout) || 'interpreter did not respond'
  // A bare name that is not on PATH fails to spawn; anything else that fails
  // exists but cannot start, which is the more alarming case.
  return { path: candidate, state: probe.spawnError && isBare ? 'missing' : 'broken', detail }
}

/** Run a candidate that passed the start probe and read python-docx from it. */
export async function inspectDocx(candidate, { platform = process.platform } = {}) {
  const isBare = !candidate.includes('/') && !candidate.includes('\\') && !path.isAbsolute(candidate)
  const probe = await run(
    candidate,
    ['-I', '-c', `import importlib.metadata as m; print(m.version(${JSON.stringify(PYTHON_DOCX_NAME)}))`],
    { cwd: isBare ? undefined : path.dirname(candidate) }
  )
  if (probe.ok) {
    const version = parseVersion(probe.stdout)
    return { installed: true, version: version?.raw ?? 'unknown' }
  }
  return { installed: false, detail: firstLine(probe.stderr) || 'not importable' }
}

/**
 * Find a usable interpreter and report on python-docx.
 *
 * Returns `{ interpreter, docx, candidates }`. `interpreter` is the first
 * candidate that both starts and meets the minimum version; every attempt is
 * kept so the Setup tab can explain why a PATH python was rejected.
 */
export async function probePython({ settings, platform = process.platform, homedir = os.homedir() } = {}) {
  const candidates = await candidateInterpreters({ settings, platform, homedir })
  const attempts = []
  let interpreter = null

  for (const candidate of candidates) {
    const result = await inspectInterpreter(candidate, { platform })
    attempts.push(result)
    if (result.state === 'ok') {
      interpreter = result
      break
    }
  }

  if (!interpreter) {
    return { interpreter: null, docx: null, candidates: attempts }
  }

  // A configured path that cannot start must never be swallowed by a successful
  // fallback: the user set it deliberately, so tell them it is being ignored.
  const configured = settings?.pythonPath ? String(settings.pythonPath).trim() : ''
  const configuredProblem = configured
    ? attempts.find(attempt => attempt.path === configured && attempt.state !== 'ok') ?? null
    : null

  const docx = await inspectDocx(interpreter.path, { platform })
  return { interpreter, docx, candidates: attempts, configuredProblem }
}

/**
 * Install or upgrade python-docx into the interpreter we actually use.
 *
 * The package spec is a constant — nothing user-supplied reaches the command
 * line except the interpreter path that the probe validated by running it.
 */
export async function installPythonDocx({ interpreterPath, platform = process.platform } = {}) {
  if (!interpreterPath) {
    return { ok: false, message: 'No working Python interpreter to install into.' }
  }
  const isBare = !interpreterPath.includes('/') && !interpreterPath.includes('\\') && !path.isAbsolute(interpreterPath)
  const args = ['-I', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--upgrade', PYTHON_DOCX_SPEC]
  const command = `${interpreterPath} ${args.join(' ')}`
  const result = await run(interpreterPath, args, {
    cwd: isBare ? undefined : path.dirname(interpreterPath),
    timeoutMs: PIP_TIMEOUT_MS
  })
  return {
    ok: result.ok,
    command,
    exitCode: result.code,
    tail: result.ok ? firstLine(result.stdout) : firstLine(result.stderr) || firstLine(result.stdout) || `pip exited with code ${result.code}`
  }
}

/** git is only needed to *install* from GitHub, not to run the plugin. */
export async function probeGit() {
  const result = await run('git', ['--version'])
  if (!result.ok) return { state: 'missing', detail: firstLine(result.stderr) || result.spawnError || 'git not on PATH' }
  return { state: 'ok', version: firstLine(result.stdout).replace(/^git\s+version\s+/, '') }
}
