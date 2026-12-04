// Store-and-forward sync: the SQL both dialects need, and one exchange without
// a server. The dialects are checked by reading the statements, because a
// statement that parses is not the same as one the server accepts; the server
// itself is proven by the Live check on the Setup tab.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { cursorOf, cursorParts, openDb, sqliteSupported, sqliteUnavailableReason } from '../lib/db.js'
import { chunkStatements, exchange, literal, parseRows, schemaSql, selectSql, upsertSql } from '../lib/sync.js'

// A store needs node:sqlite, built into Node from 22.5 - the floor package.json
// declares. On an older runtime these tests report a skip instead of dying at import.
const dbSkip = sqliteSupported ? {} : { skip: sqliteUnavailableReason }

async function tempDb(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-sync-'))
  const db = openDb(path.join(dir, 'hub.sqlite'))
  t.after(async () => {
    db.close()
    await fs.rm(dir, { recursive: true, force: true })
  })
  return db
}

const server = { driver: 'sqlserver', server: 'SERVER\\SQLEXPRESS', database: 'FrommConnect', schema: 'dbo', user: '' }
const postgres = { driver: 'postgres', server: 'lan-server', database: 'frommconnect', schema: 'public', user: 'fc' }

test('both dialects create one table per kind and keep them on a second run', () => {
  const mssql = schemaSql('sqlserver', 'dbo')
  assert.match(mssql, /IF OBJECT_ID\(N'\[dbo\]\.\[fc_calls\]', N'U'\) IS NULL/)
  assert.match(mssql, /IF OBJECT_ID\(N'\[dbo\]\.\[fc_lookups\]', N'U'\) IS NULL/)
  assert.match(mssql, /CREATE TABLE \[dbo\]\.\[fc_quotes\]/)
  assert.match(mssql, /payload NVARCHAR\(MAX\)/)
  // Every table carries the three columns the exchange reads.
  for (const table of ['fc_calls', 'fc_quotes', 'fc_customers', 'fc_contacts', 'fc_lookups']) {
    assert.ok(mssql.includes(table), `${table} is missing from the SQL Server schema`)
  }

  const pg = schemaSql('postgres', 'public')
  assert.match(pg, /CREATE TABLE IF NOT EXISTS "public"\."fc_calls"/)
  assert.match(pg, /payload TEXT/)
})

test('a push only overwrites a server row that is older, and quotes stay escaped', () => {
  const row = {
    id: 'SC-2026-014',
    updatedAt: '2026-12-02T11:00:00.000Z',
    deleted: false,
    payload: { id: 'SC-2026-014', customer: "O'Brien Automation", time: [{ note: 'ran the line' }] }
  }

  const mssql = upsertSql('sqlserver', 'dbo', 'calls', row, 'SHOP-PC1')
  assert.match(mssql, /MERGE \[dbo\]\.\[fc_calls\] AS t/)
  assert.match(mssql, /WHEN MATCHED AND t\.updated_at <= s\.updated_at THEN/)
  assert.match(mssql, /WHEN NOT MATCHED THEN/)
  // One apostrophe in the payload must arrive as two, or the statement ends early.
  assert.ok(mssql.includes("O''Brien Automation"), 'the apostrophe was not doubled')
  assert.ok(mssql.includes("'SHOP-PC1'"), 'the device name was not recorded')

  const pg = upsertSql('postgres', 'public', 'calls', row, 'shop-pc1')
  assert.match(pg, /INSERT INTO "public"\."fc_calls"/)
  assert.match(pg, /ON CONFLICT \(id\) DO UPDATE/)
  assert.match(pg, /WHERE "public"\."fc_calls"\.updated_at <= EXCLUDED\.updated_at/)
  assert.ok(pg.includes("O''Brien Automation"))
})

test('a delete travels as a row with deleted set, not as a missing row', () => {
  const mssql = upsertSql('sqlserver', 'dbo', 'calls', { id: 'SC-2026-014', updatedAt: '2026-12-02T11:00:00Z', deleted: true, payload: null })
  assert.match(mssql, /AS s \(id, payload, updated_at, deleted, device\)/)
  assert.match(mssql, /, 1, /)

  const pg = upsertSql('postgres', 'public', 'calls', { id: 'SC-2026-014', updatedAt: '2026-12-02T11:00:00Z', deleted: true, payload: null })
  assert.match(pg, /, TRUE, /)
})

test('a pull asks for what changed after the cursor', () => {
  const mssql = selectSql('sqlserver', 'dbo', 'quotes', '2026-12-02T10:00:00.000Z')
  assert.match(mssql, /FOR JSON PATH, INCLUDE_NULL_VALUES/)
  assert.ok(mssql.includes("updated_at > N'2026-12-02T10:00:00.000Z'"))

  const pg = selectSql('postgres', 'public', 'quotes', '')
  assert.match(pg, /json_agg\(t ORDER BY t\.updated_at, t\.id\)/)
  assert.ok(pg.includes("updated_at > ''"))
})

test('the answer is read as rows, and noise is reported rather than guessed', () => {
  assert.deepEqual(parseRows(''), [])
  assert.deepEqual(parseRows('[]'), [])
  // The server's column spelling becomes the row shape the exchange reads.
  assert.deepEqual(parseRows('[{"id":"SC-2026-014","payload":"{\\"customer\\":\\"Acme\\"}","updated_at":"2026-12-02T11:00:00.000Z","deleted":0}]'), [
    { id: 'SC-2026-014', updatedAt: '2026-12-02T11:00:00.000Z', deleted: false, payload: { customer: 'Acme' } }
  ])
  assert.deepEqual(parseRows('[{"id":"FC-Q-2026-001","updated_at":"t","deleted":true,"payload":null}]'), [
    { id: 'FC-Q-2026-001', updatedAt: 't', deleted: true, payload: null }
  ])
  assert.equal(parseRows('<html>login failed</html>'), null)
})

test('a large batch is split without cutting a statement in half', () => {
  const statements = ['SELECT 1', 'SELECT 22', 'SELECT 333', 'SELECT 4444']
  const chunks = chunkStatements(statements, 20)
  assert.ok(chunks.length > 1, 'the batch was not split')
  assert.deepEqual(chunks.join('\n').split('\n'), statements)
  assert.deepEqual(chunkStatements([], 20), [])
})

test('literal doubles quotes and keeps the newline of a real note', () => {
  assert.equal(literal('line one\nline two', 'sqlserver'), "N'line one\nline two'")
  assert.equal(literal("it's", 'postgres'), "'it''s'")
})

test('one exchange pushes what changed, pulls what arrived, and moves the watermarks', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-771', customer: 'Example Automation', site: 'Springfield, OH' })

  const asked = []
  const pulled = {
    id: 'SC-2026-772',
    payload: { id: 'SC-2026-772', number: 'SC-2026-772', customer: 'Example Automation', site: 'FICTIONVILLE, OH' },
    updated_at: '2026-12-02T11:30:00.000Z',
    deleted: false
  }
  const query = async (profile, { query: sql, raw }) => {
    asked.push(sql)
    if (raw) return { ok: true, stdout: sql.includes('fc_calls') ? JSON.stringify([pulled]) : '[]' }
    return { ok: true, stdout: '' }
  }

  const result = await exchange({ db, profile: server, device: 'TEST-PC', query })
  assert.equal(result.ok, true, result.message)
  // The seeded lookups travel too on the first run, so only the lower bound is fixed.
  assert.ok(result.pushed >= 1, 'nothing was pushed')
  assert.equal(result.pulled, 1)
  assert.equal(db.call('SC-2026-771').customer, 'Example Automation')
  assert.equal(db.call('SC-2026-772').site, 'FICTIONVILLE, OH')

  const pushCursor = db.syncCursor('calls', 'push')
  const pullCursor = db.syncCursor('calls', 'pull')
  assert.ok(pushCursor, 'the push watermark did not move')
  // A cursor carries the id as well as the stamp: one statement stamps every row
  // it touches in the same millisecond.
  assert.equal(pullCursor, cursorOf('2026-12-02T11:30:00.000Z', 'SC-2026-772'))

  // A second run has nothing of its own to send, and asks only for newer rows.
  asked.length = 0
  const again = await exchange({ db, profile: server, device: 'TEST-PC', query: async (profile, options) => {
    asked.push(options.query)
    return { ok: true, stdout: options.raw ? '[]' : '' }
  } })
  assert.equal(again.ok, true)
  assert.equal(again.pushed, 0)
  const select = asked.find(sql => sql.includes('[fc_calls]') && sql.includes('FOR JSON PATH'))
  const [sinceStamp] = cursorParts(pullCursor)
  assert.ok(select.includes(`updated_at > N'${sinceStamp}'`), 'the pull went back to the start')
})

test('a failed pull leaves the watermark alone so nothing is skipped', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-773', customer: 'Example Automation' })
  const before = db.syncCursor('calls', 'pull')

  const result = await exchange({ db, profile: server, device: 'TEST-PC', query: async (profile, { raw }) => (raw
    ? { ok: false, code: 'network', message: 'The server did not answer.' }
    : { ok: true, stdout: '' }) })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'network')
  assert.match(result.message, /failed/)
  assert.equal(db.syncCursor('calls', 'pull'), before)
})

test('a local row newer than the server copy survives, an older one is replaced', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-774', customer: 'Local wins' })
  db.saveCall({ id: 'SC-2026-775', customer: 'Server wins' })
  const localStamp = db.call('SC-2026-774').updatedAt

  db.syncApply('calls', {
    id: 'SC-2026-774',
    updatedAt: '2000-01-01T00:00:00.000Z',
    deleted: false,
    payload: { id: 'SC-2026-774', number: 'SC-2026-774', customer: 'Stale server copy' }
  })
  db.syncApply('calls', {
    id: 'SC-2026-775',
    updatedAt: '2999-01-01T00:00:00.000Z',
    deleted: false,
    payload: { id: 'SC-2026-775', number: 'SC-2026-775', customer: 'Server replaced it' }
  })

  assert.equal(db.call('SC-2026-774').customer, 'Local wins')
  assert.equal(db.call('SC-2026-774').updatedAt, localStamp)
  assert.equal(db.call('SC-2026-775').customer, 'Server replaced it')
})

test('a delete from the server removes the record and its documents', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-776', customer: 'Gone soon' })
  db.recordDocument({ number: 'SC-2026-776', base: 'SC-2026-776-service-report', kind: 'docx', filePath: 'x.docx', bytes: 120 })
  // The path is deliberately missing from disk, so the row shows up as dangling
  // until the delete takes it away with the record.
  assert.equal(db.danglingDocuments().filter(row => row.number === 'SC-2026-776').length, 1)

  const applied = db.syncApply('calls', { id: 'SC-2026-776', updatedAt: '2999-01-01T00:00:00.000Z', deleted: true, payload: null })
  assert.equal(applied, true)
  assert.equal(db.call('SC-2026-776'), null)
  // A second copy of the same tombstone changes nothing: the row is already gone.
  assert.equal(db.syncApply('calls', { id: 'SC-2026-776', updatedAt: '2999-01-02T00:00:00.000Z', deleted: true, payload: null }), false)
})

test('a local delete becomes a tombstone that travels', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-777', customer: 'Deleted here' })
  const from = db.syncCursor('calls', 'push')
  db.deleteCall('SC-2026-777')

  const changes = db.syncChanges('calls', from)
  const gone = changes.find(row => row.id === 'SC-2026-777')
  assert.ok(gone, 'the delete did not travel')
  assert.equal(gone.deleted, true)

  // Re-inserting the same number is a revival, not a second deletion.
  db.saveCall({ id: 'SC-2026-777', customer: 'Back again' })
  const afterRevival = db.syncChanges('calls', from).filter(row => row.id === 'SC-2026-777')
  assert.equal(afterRevival.at(-1).deleted, false)
})

test('a pulled record this computer cannot take is counted and named, not swallowed', dbSkip, async (t) => {
  const db = await tempDb(t)
  // Two workstations typed the same customer name, so the unique index keeps only one.
  db.createCustomer({ name: 'Riverbend Packaging Co.' })
  const pulled = {
    id: 'cus-from-the-other-laptop',
    payload: { id: 'cus-from-the-other-laptop', name: 'Riverbend Packaging Co.' },
    updated_at: '2026-12-02T14:23:43.994Z',
    deleted: false
  }
  const query = async (profile, { query: sql, raw }) => {
    if (raw) return { ok: true, stdout: sql.includes('fc_customers') ? JSON.stringify([pulled]) : '[]' }
    if (sql.includes('COUNT(*)')) {
      return { ok: true, rows: [['customers', '1'], ['contacts', '0'], ['calls', '2'], ['quotes', '1'], ['lookups', '23']] }
    }
    return { ok: true, rows: [] }
  }

  const result = await exchange({ db, profile: server, device: 'TEST-PC', query })
  assert.equal(result.ok, true, result.message)
  assert.equal(result.pulled, 0)
  assert.equal(result.skipped, 1)
  assert.match(result.message, /1 could not be applied/, result.message)
  // "0 came in" alone would leave the operator guessing; the counts say the server has it.
  assert.deepEqual(result.server, { customers: 1, contacts: 0, calls: 2, quotes: 1, lookups: 23 })
  assert.equal(db.customers().length, 1)
})

test('re-sending offers every row again and leaves the pull watermarks alone', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveCall({ id: 'SC-2026-778', customer: 'Example Automation' })
  db.setSyncCursor('calls', 'push', cursorOf('2026-12-02T12:00:00.000Z', 'SC-2026-778'))
  db.setSyncCursor('calls', 'pull', cursorOf('2026-12-02T12:00:00.000Z', 'SC-2026-999'))

  const cleared = db.resetPushCursors()
  assert.equal(cleared, 1)
  assert.equal(db.syncCursor('calls', 'push'), '')
  assert.equal(db.syncCursor('calls', 'pull'), cursorOf('2026-12-02T12:00:00.000Z', 'SC-2026-999'))
  // The row is offered again, even though its stamp did not change.
  assert.ok(db.syncChanges('calls', db.syncCursor('calls', 'push')).some(row => row.id === 'SC-2026-778'))
})

test('the echo of a delete this computer already made is not reported as a skip', dbSkip, async (t) => {
  const db = await tempDb(t)
  const gone = {
    id: 'cus-already-gone',
    payload: null,
    updated_at: '2026-12-02T15:00:00.000Z',
    deleted: true
  }
  const query = async (profile, { query: sql, raw }) => {
    if (raw) return { ok: true, stdout: sql.includes('fc_customers') ? JSON.stringify([gone]) : '[]' }
    return { ok: true, rows: [] }
  }

  const result = await exchange({ db, profile: server, device: 'TEST-PC', query })
  assert.equal(result.ok, true)
  assert.equal(result.skipped, 0, 'a tombstone with nothing to delete is a normal echo')
  assert.doesNotMatch(result.message, /could not be applied/)
})

test('a renamed quote leaves a tombstone for the number it abandoned', dbSkip, async (t) => {
  const db = await tempDb(t)
  db.saveQuote({ id: 'FC-Q-2026-901', customer: 'Example Automation' })
  const from = db.syncCursor('quotes', 'push')
  db.renameQuote('FC-Q-2026-901', 'FC-Q-2026-902')

  const ids = db.syncChanges('quotes', from).map(row => `${row.id}:${row.deleted}`)
  assert.ok(ids.includes('FC-Q-2026-901:true'), `the old number did not travel as deleted: ${ids.join(', ')}`)
  assert.ok(ids.includes('FC-Q-2026-902:false'), `the new number did not travel: ${ids.join(', ')}`)
})