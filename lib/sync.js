/**
 * The exchange with the shared database.
 *
 * Every workstation keeps writing to its own SQLite file, so the hub works on a
 * van with no network. When the LAN answers, this module moves the rows that
 * changed since the last exchange in both directions: nothing is ever written
 * "through" to the server, because a technician must never lose a note to a
 * dropped connection.
 *
 * Rows travel as JSON in one table per kind (`fc_calls`, `fc_customers`, …), so
 * the server needs no schema of its own and both dialects read the same way.
 * `updated_at` is the whole conflict rule: the newest stamp wins, and a tie
 * keeps the local row.
 */

import { runQuery } from './dbconn.js'
import { SYNC_ORDER, cursorOf, cursorParts } from './db.js'

export function entityTable(entity) {
  return `fc_${entity}`
}

/** A schema or table name cannot be a parameter, so it has to be pinned. */
export function safeIdent(name, fallback) {
  const clean = String(name ?? '').trim()
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(clean) ? clean : fallback
}

/** A SQL string literal. Doubling the quote is the only escape both accept. */
export function literal(value, dialect = 'sqlserver') {
  const clean = String(value ?? '').replace(/'/g, "''")
  return dialect === 'sqlserver' ? `N'${clean}'` : `'${clean}'`
}

function tableName(dialect, schema, entity) {
  return dialect === 'sqlserver'
    ? `[${schema}].[${entityTable(entity)}]`
    : `"${schema}"."${entityTable(entity)}"`
}

function columnType(dialect, kind) {
  if (dialect === 'sqlserver') return { text: 'NVARCHAR(MAX)', id: 'NVARCHAR(200)', stamp: 'NVARCHAR(40)', device: 'NVARCHAR(80)', bool: 'BIT' }[kind]
  return { text: 'TEXT', id: 'TEXT', stamp: 'TEXT', device: 'TEXT', bool: 'BOOLEAN' }[kind]
}

/** The statements that create the exchange tables; safe to run every time. */
export function schemaSql(driver, schemaName) {
  const dialect = driver === 'sqlserver' ? 'sqlserver' : 'postgres'
  const schema = safeIdent(schemaName, dialect === 'sqlserver' ? 'dbo' : 'public')
  const statements = []
  for (const entity of SYNC_ORDER) {
    const table = tableName(dialect, schema, entity)
    const want = { id: columnType(dialect, 'id'), text: columnType(dialect, 'text'), stamp: columnType(dialect, 'stamp'), deleted: columnType(dialect, 'bool'), device: columnType(dialect, 'device') }
    if (dialect === 'sqlserver') {
      statements.push(`IF OBJECT_ID(N'${table}', N'U') IS NULL CREATE TABLE ${table} (
        id ${want.id} NOT NULL PRIMARY KEY,
        payload ${want.text} NULL,
        updated_at ${want.stamp} NOT NULL,
        deleted ${want.deleted} NOT NULL DEFAULT 0,
        device ${want.device} NOT NULL DEFAULT N'');`)
    } else {
      statements.push(`CREATE TABLE IF NOT EXISTS ${table} (
        id ${want.id} NOT NULL PRIMARY KEY,
        payload ${want.text} NULL,
        updated_at ${want.stamp} NOT NULL,
        deleted ${want.deleted} NOT NULL DEFAULT FALSE,
        device ${want.device} NOT NULL DEFAULT '');`)
    }
  }
  return statements.join('\n')
}

/**
 * One row, written only when it is at least as new as the server's copy. The
 * MERGE's `WHEN MATCHED AND` guard is what makes a replayed batch harmless.
 */
export function upsertSql(driver, schemaName, entity, row, device = '') {
  const dialect = driver === 'sqlserver' ? 'sqlserver' : 'postgres'
  const schema = safeIdent(schemaName, dialect === 'sqlserver' ? 'dbo' : 'public')
  const table = tableName(dialect, schema, entity)
  const payload = row.payload === null || row.payload === undefined ? 'NULL' : literal(JSON.stringify(row.payload), dialect)
  const stamp = literal(row.updatedAt, dialect)
  const deleted = dialect === 'sqlserver' ? (row.deleted ? '1' : '0') : (row.deleted ? 'TRUE' : 'FALSE')
  const who = literal(device, dialect)
  if (dialect === 'sqlserver') {
    return `MERGE ${table} AS t
      USING (VALUES (${literal(row.id, dialect)}, ${payload}, ${stamp}, ${deleted}, ${who})) AS s (id, payload, updated_at, deleted, device)
      ON t.id = s.id
      WHEN MATCHED AND t.updated_at <= s.updated_at THEN
        UPDATE SET payload = s.payload, updated_at = s.updated_at, deleted = s.deleted, device = s.device
      WHEN NOT MATCHED THEN
        INSERT (id, payload, updated_at, deleted, device) VALUES (s.id, s.payload, s.updated_at, s.deleted, s.device);`
  }
  return `INSERT INTO ${table} (id, payload, updated_at, deleted, device)
    VALUES (${literal(row.id, dialect)}, ${payload}, ${stamp}, ${deleted}, ${who})
    ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at,
      deleted = EXCLUDED.deleted, device = EXCLUDED.device
    WHERE ${table}.updated_at <= EXCLUDED.updated_at;`
}

/** Everything newer than the cursor, as one JSON array in a single cell. */
export function selectSql(driver, schemaName, entity, cursor = '') {
  const dialect = driver === 'sqlserver' ? 'sqlserver' : 'postgres'
  const schema = safeIdent(schemaName, dialect === 'sqlserver' ? 'dbo' : 'public')
  const table = tableName(dialect, schema, entity)
  // The cursor is a (stamp, id) pair: a statement that touches many rows stamps
  // them in the same millisecond, so the stamp alone cannot say where to resume.
  const [sinceAt, sinceId] = cursorParts(cursor)
  const at = literal(sinceAt, dialect)
  const id = literal(sinceId, dialect)
  const after = `(updated_at > ${at} OR (updated_at = ${at} AND id > ${id}))`
  if (dialect === 'sqlserver') {
    return `SELECT ISNULL((SELECT id, payload, updated_at, deleted FROM ${table}
      WHERE ${after} ORDER BY updated_at, id FOR JSON PATH, INCLUDE_NULL_VALUES), N'[]') AS j`
  }
  return `SELECT COALESCE(json_agg(t ORDER BY t.updated_at, t.id), '[]'::json)::text FROM
    (SELECT id, payload, updated_at, deleted FROM ${table} WHERE ${after}) t`
}

/** Reads the client's answer back into rows. */
export function parseRows(stdout) {
  const body = String(stdout ?? '').trim()
  if (!body) return []
  let parsed
  try {
    parsed = JSON.parse(body)
  } catch {
    return null
  }
  if (!Array.isArray(parsed)) return []
  // The columns come back in the server's spelling (`updated_at`, and `payload`
  // as text in both dialects); the exchange reads the row shape.
  return parsed.map(row => {
    const payload = typeof row?.payload === 'string'
      ? (() => {
          try {
            return JSON.parse(row.payload)
          } catch {
            return null
          }
        })()
      : row?.payload ?? null
    return {
      id: String(row?.id ?? ''),
      updatedAt: String(row?.updatedAt ?? row?.updated_at ?? ''),
      deleted: row?.deleted === true || row?.deleted === 1 || row?.deleted === '1',
      payload
    }
  })
}

/** Command lines have a length limit, so a large batch goes in pieces. */
export function chunkStatements(statements, maxChars = 6_000) {
  const chunks = []
  let current = []
  let size = 0
  for (const statement of statements) {
    if (current.length && size + statement.length > maxChars) {
      chunks.push(current.join('\n'))
      current = []
      size = 0
    }
    current.push(statement)
    size += statement.length
  }
  if (current.length) chunks.push(current.join('\n'))
  return chunks
}

/**
 * One exchange: create the tables if needed, push every changed row of every
 * kind, then pull what other workstations pushed. A failure stops the run and
 * leaves the watermarks where they were, so nothing is skipped or repeated in
 * the wrong order.
 */
export async function exchange({ db, profile, password = '', device = '', timeoutMs = 20_000, query = runQuery } = {}) {
  const started = Date.now()
  const driver = profile?.driver === 'sqlserver' ? 'sqlserver' : 'postgres'
  const schema = profile?.schema ?? ''
  const send = async (text, { wide = false, raw = false } = {}) => query(profile, {
    password, query: text, database: profile.database, timeoutMs, wide, raw
  })

  const made = await send(schemaSql(driver, schema), { wide: false })
  if (!made.ok) {
    return { ok: false, code: made.code, message: made.message || 'The server did not accept the exchange tables.', hint: made.hint || '', elapsedMs: Date.now() - started }
  }

  const summary = { pushed: 0, pulled: 0, skipped: 0, entities: [] }
  for (const entity of SYNC_ORDER) {
    const line = { entity, pushed: 0, pulled: 0, skipped: 0 }

    const pushCursor = db.syncCursor(entity, 'push')
    const changes = db.syncChanges(entity, pushCursor)
    if (changes.length) {
      const statements = changes.map(row => upsertSql(driver, schema, entity, row, device))
      for (const chunk of chunkStatements(statements)) {
        const sent = await send(chunk)
        if (!sent.ok) {
          return { ok: false, code: sent.code, message: `Pushing ${entity} failed: ${sent.message}`, hint: sent.hint || '', elapsedMs: Date.now() - started }
        }
      }
      const last = changes[changes.length - 1]
      db.setSyncCursor(entity, 'push', cursorOf(last.updatedAt, last.id))
      line.pushed = changes.length
      summary.pushed += changes.length
    }

    const pullCursor = db.syncCursor(entity, 'pull')
    const asked = await send(selectSql(driver, schema, entity, pullCursor), { wide: true, raw: true })
    if (!asked.ok) {
      return { ok: false, code: asked.code, message: `Reading ${entity} failed: ${asked.message}`, hint: asked.hint || '', elapsedMs: Date.now() - started }
    }
    const rows = parseRows(asked.stdout)
    if (rows === null) {
      return { ok: false, code: 'bad-payload', message: `The server's answer for ${entity} was not readable.`, hint: '', elapsedMs: Date.now() - started }
    }
    let applied = 0
    let newest = pullCursor
    for (const row of rows) {
      if (row?.updatedAt && cursorOf(row.updatedAt, row.id) > newest) newest = cursorOf(row.updatedAt, row.id)
      if (db.syncApply(entity, row)) applied += 1
      // A tombstone for a row this computer does not have is not a problem: it
      // is the usual echo of its own delete. Only a live row that would not go
      // in is worth reporting.
      else if (!row?.deleted) line.skipped += 1
    }
    if (rows.length) db.setSyncCursor(entity, 'pull', newest)
    line.pulled = applied
    summary.pulled += applied
    summary.skipped += line.skipped
    summary.entities.push(line)
  }

  // What the server actually holds. Without this, "0 came in" is indistinguishable
  // from "the server never had it", and every sync looks the same when it works.
  const server = await countServerRows(driver, schema, send)
  return {
    ok: true,
    code: 'ok',
    ...summary,
    server,
    elapsedMs: Date.now() - started,
    message: summary.pushed || summary.pulled || summary.skipped
      ? `${summary.pushed} record(s) went out, ${summary.pulled} came in${summary.skipped ? `, ${summary.skipped} could not be applied` : ''}.`
      : 'Everything was already in step.'
  }
}

async function countServerRows(driver, schema, send) {
  const dialect = driver === 'sqlserver' ? 'sqlserver' : 'postgres'
  const clean = safeIdent(schema, dialect === 'sqlserver' ? 'dbo' : 'public')
  // This list is not derived from SYNC_ORDER, which is exactly the trap: a new
  // kind that is registered for the exchange but missing here still syncs, and
  // the count that says whether it synced silently leaves it out.
  const entities = ['customers', 'assets', 'contacts', 'calls', 'quotes', 'lookups']
  const sql = entities
    .map(entity => `SELECT '${entity}', COUNT(*) FROM ${tableName(dialect, clean, entity)} WHERE deleted = false`)
    .join(' UNION ALL ')
  try {
    const answer = await send(sql)
    if (!answer.ok) return null
    const counts = {}
    for (const cells of answer.rows ?? []) {
      if (!Array.isArray(cells) || cells.length < 2) continue
      const key = String(cells[0]).trim()
      if (entities.includes(key)) counts[key] = Number(cells[1]) || 0
    }
    return Object.keys(counts).length ? counts : null
  } catch {
    return null
  }
}