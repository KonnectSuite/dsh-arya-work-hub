// Installing psql from the dependency row. The download is 386 MB and the
// unpack writes 110 MB, so nothing here touches the network or runs tar.exe:
// the fetch and the shell are injected, and the test proves the shape of the
// install — where the files land, that the zip is cleaned up, and that a bad
// download never removes a working client.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import {
  PSQL_DIST,
  downloadFile,
  extractZip,
  installPsql,
  probePsql,
  psqlDir,
  psqlExe
} from '../lib/tools.js'

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'fc-tools-'))
}

function bodyOf(size) {
  return Buffer.alloc(size, 7)
}

function fakeFetch(bytes, { status = 200, contentLength = true } = {}) {
  const headers = contentLength ? { 'content-length': String(bytes.length) } : {}
  return async () => new Response(bytes, { status, headers })
}

/** A tar/psql stand-in: `tar` unpacks the members, `psql` answers the version. */
function fakeExec({ version = PSQL_DIST.version, dropBinary = false } = {}) {
  const calls = []
  const exec = async (command, args) => {
    calls.push([command, ...args])
    if (command === 'tar') {
      const destination = args[args.indexOf('-C') + 1]
      const root = path.join(destination, 'pgsql')
      await fs.mkdir(path.join(root, 'bin'), { recursive: true })
      await fs.mkdir(path.join(root, 'lib'), { recursive: true })
      if (!dropBinary) await fs.writeFile(path.join(root, 'bin', 'psql.exe'), 'MZ')
    }
    if (String(command).endsWith('psql.exe')) {
      if (!version) throw new Error('the client did not start')
      return { stdout: `psql (PostgreSQL) ${version}\r\n`, stderr: '' }
    }
    return { stdout: '', stderr: '' }
  }
  return { exec, calls }
}

test('the client is installed under the plugin tools folder, never in Program Files', () => {
  const tools = path.join('C:', 'Users', 'tech', '.dsh-frommconnect', 'tools')
  assert.equal(psqlDir(tools), path.join(tools, 'psql'))
  assert.equal(psqlExe(tools), path.join(tools, 'psql', 'bin', 'psql.exe'))
})

test('the download streams to disk and reports every chunk', async () => {
  const dir = await tempDir()
  const target = path.join(dir, 'nested', 'client.zip')
  const bytes = bodyOf(64 * 1024 + 3)
  const seen = []
  const result = await downloadFile('https://example.test/client.zip', target, {
    fetchImpl: fakeFetch(bytes),
    onProgress: received => seen.push(received)
  })

  assert.deepEqual(result, { bytes: bytes.length, total: bytes.length })
  assert.equal((await fs.stat(target)).size, bytes.length)
  assert.ok(seen.length >= 1, 'progress was reported')
  assert.equal(seen.at(-1), bytes.length, 'the last report is the whole file')
  for (let index = 1; index < seen.length; index += 1) assert.ok(seen[index] > seen[index - 1], 'progress only grows')
})

test('a download that answers an error status writes nothing', async () => {
  const dir = await tempDir()
  const target = path.join(dir, 'client.zip')
  await assert.rejects(downloadFile('https://example.test/client.zip', target, { fetchImpl: fakeFetch(bodyOf(10), { status: 503 }) }), /HTTP 503/)
  await assert.rejects(fs.stat(target))
})

test('unpacking names the members and the destination, and nothing else', async () => {
  const dir = await tempDir()
  const { exec, calls } = fakeExec()
  await extractZip(path.join(dir, 'a.zip'), path.join(dir, 'out'), ['pgsql/bin', 'pgsql/lib'], { exec })
  assert.deepEqual(calls[0], ['tar', '-xf', path.join(dir, 'a.zip'), '-C', path.join(dir, 'out'), 'pgsql/bin', 'pgsql/lib'])
})

test('probePsql reads the version and answers empty when the binary cannot run', async () => {
  const good = fakeExec()
  assert.equal(await probePsql('C:\\psql.exe', { exec: good.exec }), PSQL_DIST.version)

  const broken = async () => { throw new Error('not a valid application') }
  assert.equal(await probePsql('C:\\psql.exe', { exec: broken }), '')
})

test('a clean install lands bin and lib, then removes the archive and the staging folder', async () => {
  const tools = await tempDir()
  const { exec, calls } = fakeExec()
  const stages = []
  const result = await installPsql({ toolsDir: tools, fetchImpl: fakeFetch(bodyOf(2048)), exec, onStage: stage => stages.push(stage) })

  assert.equal(result.ok, true)
  assert.equal(result.version, PSQL_DIST.version)
  assert.equal(result.command, psqlExe(tools))
  assert.equal(await fs.readFile(path.join(tools, 'psql', 'bin', 'psql.exe'), 'utf8'), 'MZ')
  assert.ok((await fs.stat(path.join(tools, 'psql', 'lib'))).isDirectory(), 'lib travels with bin — psql needs its DLLs')
  assert.deepEqual(stages, ['downloading', 'unpacking'])
  await assert.rejects(fs.stat(path.join(tools, 'postgresql-client-binaries.zip')), 'the 386 MB archive is not kept')
  await assert.rejects(fs.stat(path.join(tools, '.psql-unpack')), 'the staging folder is cleaned even on success')
  assert.ok(calls.some(call => call[0] === 'tar'), 'tar did the unpacking')
  assert.ok(calls.some(call => String(call[0]).endsWith('psql.exe')), 'the new binary was started before being accepted')
})

test('a psql that will not start leaves the working client alone', async () => {
  const tools = await tempDir()
  const target = psqlDir(tools)
  await fs.mkdir(path.join(target, 'bin'), { recursive: true })
  await fs.writeFile(path.join(target, 'bin', 'psql.exe'), 'OLD')

  const { exec } = fakeExec({ version: '' })
  await assert.rejects(
    installPsql({ toolsDir: tools, fetchImpl: fakeFetch(bodyOf(2048)), exec }),
    /did not start/
  )

  assert.equal(await fs.readFile(path.join(target, 'bin', 'psql.exe'), 'utf8'), 'OLD', 'the previous install survives')
  await assert.rejects(fs.stat(path.join(tools, '.psql-unpack')), 'staging is cleaned after a failure too')
})