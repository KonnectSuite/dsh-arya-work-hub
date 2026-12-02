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

import { execFile } from 'node:child_process'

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
  return cut.length > 240 ? `${cut.slice(0, 237)}…` : cut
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
  return {
    driver: info.value,
    client: info.client,
    server,
    port: port ? Number(port) : info.defaultPort,
    database: String(settings.dbName ?? '').trim(),
    user: String(settings.dbUser ?? '').trim(),
    schema: String(settings.dbSchema ?? '').trim() || info.defaultSchema,
    encrypt: settings.dbEncrypt !== false
  }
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
 */
export function sqlserverArgs(profile, { query, database } = {}) {
  const args = ['-S', serverSpec(profile), '-b', '-r', '1', '-h', '-1', '-W', '-s', '|', '-l', '8']
  if (profile.user) args.push('-U', profile.user)
  else args.push('-E')
  const name = database ?? profile.database
  if (name) args.push('-d', name)
  if (profile.encrypt) args.push('-N')
  // `-C` trusts the server certificate. Only meaningful with encryption, and
  // only right for a self-signed certificate on a LAN the operator owns.
  args.push('-C')
  args.push('-Q', query)
  return args
}

export function postgresArgs(profile, { query, database } = {}) {
  const args = ['-h', profile.server, '-p', String(profile.port), '-A', '-t', '-F', '|', '-w', '-v', 'ON_ERROR_STOP=1']
  if (profile.user) args.push('-U', profile.user)
  const name = database ?? profile.database
  if (name) args.push('-d', name)
  args.push('-c', query)
  return args
}

/** Run one statement through whichever client the driver needs. */
export function runQuery(profile, { password = '', query, database, timeoutMs = 12_000 } = {}) {
  return new Promise(resolve => {
    const isSqlServer = profile.driver === 'sqlserver'
    const args = isSqlServer ? sqlserverArgs(profile, { query, database }) : postgresArgs(profile, { query, database })
    const env = { ...process.env }
    if (password) {
      if (isSqlServer) env.SQLCMDPASSWORD = password
      else env.PGPASSWORD = password
    }
    execFile(profile.client, args, { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const text = String(stdout ?? '')
      const rows = text
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => line.split('|').map(cell => cell.trim()))
      if (error) {
        const code = error.code
        const killed = error.killed || code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || /ETIMEDOUT/.test(String(code ?? ''))
        if (code === 'ENOENT') {
          return resolve({
            ok: false,
            code: 'missing-client',
            message: `${profile.client} was not found on this computer.`,
            hint: isSqlServer
              ? 'Install the SQL Server command-line tools (they arrive with SSMS or the SQL Server client SDK), or connect from a machine that has them.'
              : 'Install the PostgreSQL client tools (psql) on this computer.',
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
      resolve({ ok: true, code: 'ok', message: '', hint: '', rows, stderr: String(stderr ?? '').slice(0, 400) })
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
  if (/login failed|18456|authentication/.test(text)) {
    return profile.user
      ? 'The server rejected that user name or password.'
      : 'The server rejected Windows authentication. Sign in with a domain account that has access, or set a user name and password.'
  }
  if (/cannot open database|4060|database .* does not exist/.test(text)) return 'The database name does not exist on that server, or this account cannot open it.'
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
      const fallback = await runQuery(profile, { password, query, database: undefined, timeoutMs })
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
  if (!result.ok) return { ok: false, message: result.message, hint: result.hint || explain(result, profile), databases: [] }
  return { ok: true, databases: result.rows.map(row => row[0]).filter(Boolean), message: '' }
}