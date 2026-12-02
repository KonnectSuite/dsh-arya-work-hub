// Talking to a team database that already exists.
//
// The hub runs on a shop LAN, not behind a tunnel. Every workstation keeps its
// own SQLite file and, when the LAN is reachable, exchanges rows with one
// SQL Server or PostgreSQL database that an administrator already runs. There
// is no service to deploy and no cloud of any kind in that sentence.
//
// This module owns only the part that can be wrong on its own — turning three
// settings and a password into a client invocation, and reading what the client
// says back. It deliberately shells out to `sqlcmd` / `psql` instead of adding
// database drivers: those tools are already installed on machines that
// administer a database, they speak Windows integrated authentication (the
// common case in a shop with a domain), and they keep this plugin at zero
// runtime dependencies, which is what lets it stay a single `link:` install.
//
// The password never appears in an argument list. `sqlcmd` reads
// `SQLCMDPASSWORD` and `psql` reads `PGPASSWORD`, so a neighbouring process
// listing command lines cannot read the secret out of the call.

import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Where the password lives. A CredentialRef, so it is never in settings.json. */
export const SECRET_REF = 'FROMMCONNECT_DB_PASSWORD'

export const DRIVERS = Object.freeze([
  { value: 'sqlserver', label: 'SQL Server', defaultPort: 1433, defaultSchema: 'dbo', client: 'sqlcmd' },
  { value: 'postgres', label: 'PostgreSQL', defaultPort: 5432, defaultSchema: 'public', client: 'psql' }
])

export const MODES = Object.freeze([
  { value: 'local', label: 'This computer only' },
  { value: 'server', label: 'Shared server' }
])

export function driverInfo(driver) {
  return DRIVERS.find(entry => entry.value === driver) ?? DRIVERS[0]
}

/**
 * Clients write paragraphs. The first sentence is the part an operator reads,
 * and the rest ("For more information see SQL Server Books Online") is noise in
 * a settings panel.
 */
export function firstSentence(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  const stop = clean.indexOf('. ')
  const cut = stop > 40 ? clean.slice(0, stop + 1) : clean
  // sqlcmd closes its own line with a period, so a cut sentence can end "..".
  const tidy = cut.replace(/\.{2,}$/, '.')
  return tidy.length > 240 ? `${tidy.slice(0, 237)}…` : tidy
}

/**
 * The connection described by settings, with defaults materialised. Returns
 * `null` in local mode, because "no server" is a real state and not an empty
 * string that every caller has to remember to test.
 */
export function profileFromSettings(settings) {
  if (!settings || settings.dbMode !== 'server') return null
  const info = driverInfo(settings.dbDriver)
  const server = String(settings.dbServer ?? '').trim()
  if (!server) return null
  const port = String(settings.dbPort ?? '').trim()
  // The tools folder sits beside the data folder, so both resolve from the one
  // path the operator already set. `clientPath` may name a folder or the exe.
  const toolsDir = settings.dataDir ? path.join(path.dirname(String(settings.dataDir)), 'tools') : ''
  return {
    driver: info.value,
    client: info.client,
    clientPath: String(settings.dbClientPath ?? '').trim(),
    toolsDir,
    server,
    port: port ? Number(port) : info.defaultPort,
    database: String(settings.dbName ?? '').trim(),
    user: String(settings.dbUser ?? '').trim(),
    schema: String(settings.dbSchema ?? '').trim() || info.defaultSchema,
    encrypt: settings.dbEncrypt !== false
  }
}

/**
 * Where the client tool would be. The PostgreSQL zip is a plain folder of
 * executables, so a workstation needs no installer: point at the folder, drop
 * it in the plugin's tools folder, or let PATH answer.
 *
 * Order matters: an explicit setting beats the bundled copy, and the bundled
 * copy beats whatever an old PATH happens to hold.
 */
export function clientCandidates(profile) {
  const exe = process.platform === 'win32' ? `${profile.client}.exe` : profile.client
  const named = String(profile.clientPath ?? '').trim()
  const tools = String(profile.toolsDir ?? '').trim()
  const list = []
  if (named) {
    const isFile = /\.[a-z0-9]+$/i.test(named)
    if (isFile) list.push(named)
    else list.push(path.join(named, 'bin', exe), path.join(named, exe))
  }
  if (tools) list.push(path.join(tools, profile.client, 'bin', exe), path.join(tools, profile.client, exe))
  return list
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

/** The command to run: a full path when one is found, the bare name otherwise. */
export function resolveClient(profile) {
  return clientCandidates(profile).find(isFile) ?? profile.client
}

/** What the dependency table reports: found where, or not at all. */
export function clientLocation(profile) {
  const named = String(profile.clientPath ?? '').trim()
  const found = clientCandidates(profile).find(isFile)
  if (found) return { found: true, command: found, source: named && !found.startsWith(String(profile.toolsDir ?? '\u0000')) ? 'configured' : 'tools folder' }
  return { found: false, command: profile.client, source: 'not found', looked: clientCandidates(profile) }
}

/** `host,port`, or the bare instance name when the port is the default. */
export function serverSpec(profile) {
  const port = Number(profile.port) || 0
  const info = driverInfo(profile.driver)
  // A named instance (`HOST\SQLEXPRESS`) resolves its own port through the SQL
  // Browser, so appending one there would break it.
  if (profile.driver === 'sqlserver' && profile.server.includes('\\')) return profile.server
  if (!port || port === info.defaultPort) return profile.server
  return profile.driver === 'sqlserver' ? `tcp:${profile.server},${port}` : profile.server
}

/**
 * Arguments for one `sqlcmd` call. `-b` turns an error into an exit code,
 * `-r1` sends errors to stderr, `-h -1` drops headers and `-W` trims padding —
 * together that is a parseable result instead of a report.
 *
 * The statement travels in a file, never on the command line: a JSON payload is
 * full of double quotes, and Windows hands the command line to the process as
 * one string, so `sqlcmd` split our statement at the first quote and answered
 * "Unexpected argument". `-f 65001` says the file is UTF-8, which keeps an em
 * dash from arriving as two Latin-1 characters.
 */
export function sqlserverArgs(profile, { queryFile, database, wide = false } = {}) {
  const args = ['-S', serverSpec(profile), '-b', '-r', '1', '-s', '|', '-l', '8']
  // `-y 0` asks for the full width of every value. The default truncates a
  // cell at 256 characters, which would cut a record's JSON in half — and
  // sqlcmd refuses `-y` together with both `-h` and `-W`, so the wide call
  // takes the raw output and cuts the header off itself.
  if (wide) args.push('-y', '0')
  else args.push('-h', '-1', '-W')
  if (profile.user) args.push('-U', profile.user)
  else args.push('-E')
  // `undefined` means "whatever the profile names", `''` means "no database at
  // all" — the difference matters when a missing database has to be asked
  // about again without it (see testConnection and catalog).
  const name = database === undefined ? profile.database : database
  if (name) args.push('-d', name)
  if (profile.encrypt) args.push('-N')
  // `-C` trusts the server certificate. Only meaningful with encryption, and
  // only right for a self-signed certificate on a LAN the operator owns.
  args.push('-C')
  args.push('-i', queryFile, '-f', '65001')
  return args
}

export function postgresArgs(profile, { queryFile, database } = {}) {
  const args = ['-h', profile.server, '-p', String(profile.port), '-A', '-t', '-F', '|', '-w', '-v', 'ON_ERROR_STOP=1']
  if (profile.user) args.push('-U', profile.user)
  const name = database === undefined ? profile.database : database
  if (name) args.push('-d', name)
  args.push('-f', queryFile)
  return args
}

/** A statement on disk, because the command line cannot carry quotes safely. */
let statementSeq = 0
function writeStatement(query) {
  const file = path.join(os.tmpdir(), `frommconnect-${process.pid}-${++statementSeq}.sql`)
  fs.writeFileSync(file, String(query ?? ''), 'utf8')
  return file
}

/** Run one statement through whichever client the driver needs. */
export function runQuery(profile, { password = '', query, database, timeoutMs = 12_000, wide = false, raw = false } = {}) {
  return new Promise(resolve => {
    const isSqlServer = profile.driver === 'sqlserver'
    const queryFile = writeStatement(query)
    const args = isSqlServer ? sqlserverArgs(profile, { queryFile, database, wide }) : postgresArgs(profile, { queryFile, database })
    const env = { ...process.env }
    if (password) {
      if (isSqlServer) env.SQLCMDPASSWORD = password
      else env.PGPASSWORD = password
    }
    if (!isSqlServer) env.PGCLIENTENCODING = 'UTF8'
    execFile(resolveClient(profile), args, { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      try {
        fs.unlinkSync(queryFile)
      } catch {
        // A statement file that is already gone is not a failure.
      }
      const text = String(stdout ?? '')
      const rows = raw ? [] : text
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => line.split('|').map(cell => cell.trim()))
      // A wide call prints a header and pads the line; the answer is the JSON
      // array between the first `[` and the last `]`.
      const wideText = (() => {
        const start = text.indexOf('[')
        const end = text.lastIndexOf(']')
        return start >= 0 && end > start ? text.slice(start, end + 1) : text.trim()
      })()
      if (error) {
        const code = error.code
        const killed = error.killed || code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || /ETIMEDOUT/.test(String(code ?? ''))
        if (code === 'ENOENT') {
          const tools = String(profile.toolsDir ?? '').trim()
          const where = tools ? ` Put the client in ${path.join(tools, profile.client)} (or set "Database client" under Folders).` : ''
          return resolve({
            ok: false,
            code: 'missing-client',
            message: `${profile.client} was not found on this computer.`,
            hint: isSqlServer
              ? `Install the SQL Server command-line tools (they arrive with SSMS or the SQL Server client SDK), or connect from a machine that has them.${where}`
              : `Install the PostgreSQL client tools (psql) on this computer.${where}`,
            rows: [],
            stderr: ''
          })
        }
        if (killed) {
          return resolve({
            ok: false,
            code: 'timeout',
            message: `The server did not answer within ${Math.round(timeoutMs / 1000)} seconds.`,
            hint: 'Check that the machine is reachable on the LAN and that the instance accepts remote connections.',
            rows: [],
            stderr: String(stderr ?? '').slice(0, 400)
          })
        }
        return resolve({
          ok: false,
          code: 'client-error',
          message: String(stderr ?? '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] ?? 'The client refused the connection.',
          hint: '',
          rows,
          stderr: String(stderr ?? '').slice(0, 600)
        })
      }
      resolve({ ok: true, code: 'ok', message: '', hint: '', rows, stdout: raw ? wideText : text, stderr: String(stderr ?? '').slice(0, 400) })
    })
  })
}

/**
 * Turn a client tool's stderr into one sentence a technician can act on.
 * Exported because it is the part of this module worth pinning with tests: the
 * argument builders are already asserted, the wording is what the operator reads.
 */
export function explain(error, profile = {}) {
  const text = `${error.message ?? ''} ${error.stderr ?? ''}`.toLowerCase()
  if (/network-related|instance-specific|could not open a connection|server is not found/.test(text)) {
    return 'That server name is not reachable. Use MACHINE or MACHINE\\INSTANCE exactly as it appears in SQL Server Management Studio, and check that remote connections are allowed.'
  }
  // Before the login test: SQL Server appends "The login failed." to a missing
  // database, so checking login first told the operator to fix the wrong thing.
  if (/cannot open database|4060|database .* does not exist/.test(text)) return 'The database name does not exist on that server, or this account cannot open it.'
  if (/login failed|18456|authentication/.test(text)) {
    return profile.user
      ? 'The server rejected that user name or password.'
      : 'The server rejected Windows authentication. Sign in with a domain account that has access, or set a user name and password.'
  }
  if (/no password supplied|fe_sendauth/.test(text)) return 'That server asks for a password. Type it in the Password field, press Test connection, then Remember password.'
  if (/certificate|ssl|tls/.test(text)) return 'The server certificate was not trusted. On a LAN you own, set Encryption to "no", or install the certificate.'
  if (/could not translate host name|no such host|getaddrinfo/.test(text)) return 'That server name does not resolve. Use the machine name, or HOST\\INSTANCE for a named instance.'
  if (/connection refused|could not connect/.test(text)) return 'Nothing is listening there. Check the port, and whether the instance allows remote connections.'
  return ''
}

/**
 * Prove the connection and say what is on the other end. This is what the
 * Setup tab's "Test connection" button calls; it is also the check a sync run
 * makes before it decides to stay offline.
 */
export async function testConnection(profile, { password = '', timeoutMs = 12_000 } = {}) {
  if (!profile) return { ok: false, code: 'not-configured', message: 'Choose "Shared server" and name the server first.', hint: '' }
  const started = Date.now()
  const query = profile.driver === 'sqlserver'
    ? "SET NOCOUNT ON; SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(64)) + '|' + CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) + '|' + ISNULL(CAST(SERVERPROPERTY('MachineName') AS nvarchar(128)), '') + '|' + DB_NAME();"
    : 'SELECT version(), current_database();'
  const result = await runQuery(profile, { password, query, database: profile.database || undefined, timeoutMs })
  const elapsedMs = Date.now() - started
  if (!result.ok) {
    // One retry, against the default database, separates "the server is fine
    // but that database is not there yet" from "I cannot reach the server".
    // Without it the operator reads a login error for a missing database.
    if (result.code === 'client-error' && /cannot open database|4060/i.test(String(result.stderr))) {
      const fallback = await runQuery(profile, { password, query, database: '', timeoutMs })
      if (fallback.ok) {
        return {
          ok: false,
          code: 'no-database',
          elapsedMs: Date.now() - started,
          message: `The server answered, but database "${profile.database}" is not there.`,
          hint: 'Create it once in SQL Server Management Studio (or pgAdmin), then test again. Every workstation points at the same database.'
        }
      }
    }
    return {
      ok: false,
      code: result.code,
      message: firstSentence(result.message),
      hint: result.hint || explain(result, profile),
      elapsedMs
    }
  }
  const cells = result.rows?.[0] ?? []
  const version = cells[0] ?? ''
  const detail = profile.driver === 'sqlserver'
    ? `${version} · ${cells[1] ?? ''} · ${cells[2] ?? ''}`
    : version
  return {
    ok: true,
    code: 'ok',
    elapsedMs,
    version,
    detail,
    database: cells[3] ?? profile.database ?? '',
    message: `Connected in ${elapsedMs} ms.`,
    hint: ''
  }
}

/** Database names on the server, for the "what should I point at" question. */
export async function listDatabases(profile, { password = '', timeoutMs = 12_000 } = {}) {
  const query = profile.driver === 'sqlserver'
    ? 'SET NOCOUNT ON; SELECT name FROM sys.databases WHERE state_desc = \'ONLINE\' ORDER BY name;'
    : "SELECT datname FROM pg_database WHERE datallowconn ORDER BY datname;"
  const result = await runQuery(profile, { password, query, timeoutMs })
  if (!result.ok) return { ok: false, code: result.code, message: result.message, stderr: result.stderr, hint: result.hint || explain(result, profile), databases: [] }
  return { ok: true, code: 'ok', databases: result.rows.map(row => row[0]).filter(Boolean), message: '' }
}

/**
 * Schemas inside the selected database. Queried against that database rather
 * than the default one, because a schema only exists inside a database: the
 * answer for `master` says nothing about the shop's database.
 */
export async function listSchemas(profile, { password = '', timeoutMs = 12_000 } = {}) {
  const query = schemaQueryFor(profile.driver)
  const result = await runQuery(profile, { password, query, database: profile.database || undefined, timeoutMs })
  if (!result.ok) return { ok: false, message: result.message, hint: result.hint || explain(result, profile), schemas: [] }
  return { ok: true, schemas: result.rows.map(row => row[0]).filter(isUserSchema), message: '' }
}

export function schemaQueryFor(driver) {
  return driver === 'sqlserver'
    ? 'SET NOCOUNT ON; SELECT name FROM sys.schemas ORDER BY name;'
    : 'SELECT schema_name FROM information_schema.schemata ORDER BY schema_name;'
}

// SQL Server keeps its fixed database roles (db_owner, db_datareader …) in the
// same catalogue as schemas, and PostgreSQL keeps pg_catalog and pg_toast
// there. None of them is somewhere a shop puts a table, and a list of thirteen
// choices where one matters is worse than a list of two.
const SYSTEM_SCHEMAS = new Set(['sys', 'information_schema', 'guest', 'pg_catalog', 'pg_toast', 'pg_temp_1'])
export function isUserSchema(name) {
  if (!name) return false
  const lower = name.toLowerCase()
  return !SYSTEM_SCHEMAS.has(lower) && !lower.startsWith('db_') && !lower.startsWith('pg_')
}

/**
 * SQL Server instances installed on this machine, from the registry. This is a
 * suggestion list, not the truth: the server a shop points at is usually on
 * another machine, so the value still has to be typeable. Discovery is local
 * and instant — `sqlcmd -L` broadcasts on the LAN and can stall for seconds.
 */
export function listLocalServers({ platform = process.platform, machine = os.hostname() } = {}) {
  if (platform !== 'win32') return []
  const key = 'HKLM\\SOFTWARE\\Microsoft\\Microsoft SQL Server\\Instance Names\\SQL'
  try {
    const text = execFileSync('reg', ['query', key], { encoding: 'utf8', windowsHide: true, timeout: 4000 })
    return parseRegServers(text, machine)
  } catch {
    return []
  }
}

// `reg query` prints one value per line: `    MSSQLSERVER    REG_SZ    MSSQL16.MSSQLSERVER`.
// The instance name is what an operator types, so the data column is dropped and
// the machine prefix is added back for anything but a default instance.
export function parseRegServers(text, machine) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => /\sREG_SZ\s/.test(line))
    .map(line => line.split(/\s+/)[0])
    .filter(name => name && name !== 'HKEY_LOCAL_MACHINE')
    .map(name => (name.toUpperCase() === 'MSSQLSERVER' ? machine : `${machine}\\${name}`))
}

/**
 * Everything the Setup tab needs to turn free text into choices: the databases
 * on this server, the schemas inside the selected one, and the instances
 * installed on this computer. Each part degrades on its own — a server that
 * refuses the schema query still gives a database list.
 */
export async function catalog(profile, { password = '', timeoutMs = 12_000 } = {}) {
  const servers = listLocalServers()
  if (!profile) return { ok: false, code: 'not-configured', databases: [], schemas: [], servers, message: 'Name the server first.', hint: '' }
  const [databases, schemas] = await Promise.all([
    listDatabases(profile, { password, timeoutMs }),
    listSchemas(profile, { password, timeoutMs })
  ])
  if (!databases.ok) {
    // A database name that does not exist yet must not cost the operator the
    // list that would fix it, so the database question is asked again against
    // whatever database the login opens by default.
    if (databases.code === 'client-error' && /cannot open database|4060/i.test(String(databases.stderr))) {
      const fallback = await listDatabases({ ...profile, database: '' }, { password, timeoutMs })
      if (fallback.ok) {
        return {
          ok: false,
          code: 'no-database',
          databases: fallback.databases,
          schemas: [],
          servers,
          message: `The server answered, but database "${profile.database}" is not there.`,
          hint: 'Pick one of the databases above, or create it once in SQL Server Management Studio (or pgAdmin).'
        }
      }
    }
    return { ok: false, code: databases.code, databases: [], schemas: [], servers, message: databases.message, hint: databases.hint }
  }
  return {
    ok: true,
    code: 'ok',
    databases: databases.databases,
    schemas: schemas.ok ? schemas.schemas : [],
    servers,
    message: schemas.ok ? '' : schemas.message,
    hint: schemas.ok ? '' : schemas.hint
  }
}