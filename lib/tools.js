// Downloading and unpacking the one thing the plugin cannot ship: the
// PostgreSQL client (`psql`) that talks to a shared database.
//
// Two rules shape this module. First, nothing is replaced until the download
// has been proven to start — a half-unpacked `psql` folder would be worse than
// none, because the dependency row would call it installed. Second, every step
// that touches the network or the disk is injectable, so the tests can run the
// whole install against a fake fetch and a fake `tar`.
//
// The distribution is the official EDB Windows binaries zip: it needs no
// administrator rights, which is what makes "install it from the row" possible
// on a locked-down workstation.

import fs from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'

const execFileAsync = promisify(execFile)

export const PSQL_DIST = Object.freeze({
  version: '17.12',
  url: 'https://get.enterprisedb.com/postgresql/postgresql-17.12-1-windows-x64-binaries.zip',
  bytes: 386263884
})

/** Where the client lives under the plugin tools folder. */
export function psqlDir(toolsDir) {
  return path.join(toolsDir, 'psql')
}

export function psqlExe(toolsDir) {
  return path.join(psqlDir(toolsDir), 'bin', 'psql.exe')
}

async function sizeOf(file) {
  try {
    const stat = await fs.stat(file)
    return stat.isFile() ? stat.size : 0
  } catch {
    return 0
  }
}

/**
 * Streams `url` to `destination`, reporting bytes as they land.
 * Resolves `{ bytes, total }`; `total` is 0 when the server sends no length.
 */
export async function downloadFile(url, destination, { fetchImpl = fetch, onProgress, signal } = {}) {
  const response = await fetchImpl(url, { signal })
  if (!response.ok) throw new Error(`the download answered HTTP ${response.status}`)
  if (!response.body) throw new Error('the download carried no body')
  const total = Number(response.headers?.get?.('content-length')) || 0

  await fs.mkdir(path.dirname(destination), { recursive: true })
  const out = createWriteStream(destination)
  let received = 0

  await new Promise((resolve, reject) => {
    const source = Readable.fromWeb(response.body)
    source.on('data', chunk => {
      received += chunk.length
      onProgress?.(received, total)
    })
    source.on('error', reject)
    out.on('error', reject)
    out.on('finish', resolve)
    source.pipe(out)
  })

  return { bytes: received, total }
}

/**
 * Unpacks selected members of a zip. Windows ships bsdtar as `tar.exe` since
 * Windows 10 1803 and it reads zip archives, so no dependency is added.
 */
export async function extractZip(zipFile, destination, members = [], { exec = execFileAsync } = {}) {
  await fs.mkdir(destination, { recursive: true })
  await exec('tar', ['-xf', zipFile, '-C', destination, ...members], { windowsHide: true, timeout: 600_000 })
}

/** `psql --version`, or '' when the binary does not run. */
export async function probePsql(command, { exec = execFileAsync } = {}) {
  try {
    const { stdout } = await exec(command, ['--version'], { windowsHide: true, timeout: 30_000 })
    const match = String(stdout).match(/psql \(PostgreSQL\) ([0-9][\w.]*)/)
    return match ? match[1] : String(stdout).trim().slice(0, 40)
  } catch {
    return ''
  }
}

/**
 * Downloads and installs `psql` under `<toolsDir>/psql`.
 *
 * `onStage('downloading'|'unpacking')` and `onProgress(received, total)` are how
 * the row shows a percentage; both are optional.
 */
export async function installPsql({ toolsDir, fetchImpl, onProgress, onStage, exec } = {}) {
  const target = psqlDir(toolsDir)
  const staging = path.join(toolsDir, '.psql-unpack')
  const zip = path.join(toolsDir, 'postgresql-client-binaries.zip')

  await fs.mkdir(toolsDir, { recursive: true })

  // A previous run may have left a complete archive: do not download it twice.
  const stored = await sizeOf(zip)
  if (stored !== PSQL_DIST.bytes) {
    onStage?.('downloading')
    await fs.rm(zip, { force: true })
    await downloadFile(PSQL_DIST.url, zip, { fetchImpl, onProgress })
  }

  onStage?.('unpacking')
  await fs.rm(staging, { recursive: true, force: true })
  try {
    await extractZip(zip, staging, ['pgsql/bin', 'pgsql/lib'], { exec })
    const unpacked = path.join(staging, 'pgsql')
    const version = await probePsql(path.join(unpacked, 'bin', 'psql.exe'), { exec })
    if (!version) throw new Error('the downloaded psql did not start, so nothing was installed')

    // Only now is the old folder touched: a broken download never removes a
    // working client.
    await fs.rm(target, { recursive: true, force: true })
    await fs.mkdir(target, { recursive: true })
    for (const part of ['bin', 'lib']) {
      await fs.rename(path.join(unpacked, part), path.join(target, part))
    }
    await fs.rm(zip, { force: true })
    return { ok: true, command: psqlExe(toolsDir), version }
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}