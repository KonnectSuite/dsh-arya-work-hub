import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  DRIVERS, MODES, SECRET_REF, catalog, clientLocation, explain, firstSentence, isUserSchema, listLocalServers,
  parseRegServers, postgresArgs, profileFromSettings, resolveClient, schemaQueryFor, serverSpec, sqlserverArgs
} from '../lib/dbconn.js'
import { normalizeSettings } from '../lib/settings.js'

function profile(overrides = {}) {
  return profileFromSettings(normalizeSettings({ dbMode: 'server', ...overrides }, { home: '/home/kim' }))
}

test('the connection layer names the two servers the shop actually runs', () => {
  assert.deepEqual(DRIVERS.map(driver => driver.value), ['sqlserver', 'postgres'])
  assert.deepEqual(MODES.map(mode => mode.value), ['local', 'server'])
  for (const driver of DRIVERS) {
    assert.ok(driver.client, `${driver.value} names its client tool`)
    assert.ok(Number.isInteger(driver.defaultPort), `${driver.value} has a default port`)
    assert.ok(driver.defaultSchema, `${driver.value} has a default schema`)
  }
  assert.equal(SECRET_REF, 'FROMMCONNECT_DB_PASSWORD')
})

test('local mode has no profile at all', () => {
  // A blank server name is a state, not an error: the hub runs on SQLite and the
  // Setup tab simply hides the connection row.
  const settings = normalizeSettings({ dbMode: 'local', dbServer: 'shop-sql' }, { home: '/home/kim' })
  assert.equal(profileFromSettings(settings), null)
  assert.equal(profileFromSettings(normalizeSettings({ dbMode: 'server' }, { home: '/home/kim' })), null,
    'shared mode with no server is still not a profile')
})

test('a profile fills in the defaults a blank form leaves out', () => {
  const sql = profile({ dbServer: 'SHOP-SQL\\SQLEXPRESS', dbName: 'FrommConnect' })
  assert.equal(sql.driver, 'sqlserver')
  assert.equal(sql.port, 1433)
  assert.equal(sql.schema, 'dbo')
  assert.equal(sql.database, 'FrommConnect')
  assert.equal(sql.user, '')
  assert.equal(sql.encrypt, true)

  const pg = profile({ dbDriver: 'postgres', dbServer: 'shop-pg', dbName: 'frommconnect' })
  assert.equal(pg.port, 5432)
  assert.equal(pg.schema, 'public')
})

test('the server spec keeps a named instance bare and adds a port only when it is not the default', () => {
  assert.equal(serverSpec(profile({ dbServer: 'SHOP-SQL\\SQLEXPRESS' })), 'SHOP-SQL\\SQLEXPRESS')
  assert.equal(serverSpec(profile({ dbServer: 'shop-sql' })), 'shop-sql', 'the default port is not spelled out')
  assert.equal(serverSpec(profile({ dbServer: 'shop-sql', dbPort: 14330 })), 'tcp:shop-sql,14330')
  assert.equal(serverSpec(profile({ dbDriver: 'postgres', dbServer: 'shop-pg', dbPort: 6432 })), 'shop-pg',
    'psql takes the port separately, never inside the host')
})

test('sqlcmd signs in as the Windows account unless a user is named', () => {
  const integrated = sqlserverArgs(profile({ dbServer: 'shop-sql', dbName: 'FrommConnect' }), { queryFile: 'q.sql' })
  assert.ok(integrated.includes('-E'), 'integrated auth by default')
  assert.ok(!integrated.includes('-U'), 'no user means no -U')
  assert.ok(integrated.includes('-N'), 'encryption on by default')
  assert.equal(integrated[integrated.indexOf('-d') + 1], 'FrommConnect')
  // The statement goes in a file: a command line cannot carry JSON's quotes.
  assert.equal(integrated[integrated.indexOf('-i') + 1], 'q.sql')
  assert.ok(!integrated.includes('-Q'), 'no statement on the command line')
  assert.ok(integrated.includes('-b'), 'a failed statement must set the exit code')

  const named = sqlserverArgs(profile({ dbServer: 'shop-sql', dbUser: 'svc_fromm' , dbEncrypt: false }), { queryFile: 'q.sql' })
  assert.equal(named[named.indexOf('-U') + 1], 'svc_fromm')
  assert.ok(!named.includes('-E'), 'a named user replaces integrated auth')
  assert.ok(!named.includes('-N'), 'encryption can be turned off for a self-signed LAN certificate')
  assert.ok(named.includes('-C'), 'an unencrypted connection must still trust the server certificate')
  // The password never travels in the argument list: a neighbour process listing
  // command lines can read that, and cannot read the environment of this one.
  assert.ok(!named.some(argument => /password/i.test(argument)))
})

test('an empty database means "none", not "the configured one"', () => {
  // The retry after "cannot open database" has to run without a database at
  // all, so '' must not fall back to the profile's name — and undefined must.
  const settings = profile({ dbServer: 'shop-sql', dbName: 'FrommConnect' })
  assert.ok(sqlserverArgs(settings, { queryFile: 'q.sql' }).includes('-d'))
  assert.ok(!sqlserverArgs(settings, { queryFile: 'q.sql', database: '' }).includes('-d'))
  assert.ok(!postgresArgs({ ...settings, driver: 'postgres' }, { queryFile: 'q.sql', database: '' }).includes('-d'))
})

test('psql gets the password through the environment, not the command line', () => {
  const args = postgresArgs(profile({ dbDriver: 'postgres', dbServer: 'shop-pg', dbName: 'frommconnect', dbUser: 'svc_fromm' }), { queryFile: 'q.sql' })
  assert.equal(args[args.indexOf('-h') + 1], 'shop-pg')
  assert.equal(args[args.indexOf('-p') + 1], '5432')
  assert.equal(args[args.indexOf('-U') + 1], 'svc_fromm')
  assert.equal(args[args.indexOf('-f') + 1], 'q.sql')
  assert.ok(args.includes('-w'), 'never sit at an interactive password prompt')
  assert.ok(!args.some(argument => /password/i.test(argument)))
})

test('a failed connection is explained in one sentence, in terms the operator can act on', () => {
  const said = text => explain({ message: text })
  assert.equal(
    firstSentence('Login failed for user because the account is disabled. See the server log for details.'),
    'Login failed for user because the account is disabled.',
    'the first long sentence, not the whole paragraph')
  assert.equal(firstSentence('Short. Fine.'), 'Short. Fine.', 'a short line is not cut mid-thought')
  assert.match(said("Login failed for user 'x'"), /rejected Windows authentication|user name or password/i)
  assert.match(explain({ message: 'Login failed' }, { user: 'svc' }), /user name or password/i)
  assert.match(said('Cannot open database "FrommConnect" requested by the login'), /does not exist on that server/i)
  assert.match(said('The certificate chain was issued by an authority that is not trusted'), /certificate was not trusted/i)
  assert.match(said('Could not open a connection to SQL Server'), /not reachable/i)
  assert.match(said('A network-related or instance-specific error'), /not reachable/i)
  assert.match(said('could not translate host name "shop-pg"'), /does not resolve/i)
  assert.match(said('connection refused'), /nothing is listening/i)
  // PostgreSQL says this when PGPASSWORD was never set: the fix is the field on
  // this form, not the server.
  assert.match(said('psql: error: connection to server at "100.106.146.52", port 5432 failed: fe_sendauth: no password supplied'), /asks for a password/i)
  assert.equal(said('something new and unheard of'), '', 'unknown errors are shown as they are, not guessed at')
})
test('the schema list asks the right catalogue and keeps only schemas a shop would use', () => {
  assert.match(schemaQueryFor('sqlserver'), /sys\.schemas/)
  assert.match(schemaQueryFor('postgres'), /information_schema\.schemata/)

  // SQL Server keeps its fixed database roles in the same catalogue, and
  // PostgreSQL keeps its own machinery there. A list of thirteen where one
  // matters is worse than a list of one.
  for (const noise of ['db_owner', 'db_datareader', 'sys', 'INFORMATION_SCHEMA', 'guest', 'pg_catalog', 'pg_toast']) {
    assert.equal(isUserSchema(noise), false, `${noise} is not somewhere a shop puts a table`)
  }
  assert.equal(isUserSchema('dbo'), true)
  assert.equal(isUserSchema('FrommConnect'), true)
  assert.equal(isUserSchema(''), false)
})

test('installed instances are read from the registry line by line', () => {
  const text = [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Microsoft SQL Server\\Instance Names\\SQL',
    '    (Default)    REG_SZ    ',
    '    MSSQLSERVER    REG_SZ    MSSQL16.MSSQLSERVER',
    '    SQLEXPRESS    REG_SZ    MSSQL16.SQLEXPRESS',
    ''
  ].join('\r\n')
  assert.deepEqual(parseRegServers(text, 'SHOP-PC'), ['SHOP-PC', 'SHOP-PC\\SQLEXPRESS'])
  assert.deepEqual(parseRegServers('', 'SHOP-PC'), [])
  assert.deepEqual(listLocalServers({ platform: 'linux' }), [], 'no registry off Windows, and no guessing')
})

test('asking for the catalog without a server says so instead of returning nonsense', async () => {
  const result = await catalog(null)
  assert.equal(result.ok, false)
  assert.equal(result.code, 'not-configured')
  assert.deepEqual(result.databases, [])
  assert.deepEqual(result.schemas, [])
  assert.ok(Array.isArray(result.servers), 'the local instance list is still useful before a server is named')
})
// ------------------------------------------------------------ client lookup

test('the client tool is looked for beside the data folder, then wherever the operator pointed', () => {
  // The bundled client is named for the platform, which is the rule
  // lib/dbconn.js clientCandidates() applies when it builds its paths.
  const exe = process.platform === 'win32' ? 'psql.exe' : 'psql'
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-client-'))
  try {
    const bundled = path.join(home, 'tools', 'psql', 'bin')
    fs.mkdirSync(bundled, { recursive: true })
    fs.writeFileSync(path.join(bundled, exe), '')
    const withBundle = profileFromSettings(normalizeSettings({ dbMode: 'server', dbDriver: 'postgres', dbServer: '100.106.146.52', dbName: 'appdb', dataDir: path.join(home, 'data') }, { home }))
    assert.equal(clientLocation(withBundle).source, 'tools folder')
    assert.ok(clientLocation(withBundle).command.endsWith(path.join('psql', 'bin', exe)))
    assert.equal(resolveClient(withBundle), clientLocation(withBundle).command)

    // An explicit folder wins over the bundled copy.
    const own = path.join(home, 'pg', 'bin')
    fs.mkdirSync(own, { recursive: true })
    fs.writeFileSync(path.join(own, exe), '')
    const named = { ...withBundle, clientPath: path.join(home, 'pg') }
    assert.equal(clientLocation(named).source, 'configured')
    assert.equal(resolveClient(named), path.join(own, exe))
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('a machine with no client says so by name instead of a path', () => {
  const bare = profileFromSettings(normalizeSettings({ dbMode: 'server', dbDriver: 'postgres', dbServer: 'db1', dataDir: path.join(os.tmpdir(), 'no-such-fc-data') }, { home: os.tmpdir() }))
  const where = clientLocation(bare)
  assert.equal(where.found, false)
  assert.equal(where.command, 'psql')
  assert.equal(resolveClient(bare), 'psql')
})
