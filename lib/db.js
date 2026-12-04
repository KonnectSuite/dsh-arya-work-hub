// SQLite persistence for FrommConnect Hub.
//
// v0.1.0 replaces the one-JSON-file-per-record store. The reasons are concrete:
// the hub now has customers, contacts, editable lists, quote pricing and a
// document register, and "which customer has open quotes over 30 days" is not a
// question you answer by reading every file in a folder. Renaming or deleting a
// record also has to move its notes, time entries, pricing and document rows
// together - that is a transaction, not a sequence of renames.
//
// The table is created by the plugin itself on first open; `node:sqlite` ships
// inside the Electron host, so this costs no dependency and no Python spawn.
//
// Design rules kept from the JSON era:
//   * the record shape handed to the document templates does not change, so
//     templates/*.docx.py and lib/docx.js are untouched by the move;
//   * text is bounded and control characters are stripped on the way in;
//   * money is integer cents, never a float;
//   * a write that was meant to update an existing record and finds the stored
//     `updatedAt` moved refuses with `code: 'conflict'`.

import fs from 'node:fs'
import path from 'node:path'

// `node:sqlite` is built into Node from 22.5, which is the floor package.json
// declares. It is loaded inside a try/catch so an older runtime can still
// import this module - the route table, the settings and the templates all
// live here - and say plainly why a store cannot be opened, instead of dying
// inside the ESM loader before a single line of the plugin runs.
let DatabaseSync = null
let sqliteUnavailableReason = null
try {
  ({ DatabaseSync } = await import('node:sqlite'))
} catch {
  sqliteUnavailableReason =
    `node:sqlite is not available on Node ${process.versions.node}; a store needs Node >= 22.5`
}

/** Whether this runtime can open a store at all. */
export const sqliteSupported = DatabaseSync !== null

/** Why it cannot, or null when it can. A test prints this as its skip reason. */
export { DatabaseSync, sqliteUnavailableReason }

import { parseId } from './ids.js'
import { DOMAINS, cleanLookupValue, seedLookups } from './lookups.js'
import { contactNameFields, planContactSplit } from './people.js'
import { cleanAssetName, planAssetBackfill, summariseAssetHistory } from './assets.js'
import { totalMinutes as sumEntryMinutes } from './timeentry.js'

export const SCHEMA_VERSION = 6

/**
 * What the exchange carries, and how each kind is keyed. Lookups are keyed by
 * domain and value because that pair is their identity; everything else has an
 * id of its own.
 */
export const SYNC_ENTITIES = Object.freeze({
  lookups: { table: 'lookups', key: "domain || '|' || value" },
  customers: { table: 'customers', key: 'id' },
  assets: { table: 'assets', key: 'id' },
  contacts: { table: 'contacts', key: 'id' },
  calls: { table: 'calls', key: 'number' },
  quotes: { table: 'quotes', key: 'number' }
})

/** Parents before children, so a contact never arrives before its customer. */
export const SYNC_ORDER = Object.freeze(['lookups', 'customers', 'assets', 'contacts', 'calls', 'quotes'])

/**
 * A lookup's wire key. The separator is a pipe, not a control character: this
 * key ends up in a statement handed to `sqlcmd` as a command-line argument, and
 * a 0x1f byte there makes the client read the rest as another switch.
 */
export function lookupKey(domain, value) {
  return `${domain}|${value}`
}

export function splitLookupKey(key) {
  const at = String(key ?? '').indexOf('|')
  if (at < 0) return { domain: '', value: String(key ?? '') }
  return { domain: key.slice(0, at), value: key.slice(at + 1) }
}

/**
 * A one-line address read back into its parts.
 *
 * The register kept one line ("PO BOX 100, 1 TEST ST, FICTIONVILLE, PA
 * 00000") because the customer screen draws a single-line box. A customer now
 * keeps the parts as well, so an installed database gains real fields with its
 * data already in them instead of needing an export and a re-import.
 *
 * Only the shape this data actually has is recognised: pieces separated by
 * commas, the last of them "ST 12345" or "ST 12345-6789". Anything else (a
 * foreign address with the country last, a line somebody typed by hand) returns
 * null and keeps its line: a wrong guess is worse than an empty part.
 */
export function splitAddress(line) {
  const value = text(line, { max: 500 })
  if (!value) return null
  const pieces = value.split(',').map(piece => piece.trim()).filter(Boolean)
  if (pieces.length < 2) return null
  const match = /^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/.exec(pieces[pieces.length - 1])
  if (!match) return null
  const rest = pieces.slice(0, -1)
  if (rest.length < 2) return null
  const lines = rest.slice(0, -1)
  return {
    line1: lines[0] ?? '',
    line2: lines.slice(1).join(', '),
    city: rest[rest.length - 1],
    state: match[1].toUpperCase(),
    zip: match[2],
    country: ''
  }
}

/**
 * The line the customer screen draws from the parts.
 *
 * That box is a single-line input, so a newline there runs the words together;
 * commas keep it readable and are what the register already held. The country
 * is left out when it is the United States: every address in this shop is, and
 * printing "USA" on every record is noise.
 */
export function composeAddress(parts = {}) {
  const clean = value => text(value, { max: 200 })
  const country = clean(parts.country)
  const stateZip = [clean(parts.state), clean(parts.zip)].filter(Boolean).join(' ')
  return [
    clean(parts.line1), clean(parts.line2), clean(parts.city), stateZip,
    /^(us|usa|united states)$/i.test(country) ? '' : country
  ].filter(Boolean).join(', ')
}

/**
 * A sync cursor is `"<stamp>|<key>"`. The stamp alone is not enough: one
 * statement stamps every row it touches in the same millisecond, and a cursor
 * that cannot break the tie either re-sends a batch forever or skips the rows
 * that followed it. A bare stamp reads as an older cursor, which is safe.
 *
 * The separator is a pipe, not a control character: every cursor passes through
 * `text()`, which turns control characters into spaces.
 */
export function cursorOf(stamp, key = '') {
  return `${String(stamp ?? '')}|${String(key ?? '')}`
}

export function cursorParts(cursor) {
  const value = String(cursor ?? '')
  const at = value.indexOf('|')
  if (at < 0) return [value, '']
  return [value.slice(0, at), value.slice(at + 1)]
}

export const KINDS = Object.freeze(['calls', 'quotes'])

const KIND_ALIASES = new Map([
  ['call', 'calls'],
  ['calls', 'calls'],
  ['service-call', 'calls'],
  ['quote', 'quotes'],
  ['quotes', 'quotes']
])

export function kindDir(kind) {
  const resolved = KIND_ALIASES.get(String(kind ?? '').toLowerCase())
  if (!resolved) throw new TypeError(`unknown record kind: ${kind}`)
  return resolved
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  csd_number TEXT NOT NULL DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL DEFAULT '',
  address_line2 TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  zip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_name ON customers (lower(name));

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contacts_customer ON contacts (customer_id);

-- An asset is a machine a customer owns, not a sentence on a call: the point of
-- the table is that the fourth visit to the same press can find the first
-- three. A name is unique per customer, folded, so two spellings of one machine
-- cannot split its history.
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  make TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  serial TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS assets_name ON assets (customer_id, lower(name));
CREATE INDEX IF NOT EXISTS assets_customer ON assets (customer_id);

CREATE TABLE IF NOT EXISTS lookups (
  domain TEXT NOT NULL,
  value TEXT NOT NULL,
  label TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  meta_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (domain, value)
);

CREATE TABLE IF NOT EXISTS calls (
  number TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  technician TEXT NOT NULL DEFAULT '',
  service_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  priority TEXT NOT NULL DEFAULT '',
  opened_on TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL DEFAULT '',
  service_dates TEXT NOT NULL DEFAULT '',
  equipment TEXT NOT NULL DEFAULT '',
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  caller_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  intake_from TEXT NOT NULL DEFAULT '',
  intake_received_on TEXT NOT NULL DEFAULT '',
  intake_notes TEXT NOT NULL DEFAULT '',
  follow_up TEXT NOT NULL DEFAULT '',
  polished_json TEXT NOT NULL DEFAULT '',
  timer_json TEXT NOT NULL DEFAULT '',
  total_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_updated ON calls (updated_at DESC);

CREATE TABLE IF NOT EXISTS call_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL REFERENCES calls(number) ON DELETE CASCADE ON UPDATE CASCADE,
  at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS call_notes_number ON call_notes (number, id);

CREATE TABLE IF NOT EXISTS call_time (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL REFERENCES calls(number) ON DELETE CASCADE ON UPDATE CASCADE,
  category TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  billable INTEGER NOT NULL DEFAULT 1,
  started_at TEXT NOT NULL DEFAULT '',
  ended_at TEXT NOT NULL DEFAULT '',
  started_at_ms INTEGER NOT NULL DEFAULT 0,
  ended_at_ms INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS call_time_number ON call_time (number, id);

CREATE TABLE IF NOT EXISTS quotes (
  number TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  project_summary TEXT NOT NULL DEFAULT '',
  quote_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  prepared_on TEXT NOT NULL DEFAULT '',
  valid_until TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  prepared_by TEXT NOT NULL DEFAULT '',
  intake_from TEXT NOT NULL DEFAULT '',
  intake_received_on TEXT NOT NULL DEFAULT '',
  intake_notes TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  project_name TEXT NOT NULL DEFAULT '',
  technology TEXT NOT NULL DEFAULT '',
  licensing TEXT NOT NULL DEFAULT '',
  scope_short TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  scope_prose TEXT NOT NULL DEFAULT '',
  delivery_remote TEXT NOT NULL DEFAULT '',
  delivery_on_site TEXT NOT NULL DEFAULT '',
  payment_schedule TEXT NOT NULL DEFAULT '',
  terms TEXT NOT NULL DEFAULT '',
  billing_entity TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS quotes_updated ON quotes (updated_at DESC);

CREATE TABLE IF NOT EXISTS quote_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL REFERENCES quotes(number) ON DELETE CASCADE ON UPDATE CASCADE,
  kind TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  unit_cents INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS quote_lines_number ON quote_lines (number, kind, position);

CREATE TABLE IF NOT EXISTS documents (
  number TEXT NOT NULL,
  base TEXT NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  PRIMARY KEY (number, base, kind)
);

-- A delete still removes the row: the list must not show it and the children
-- must go with it. The tombstone is what lets the shared server hear about the
-- delete, and the revival triggers clear it when the same number comes back
-- (an undo, or a record pulled from a colleague).
CREATE TABLE IF NOT EXISTS deletions (
  entity TEXT NOT NULL,
  id TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (entity, id)
);
CREATE INDEX IF NOT EXISTS deletions_at ON deletions (at);

CREATE TRIGGER IF NOT EXISTS deletions_calls AFTER DELETE ON calls BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('calls', OLD.number, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS revivals_calls AFTER INSERT ON calls BEGIN
  DELETE FROM deletions WHERE entity = 'calls' AND id = NEW.number;
END;
CREATE TRIGGER IF NOT EXISTS renames_calls AFTER UPDATE OF number ON calls
WHEN OLD.number <> NEW.number BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('calls', OLD.number, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
  DELETE FROM deletions WHERE entity = 'calls' AND id = NEW.number;
END;

CREATE TRIGGER IF NOT EXISTS deletions_quotes AFTER DELETE ON quotes BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('quotes', OLD.number, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS revivals_quotes AFTER INSERT ON quotes BEGIN
  DELETE FROM deletions WHERE entity = 'quotes' AND id = NEW.number;
END;
CREATE TRIGGER IF NOT EXISTS renames_quotes AFTER UPDATE OF number ON quotes
WHEN OLD.number <> NEW.number BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('quotes', OLD.number, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
  DELETE FROM deletions WHERE entity = 'quotes' AND id = NEW.number;
END;

CREATE TRIGGER IF NOT EXISTS deletions_customers AFTER DELETE ON customers BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('customers', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS revivals_customers AFTER INSERT ON customers BEGIN
  DELETE FROM deletions WHERE entity = 'customers' AND id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS deletions_contacts AFTER DELETE ON contacts BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('contacts', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS revivals_contacts AFTER INSERT ON contacts BEGIN
  DELETE FROM deletions WHERE entity = 'contacts' AND id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS deletions_lookups AFTER DELETE ON lookups BEGIN
  INSERT INTO deletions (entity, id, at)
    VALUES ('lookups', OLD.domain || '|' || OLD.value, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ON CONFLICT(entity, id) DO UPDATE SET at = excluded.at;
END;
CREATE TRIGGER IF NOT EXISTS revivals_lookups AFTER INSERT ON lookups BEGIN
  DELETE FROM deletions WHERE entity = 'lookups' AND id = NEW.domain || '|' || NEW.value;
END;
`

const QUOTE_SCALARS = [
  'title', 'project_name', 'technology', 'licensing', 'scope_short', 'summary', 'scope_prose',
  'delivery_remote', 'delivery_on_site', 'payment_schedule', 'terms', 'billing_entity', 'notes'
]

const QUOTE_LIST_KINDS = new Set([
  'activities', 'providerResponsibilities', 'customerResponsibilities', 'assumptions'
])

/**
 * The quote fields a draft has to carry before a document can be rendered.
 * `customer` and `billingEntity` are deliberately absent: they are identity, and
 * a quote that knows only who it is for has no text yet.
 */
const QUOTE_CONTENT_KEYS = Object.freeze([
  'title', 'projectName', 'technology', 'licensing', 'scopeShort', 'summary', 'scopeProse',
  'deliveryRemote', 'deliveryOnSite', 'paymentSchedule', 'terms', 'notes',
  'activities', 'providerResponsibilities', 'customerResponsibilities', 'assumptions'
])

/** A bounded list of dates. Accepts an array or a comma-separated string. */
function dateList(value) {
  const items = Array.isArray(value) ? value : String(value ?? '').split(',')
  return items
    .map(item => String(item ?? '').trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12)
}

export function nowIso() {
  return new Date().toISOString()
}

/** Bounded, control-character-free text. `null`/`undefined` become the default. */
export function text(value, { max = 20_000, fallback = '' } = {}) {
  if (value === null || value === undefined) return fallback
  const cleaned = String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim()
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned
}

function textList(value) {
  const items = Array.isArray(value) ? value : String(value ?? '').split('\n')
  return items.map(item => text(item, { max: 2_000 })).filter(Boolean)
}

function jsonColumn(value, fallback = '') {
  if (value === null || value === undefined || value === '') return fallback
  try {
    return JSON.stringify(value)
  } catch {
    return fallback
  }
}

function parseJson(value, fallback = null) {
  if (!value) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function cents(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.round(number))
}

function integer(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.round(number) : fallback
}

/**
 * Tombstones for assets, the shape every other kind uses: a delete has to reach
 * the shared server, and a row that comes back clears the mark.
 */
const ASSET_TRIGGERS = `
CREATE TRIGGER IF NOT EXISTS deletions_assets AFTER DELETE ON assets BEGIN
  INSERT INTO deletions (entity, id, at) VALUES ('assets', OLD.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
CREATE TRIGGER IF NOT EXISTS revivals_assets AFTER INSERT ON assets BEGIN
  DELETE FROM deletions WHERE entity = 'assets' AND id = NEW.id;
END;
`

export class HubDb {
  #db
  #depth = 0

  constructor(file) {
    if (!DatabaseSync) throw new Error(sqliteUnavailableReason)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    this.file = file
    this.#depth = 0
    this.#db = new DatabaseSync(file)
    this.#db.exec('PRAGMA journal_mode = WAL')
    this.#db.exec('PRAGMA foreign_keys = ON')
    this.#db.exec('PRAGMA busy_timeout = 5000')
    this.#db.exec(SCHEMA)
    // The asset triggers live outside SCHEMA because they were added after it;
    // they are created every time the way the rest are.
    this.#db.exec(ASSET_TRIGGERS)
    this.#migrate()
    this.#seed()
  }

  /* ------------------------------------------------------------- plumbing */

  #migrate() {
    const stored = Number(this.meta('schema_version') ?? 0)
    if (!stored) {
      this.setMeta('schema_version', String(SCHEMA_VERSION))
      return
    }
    if (stored < 2) {
      // 2: a quote records the request that started it, the same way a call
      // records the phone call. Existing databases get the columns added in
      // place, so nothing has to be exported and re-imported.
      this.#ensureColumns('quotes', {
        intake_from: "TEXT NOT NULL DEFAULT ''",
        intake_received_on: "TEXT NOT NULL DEFAULT ''",
        intake_notes: "TEXT NOT NULL DEFAULT ''"
      })
      this.setMeta('schema_version', '2')
    }
    if (stored < 3) {
      // 3: a list entry carries a timestamp so the exchange with the shared
      // server can tell which entries changed. Entries that predate it are
      // stamped once, at the upgrade, and pushed in the first exchange.
      this.#ensureColumns('lookups', { updated_at: "TEXT NOT NULL DEFAULT ''" })
      this.#db.prepare("UPDATE lookups SET updated_at = ? WHERE updated_at = ''").run(nowIso())
      this.setMeta('schema_version', '3')
    }
    if (stored < 4) {
      // 4: a customer keeps the CSD data in fields of its own. The register used
      // to smuggle it: the CSD number into "Short name", the payment terms into
      // Notes, the address as one comma-joined line. The line stays, because the
      // page draws one line; the parts behind it are filled from it here, so an
      // installed copy gains the fields with its data already in them.
      //
      // updated_at is deliberately not touched: these parts are derived from
      // the line that was already there, and re-stamping every customer would
      // push all of them to the shared server for no new information.
      this.#ensureColumns('customers', {
        csd_number: "TEXT NOT NULL DEFAULT ''",
        payment_terms: "TEXT NOT NULL DEFAULT ''",
        address_line1: "TEXT NOT NULL DEFAULT ''",
        address_line2: "TEXT NOT NULL DEFAULT ''",
        city: "TEXT NOT NULL DEFAULT ''",
        state: "TEXT NOT NULL DEFAULT ''",
        zip: "TEXT NOT NULL DEFAULT ''",
        country: "TEXT NOT NULL DEFAULT ''"
      })
      const rows = this.#db.prepare(`SELECT id, address FROM customers
        WHERE address <> '' AND address_line1 = '' AND city = ''`).all()
      const update = this.#db.prepare(`UPDATE customers SET address_line1 = ?, address_line2 = ?,
        city = ?, state = ?, zip = ? WHERE id = ?`)
      for (const row of rows) {
        const parts = splitAddress(row.address)
        if (parts) update.run(parts.line1, parts.line2, parts.city, parts.state, parts.zip, row.id)
      }
      this.setMeta('schema_version', '4')
    }
    if (stored < 5) {
      // 5: a contact keeps the two names a person has. The register held one
      // string because the screen drew one box; splitting it on the first space
      // is the reading a person expects and never drops a word, and a single
      // word stays a valid contact with a first name and no surname.
      //
      // updated_at is deliberately not touched. Nothing new was learnt about
      // these people - the parts come from the name that was already there -
      // and re-stamping would push every contact to the shared server for no
      // information.
      this.#ensureColumns('contacts', {
        first_name: "TEXT NOT NULL DEFAULT ''",
        last_name: "TEXT NOT NULL DEFAULT ''"
      })
      const rows = this.#db.prepare('SELECT id, name, first_name, last_name FROM contacts').all()
      const plan = planContactSplit(rows)
      const update = this.#db.prepare('UPDATE contacts SET first_name = ?, last_name = ? WHERE id = ?')
      this.transaction(() => {
        for (const row of plan.updates) update.run(row.firstName, row.lastName, row.id)
      })
      // The counts are kept so the upgrade can be reported as numbers, and so a
      // second run is visibly a no-op rather than another split.
      this.setMeta('contact_split_converted', String(plan.converted))
      this.setMeta('contact_split_single_word', String(plan.singleWord.length))
      // Contact roles are a list this version introduces. Seeding only ever ran
      // on a brand-new database (`#seed` returns early once `seeded` is set), so
      // an installed copy would otherwise show an empty role picklist. Only an
      // empty domain is filled: a list in use is never second-guessed, and no
      // other domain is re-seeded, so entries the user deleted stay deleted.
      const roleCount = this.#db.prepare("SELECT COUNT(*) AS n FROM lookups WHERE domain = 'contact_role'").get().n
      if (!roleCount) {
        const insertRole = this.#db.prepare(
          'INSERT OR IGNORE INTO lookups (domain, value, label, sort, meta_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        )
        const at = nowIso()
        this.transaction(() => {
          for (const row of seedLookups()) {
            if (row.domain !== 'contact_role') continue
            insertRole.run(row.domain, row.value, row.label, row.sort, JSON.stringify(row.meta ?? {}), at)
          }
        })
      }
      this.setMeta('schema_version', '5')
    }
    if (stored < 6) {
      // 6: equipment stops being a sentence on a call and becomes an asset the
      // customer owns, so a machine that comes back keeps its history. The call
      // keeps the name it was written with, because the report and the polish
      // prompt both read it; the link is what the history is built from.
      //
      // The people a call names become links too: the same person is picked from
      // the customer's list instead of retyped, and Caller and Contact are the
      // same list of people seen from two places on the form.
      this.#ensureColumns('calls', {
        asset_id: 'TEXT REFERENCES assets(id) ON DELETE SET NULL',
        contact_id: 'TEXT REFERENCES contacts(id) ON DELETE SET NULL',
        caller_id: 'TEXT REFERENCES contacts(id) ON DELETE SET NULL'
      })

      const wanted = planAssetBackfill(this.#db.prepare(
        'SELECT number, customer_id AS customerId, equipment FROM calls'
      ).all())
      const insertAsset = this.#db.prepare(
        'INSERT OR IGNORE INTO assets (id, customer_id, name, make, model, serial, location, notes, created_at, updated_at)' +
        " VALUES (?, ?, ?, '', '', '', '', '', ?, ?)"
      )
      const findAsset = this.#db.prepare('SELECT id FROM assets WHERE customer_id = ? AND lower(name) = lower(?)')
      const linkAsset = this.#db.prepare('UPDATE calls SET asset_id = ?, updated_at = ? WHERE number = ?')
      const at = nowIso()
      let assetsMade = 0
      let callsLinked = 0
      this.transaction(() => {
        for (const asset of wanted.creates) {
          const id = 'ast-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
          insertAsset.run(id, asset.customerId, asset.name, at, at)
          const row = findAsset.get(asset.customerId, asset.name)
          if (!row) continue
          assetsMade += 1
          for (const number of asset.callNumbers) {
            // Stamped, unlike the derived columns in 4 and 5: the link is new
            // information about the call, so the shared server has to hear it.
            linkAsset.run(row.id, at, number)
            callsLinked += 1
          }
        }
      })

      // A name already on the customer's contact list becomes a link. A name
      // that is not there stays text: inventing a person from a name would be a
      // guess about who they are, and the list is one keystroke away.
      const byName = new Map()
      for (const contact of this.#db.prepare('SELECT id, customer_id, name FROM contacts').all()) {
        byName.set(contact.customer_id + '\u0000' + String(contact.name).toLowerCase(), contact.id)
      }
      const linkPerson = this.#db.prepare('UPDATE calls SET contact_id = ?, caller_id = ?, updated_at = ? WHERE number = ?')
      let peopleLinked = 0
      for (const row of this.#db.prepare(
        'SELECT number, customer_id AS customerId, contact, intake_from AS intakeFrom FROM calls'
      ).all()) {
        const contactId = byName.get(row.customerId + '\u0000' + String(row.contact ?? '').toLowerCase()) ?? null
        const callerId = byName.get(row.customerId + '\u0000' + String(row.intakeFrom ?? '').toLowerCase()) ?? null
        if (!contactId && !callerId) continue
        linkPerson.run(contactId, callerId, at, row.number)
        peopleLinked += 1
      }

      this.setMeta('asset_backfill_assets', String(assetsMade))
      this.setMeta('asset_backfill_calls', String(callsLinked))
      this.setMeta('contact_link_backfilled', String(peopleLinked))
      this.setMeta('schema_version', '6')
    }
  }

  /** Adds the columns a newer schema needs; SQLite has no "ADD COLUMN IF NOT EXISTS". */
  #ensureColumns(table, columns) {
    const present = new Set(this.#db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name))
    for (const [name, definition] of Object.entries(columns)) {
      if (present.has(name)) continue
      this.#db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
    }
  }

  #seed() {
    if (this.meta('seeded')) return
    const insert = this.#db.prepare(
      'INSERT OR IGNORE INTO lookups (domain, value, label, sort, meta_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    this.transaction(() => {
      const at = nowIso()
      for (const row of seedLookups()) {
        insert.run(row.domain, row.value, row.label, row.sort, JSON.stringify(row.meta ?? {}), at)
      }
      this.setMeta('seeded', nowIso())
    })
  }

  close() {
    try {
      this.#db.close()
    } catch {
      // Closing twice is not an error worth surfacing.
    }
  }

  get raw() {
    return this.#db
  }

  /**
   * Run `fn` atomically. Nested calls join the outer transaction instead of
   * failing with "cannot start a transaction within a transaction" — the legacy
   * import wraps a batch of `saveCall`/`saveQuote` calls that each begin one.
   */
  transaction(fn) {
    if (this.#depth > 0) {
      this.#depth += 1
      try {
        return fn()
      } finally {
        this.#depth -= 1
      }
    }
    this.#db.exec('BEGIN IMMEDIATE')
    this.#depth = 1
    try {
      const result = fn()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        this.#db.exec('ROLLBACK')
      } catch {
        // A rollback failure must not mask the original error.
      }
      throw error
    } finally {
      this.#depth = 0
    }
  }

  meta(key = null) {
    if (key === null || key === undefined) {
      const all = {}
      for (const row of this.#db.prepare('SELECT key, value FROM meta ORDER BY key').all()) all[row.key] = row.value
      return all
    }
    const row = this.#db.prepare('SELECT value FROM meta WHERE key = ?').get(String(key))
    return row ? row.value : null
  }

  setMeta(key, value) {
    this.#db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, String(value))
  }

  /* -------------------------------------------------------------- lookups */

  lookups(domain) {
    const rows = this.#db.prepare('SELECT domain, value, label, sort, meta_json FROM lookups WHERE domain = ? ORDER BY sort, label')
      .all(domain)
    return rows.map(row => ({
      value: row.value,
      label: row.label,
      sort: row.sort,
      meta: parseJson(row.meta_json, {})
    }))
  }

  allLookups() {
    const result = {}
    for (const domain of DOMAINS) result[domain] = this.lookups(domain)
    return result
  }

  addLookup(domain, value, { label, meta } = {}) {
    if (!DOMAINS.includes(domain)) throw new TypeError(`unknown lookup domain: ${domain}`)
    const clean = cleanLookupValue(value)
    if (!clean) throw new TypeError('a list value is required')
    const existing = this.#db.prepare('SELECT value FROM lookups WHERE domain = ? AND lower(value) = lower(?)')
      .get(domain, clean)
    if (existing) return existing.value
    const max = this.#db.prepare('SELECT COALESCE(MAX(sort), 0) AS value FROM lookups WHERE domain = ?').get(domain)
    this.#db.prepare('INSERT INTO lookups (domain, value, label, sort, meta_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(domain, clean, text(label, { max: 140 }) || clean, max.value + 10, JSON.stringify(meta ?? {}), nowIso())
    return clean
  }

  /** Renaming a list value rewrites the records that use it, in one transaction. */
  renameLookup(domain, from, to) {
    if (!DOMAINS.includes(domain)) throw new TypeError(`unknown lookup domain: ${domain}`)
    const clean = cleanLookupValue(to)
    if (!clean) throw new TypeError('a list value is required')
    return this.transaction(() => {
      const current = this.#db.prepare('SELECT value, label, sort, meta_json FROM lookups WHERE domain = ? AND value = ?')
        .get(domain, from)
      if (!current) return null
      const clash = this.#db.prepare('SELECT value FROM lookups WHERE domain = ? AND lower(value) = lower(?) AND value <> ?')
        .get(domain, clean, from)
      if (clash) throw new TypeError(`"${clean}" is already in the list`)
      this.#db.prepare('UPDATE lookups SET value = ?, label = ?, updated_at = ? WHERE domain = ? AND value = ?')
        .run(clean, current.label === current.value ? clean : current.label, nowIso(), domain, from)
      if (domain === 'service_type') {
        this.#db.prepare('UPDATE calls SET service_type = ?, updated_at = ? WHERE service_type = ?').run(clean, nowIso(), from)
      }
      if (domain === 'quote_type') {
        this.#db.prepare('UPDATE quotes SET quote_type = ?, updated_at = ? WHERE quote_type = ?').run(clean, nowIso(), from)
      }
      if (domain === 'contact_role') {
        // Contacts are renamed with the list: a role is a label those people
        // carry, not a key of their own.
        this.#db.prepare('UPDATE contacts SET role = ?, updated_at = ? WHERE role = ?').run(clean, nowIso(), from)
      }
      if (domain === 'time_category') {
        this.#db.prepare('UPDATE call_time SET category = ? WHERE category = ?').run(clean, from)
        this.#db.prepare(`UPDATE calls SET updated_at = ? WHERE number IN
          (SELECT number FROM call_time WHERE category = ?)`).run(nowIso(), clean)
      }
      return clean
    })
  }

  deleteLookup(domain, value) {
    if (!DOMAINS.includes(domain)) throw new TypeError(`unknown lookup domain: ${domain}`)
    if (domain === 'time_category' && this.#db.prepare('SELECT COUNT(*) AS n FROM call_time WHERE category = ?').get(value).n > 0) {
      throw new TypeError('that category is used by logged time; rename it instead')
    }
    // A role is refused rather than silently rewritten: reassigning somebody's
    // role behind their back would change what the record says about a person,
    // and the list has "Other" for exactly this. Renaming moves them along.
    if (domain === 'contact_role') {
      const used = this.#db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE role = ?').get(value).n
      if (used > 0) {
        throw new TypeError(`${used} contact(s) still use this role. Give them another role first, or rename this one instead.`)
      }
    }
    const result = this.#db.prepare('DELETE FROM lookups WHERE domain = ? AND value = ?').run(domain, value)
    return result.changes > 0
  }

  /* ------------------------------------------------------------ customers */

  customers({ search = '' } = {}) {
    const like = `%${search.trim().toLowerCase()}%`
    const rows = this.#db.prepare(`
      SELECT c.*,
             (SELECT COUNT(*) FROM calls k WHERE k.customer_id = c.id) AS call_count,
             (SELECT COUNT(*) FROM quotes q WHERE q.customer_id = c.id) AS quote_count,
             (SELECT COUNT(*) FROM contacts t WHERE t.customer_id = c.id) AS contact_count
      FROM customers c
      WHERE ? = '%%' OR lower(c.name) LIKE ? OR lower(c.code) LIKE ? OR lower(c.csd_number) LIKE ?
      ORDER BY c.name COLLATE NOCASE
    `).all(like, like, like, like)
    return rows.map(this.#customerRow)
  }

  #customerRow = (row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    csdNumber: row.csd_number ?? '',
    paymentTerms: row.payment_terms ?? '',
    address: row.address,
    addressLine1: row.address_line1 ?? '',
    addressLine2: row.address_line2 ?? '',
    city: row.city ?? '',
    state: row.state ?? '',
    zip: row.zip ?? '',
    country: row.country ?? '',
    notes: row.notes,
    callCount: row.call_count ?? 0,
    quoteCount: row.quote_count ?? 0,
    contactCount: row.contact_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  })

  customer(id) {
    const row = this.#db.prepare('SELECT * FROM customers WHERE id = ?').get(id)
    return row ? this.#customerRow(row) : null
  }

  findCustomerByName(name) {
    const clean = text(name, { max: 200 })
    if (!clean) return null
    const row = this.#db.prepare('SELECT * FROM customers WHERE lower(name) = lower(?)').get(clean)
    return row ? this.#customerRow(row) : null
  }

  /**
   * Every record carries the customer name as text as well as a link, because a
   * quote must still print a name after the customer row is deleted.
   */
  #linkCustomer(name) {
    const found = this.findCustomerByName(name)
    if (found) return { id: found.id, name: found.name }
    const clean = text(name, { max: 200 })
    if (!clean) return { id: null, name: '' }
    const id = `cus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const at = nowIso()
    this.#db.prepare('INSERT INTO customers (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, clean, at, at)
    return { id, name: clean }
  }

  /**
   * The address as parts plus the one line the page draws.
   *
   * The parts are the source of truth: when any of them is supplied the line is
   * recomposed from them, so the register and a printed document cannot
   * disagree. A caller that sends only a composed line (an older client, the
   * CSV importer before the parts were known) has it split when it looks like
   * "..., CITY, ST 12345"; a line that does not split is kept as it is.
   */
  #addressFields(input, current = null) {
    const pick = (key, legacy) => {
      const value = input[key] ?? (legacy ? input[legacy] : undefined)
      return value === undefined ? undefined : text(value, { max: 200 })
    }
    const given = {
      line1: pick('addressLine1', 'line1'),
      line2: pick('addressLine2', 'line2'),
      city: pick('city'),
      state: pick('state'),
      zip: pick('zip', 'postalCode'),
      country: pick('country')
    }
    const line = input.address === undefined ? undefined : text(input.address, { max: 400 })
    if (!Object.values(given).some(value => value !== undefined)) {
      const fromLine = line ?? current?.address ?? ''
      const split = splitAddress(fromLine)
      if (split) return { ...split, address: composeAddress(split) }
      return { line1: '', line2: '', city: '', state: '', zip: '', country: '', address: text(fromLine, { max: 400 }) }
    }
    const parts = {
      line1: given.line1 ?? current?.addressLine1 ?? '',
      line2: given.line2 ?? current?.addressLine2 ?? '',
      city: given.city ?? current?.city ?? '',
      state: given.state ?? current?.state ?? '',
      zip: given.zip ?? current?.zip ?? '',
      country: given.country ?? current?.country ?? ''
    }
    return { ...parts, address: composeAddress(parts) || line || current?.address || '' }
  }

  createCustomer(input = {}) {
    const clean = text(input.name, { max: 200 })
    if (!clean) throw new TypeError('a customer name is required')
    if (this.findCustomerByName(clean)) throw new TypeError(`"${clean}" is already in the customer list`)
    const id = `cus-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const at = nowIso()
    const address = this.#addressFields(input)
    this.#db.prepare(`INSERT INTO customers (id, name, code, csd_number, payment_terms, address,
      address_line1, address_line2, city, state, zip, country, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, clean, text(input.code, { max: 40 }), text(input.csdNumber ?? input.csd_number, { max: 60 }),
      text(input.paymentTerms ?? input.payment_terms, { max: 200 }), address.address,
      address.line1, address.line2, address.city, address.state, address.zip, address.country,
      text(input.notes, { max: 4_000 }), at, at)
    return this.customer(id)
  }

  updateCustomer(id, patch = {}) {
    const current = this.customer(id)
    if (!current) return null
    const name = text(patch.name ?? current.name, { max: 200 })
    const other = this.#db.prepare('SELECT id FROM customers WHERE lower(name) = lower(?) AND id <> ?').get(name, id)
    if (other) throw new TypeError(`"${name}" is already in the customer list`)
    return this.transaction(() => {
      const address = this.#addressFields({ ...current, ...patch }, current)
      this.#db.prepare(`UPDATE customers SET name = ?, code = ?, csd_number = ?, payment_terms = ?,
        address = ?, address_line1 = ?, address_line2 = ?, city = ?, state = ?, zip = ?, country = ?,
        notes = ?, updated_at = ? WHERE id = ?`)
        .run(name, text(patch.code ?? current.code, { max: 40 }),
          text(patch.csdNumber ?? patch.csd_number ?? current.csdNumber, { max: 60 }),
          text(patch.paymentTerms ?? patch.payment_terms ?? current.paymentTerms, { max: 200 }),
          address.address, address.line1, address.line2, address.city, address.state, address.zip,
          address.country, text(patch.notes ?? current.notes, { max: 4_000 }), nowIso(), id)
      if (name !== current.name) {
        this.#db.prepare('UPDATE calls SET customer = ? WHERE customer_id = ?').run(name, id)
        this.#db.prepare('UPDATE quotes SET customer = ? WHERE customer_id = ?').run(name, id)
      }
      return this.customer(id)
    })
  }

  /**
   * What still points at this customer. The delete button (and the route
   * behind it) asks this first: a quote or a call that names the customer is
   * history, and deleting it would leave a printed document pointing at a row
   * that no longer exists.
   */
  customerUsage(id) {
    const current = this.customer(id)
    if (!current) return null
    const numbers = table => this.#db
      .prepare(`SELECT number FROM ${table} WHERE customer_id = ? ORDER BY number`).all(id)
      .map(row => row.number)
    return {
      customer: current,
      calls: numbers('calls'),
      quotes: numbers('quotes'),
      contacts: this.#db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE customer_id = ?').get(id).n
    }
  }

  deleteCustomer(id) {
    return this.transaction(() => {
      const usage = this.customerUsage(id)
      if (!usage) return { removed: null, usage: null }
      if (usage.calls.length || usage.quotes.length) return { removed: null, usage }
      // Contacts belong to the customer and go with it (the foreign key
      // cascades); their own tombstones are written by the delete trigger.
      this.#db.prepare('DELETE FROM customers WHERE id = ?').run(id)
      return { removed: usage.customer, usage }
    })
  }

  contacts(customerId = null) {
    const rows = customerId
      ? this.#db.prepare('SELECT * FROM contacts WHERE customer_id = ? ORDER BY name COLLATE NOCASE').all(customerId)
      : this.#db.prepare('SELECT * FROM contacts ORDER BY name COLLATE NOCASE').all()
    return rows.map(row => ({
      id: row.id,
      customerId: row.customer_id,
      name: row.name,
      firstName: row.first_name ?? '',
      lastName: row.last_name ?? '',
      role: row.role,
      email: row.email,
      phone: row.phone,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }))
  }

  createContact(input = {}) {
    const customer = this.customer(input.customerId)
    if (!customer) throw new TypeError('a customer is required for a contact')
    const person = contactNameFields(input)
    const name = text(person.name, { max: 200 })
    if (!name) throw new TypeError('a contact name is required')
    // Typing the same person again reuses the row: a duplicate would split one
    // person's calls across two names that look identical in every picker.
    const same = this.contacts(customer.id).find(contact => contact.name.toLowerCase() === name.toLowerCase())
    if (same) return same
    const id = `con-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const at = nowIso()
    this.#db.prepare(`INSERT INTO contacts (id, customer_id, name, first_name, last_name, role, email, phone, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      id, customer.id, name, person.firstName, person.lastName, text(input.role, { max: 120 }),
      text(input.email, { max: 200 }), text(input.phone, { max: 60 }), text(input.notes, { max: 2_000 }), at, at)
    return this.contacts(customer.id).find(contact => contact.id === id)
  }

  updateContact(id, patch = {}) {
    const row = this.#db.prepare('SELECT * FROM contacts WHERE id = ?').get(id)
    if (!row) return null
    // The parts win when they are given; a patch that carries only the one
    // string (an older client, a synced row) is split the same way the
    // migration splits it, so the display name and the parts never disagree.
    const person = contactNameFields({
      firstName: patch.firstName ?? row.first_name,
      lastName: patch.lastName ?? row.last_name,
      name: patch.name ?? row.name
    })
    const name = text(person.name, { max: 200 }) || text(row.name, { max: 200 })
    this.#db.prepare(`UPDATE contacts SET name = ?, first_name = ?, last_name = ?, role = ?, email = ?,
      phone = ?, notes = ?, updated_at = ? WHERE id = ?`)
      .run(name, person.firstName, person.lastName, text(patch.role ?? row.role, { max: 120 }),
        text(patch.email ?? row.email, { max: 200 }), text(patch.phone ?? row.phone, { max: 60 }),
        text(patch.notes ?? row.notes, { max: 2_000 }), nowIso(), id)
    return this.contacts(row.customer_id).find(contact => contact.id === id)
  }

  /** The same question for a contact: which calls and quotes name this person. */
  contactUsage(id) {
    const row = this.#db.prepare('SELECT * FROM contacts WHERE id = ?').get(id)
    if (!row) return null
    const name = row.name.toLowerCase()
    const numbers = table => this.#db
      .prepare(`SELECT number FROM ${table} WHERE customer_id = ? AND lower(contact) = ? ORDER BY number`)
      .all(row.customer_id, name).map(entry => entry.number)
    return {
      contact: this.contacts(row.customer_id).find(contact => contact.id === id),
      calls: numbers('calls'),
      quotes: numbers('quotes')
    }
  }

  deleteContact(id) {
    return this.transaction(() => {
      const usage = this.contactUsage(id)
      if (!usage) return { removed: null, usage: null }
      if (usage.calls.length || usage.quotes.length) return { removed: null, usage }
      this.#db.prepare('DELETE FROM contacts WHERE id = ?').run(id)
      return { removed: usage.contact, usage }
    })
  }

  /* --------------------------------------------------------------- assets */

  /**
   * The machines, optionally for one customer, each with the history that makes
   * a repeat visit visible. One query gathers the history for the whole list:
   * asking per row would be one statement per asset on a page that shows them
   * all.
   */
  assets(customerId = null, { search = '' } = {}) {
    const rows = customerId
      ? this.#db.prepare('SELECT * FROM assets WHERE customer_id = ? ORDER BY name COLLATE NOCASE').all(customerId)
      : this.#db.prepare('SELECT * FROM assets ORDER BY name COLLATE NOCASE').all()
    const names = new Map(this.#db.prepare('SELECT id, name FROM customers').all().map(row => [row.id, row.name]))
    const history = this.#assetHistoryMap()
    const needle = String(search ?? '').trim().toLowerCase()
    return rows
      .map(row => {
        const summary = history.get(row.id)
        return {
          id: row.id,
          customerId: row.customer_id,
          customer: names.get(row.customer_id) ?? '',
          name: row.name,
          make: row.make,
          model: row.model,
          serial: row.serial,
          location: row.location,
          notes: row.notes,
          callCount: summary?.count ?? 0,
          lastService: summary?.lastService ?? '',
          createdAt: row.created_at,
          updatedAt: row.updated_at
        }
      })
      .filter(asset => !needle
        || [asset.name, asset.customer, asset.make, asset.model, asset.serial, asset.location]
          .some(value => String(value).toLowerCase().includes(needle)))
  }

  #assetHistoryMap() {
    const rows = this.#db.prepare(
      "SELECT asset_id AS assetId, number, opened_on, service_dates FROM calls WHERE asset_id IS NOT NULL AND asset_id <> ''"
    ).all()
    const grouped = new Map()
    for (const row of rows) {
      if (!grouped.has(row.assetId)) grouped.set(row.assetId, [])
      const days = this.#datesFrom(row.service_dates)
      grouped.get(row.assetId).push({ number: row.number, lastService: days.length ? days[days.length - 1] : row.opened_on })
    }
    const out = new Map()
    for (const [id, calls] of grouped) out.set(id, summariseAssetHistory(calls))
    return out
  }

  asset(id) {
    const row = this.#db.prepare('SELECT * FROM assets WHERE id = ?').get(id)
    if (!row) return null
    return this.assets(row.customer_id).find(asset => asset.id === id) ?? null
  }

  findAssetByName(customerId, name) {
    const clean = cleanAssetName(name)
    if (!customerId || !clean) return null
    const row = this.#db.prepare('SELECT id FROM assets WHERE customer_id = ? AND lower(name) = lower(?)')
      .get(customerId, clean)
    return row ? this.asset(row.id) : null
  }

  /** The calls on one asset, newest first, with the summary sentence. */
  assetHistory(id) {
    const asset = this.asset(id)
    if (!asset) return null
    const rows = this.#db.prepare(
      "SELECT number, status, service_type, opened_on, service_dates FROM calls WHERE asset_id = ?" +
      " ORDER BY COALESCE(NULLIF(opened_on, ''), updated_at) DESC, number DESC"
    ).all(id)
    const calls = rows.map(row => {
      const days = this.#datesFrom(row.service_dates)
      return {
        id: row.number,
        number: row.number,
        status: row.status,
        serviceType: row.service_type,
        openedOn: row.opened_on,
        serviceDates: days,
        lastService: days.length ? days[days.length - 1] : row.opened_on
      }
    })
    return { asset, calls, summary: summariseAssetHistory(calls) }
  }

  createAsset(input = {}) {
    // A body that names no customer is a clean refusal, not a driver error:
    // the call editor can send this before a customer has been chosen.
    const customerId = String(input.customerId ?? '').trim()
    const customer = customerId ? this.customer(customerId) : null
    if (!customer) throw new TypeError('a customer is required for an asset')
    const name = cleanAssetName(input.name)
    if (!name) throw new TypeError('an asset needs a name')
    // Typing a name the list already has selects that asset instead of making a
    // second one: the whole point is that the history accumulates.
    const existing = this.findAssetByName(customer.id, name)
    if (existing) return { ...existing, created: false }
    const id = 'ast-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)
    const at = nowIso()
    this.#db.prepare(
      'INSERT INTO assets (id, customer_id, name, make, model, serial, location, notes, created_at, updated_at)' +
      ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, customer.id, name, text(input.make, { max: 120 }), text(input.model, { max: 120 }),
      text(input.serial, { max: 120 }), text(input.location, { max: 200 }),
      text(input.notes, { max: 2_000 }), at, at)
    return { ...this.asset(id), created: true }
  }

  updateAsset(id, patch = {}) {
    const row = this.#db.prepare('SELECT * FROM assets WHERE id = ?').get(id)
    if (!row) return null
    const name = cleanAssetName(patch.name ?? row.name) || row.name
    // Two assets for one customer cannot share a name: the second would split
    // the history this rename is trying to repair.
    const clash = this.#db.prepare('SELECT id FROM assets WHERE customer_id = ? AND lower(name) = lower(?) AND id <> ?')
      .get(row.customer_id, name, id)
    if (clash) throw new TypeError('this customer already has an asset called ' + name)
    const at = nowIso()
    return this.transaction(() => {
      this.#db.prepare(
        'UPDATE assets SET name = ?, make = ?, model = ?, serial = ?, location = ?, notes = ?, updated_at = ? WHERE id = ?'
      ).run(name, text(patch.make ?? row.make, { max: 120 }), text(patch.model ?? row.model, { max: 120 }),
        text(patch.serial ?? row.serial, { max: 120 }), text(patch.location ?? row.location, { max: 200 }),
        text(patch.notes ?? row.notes, { max: 2_000 }), at, id)
      // A rename has to reach the calls that print the name, or the report and
      // the history would disagree about what the machine is called. Those
      // calls really did change, so they are stamped and travel.
      if (name !== row.name) {
        this.#db.prepare('UPDATE calls SET equipment = ?, updated_at = ? WHERE asset_id = ?').run(name, at, id)
      }
      return this.asset(id)
    })
  }

  /** Which calls name this asset. Quotes have no assets, so that list is empty. */
  assetUsage(id) {
    const row = this.#db.prepare('SELECT * FROM assets WHERE id = ?').get(id)
    if (!row) return null
    const calls = this.#db.prepare('SELECT number FROM calls WHERE asset_id = ? ORDER BY number').all(id)
      .map(entry => entry.number)
    return { asset: this.asset(id), calls, quotes: [] }
  }

  /**
   * Refused while a call still names it, the same way a contact is: the history
   * is the reason the asset exists. Renaming is the fix for a typo, not a
   * delete that detaches what was written about the machine.
   */
  deleteAsset(id) {
    return this.transaction(() => {
      const usage = this.assetUsage(id)
      if (!usage) return { removed: null, usage: null }
      if (usage.calls.length) return { removed: null, usage }
      this.#db.prepare('DELETE FROM assets WHERE id = ?').run(id)
      return { removed: usage.asset, usage }
    })
  }


  /* ---------------------------------------------------------------- calls */

  callNumbers() {
    return this.#db.prepare('SELECT number FROM calls').all().map(row => row.number)
  }

  quoteNumbers() {
    return this.#db.prepare('SELECT number FROM quotes').all().map(row => row.number)
  }

  numbers(kind) {
    return kindDir(kind) === 'calls' ? this.callNumbers() : this.quoteNumbers()
  }

  calls({ search = '' } = {}) {
    const rows = this.#db.prepare(
      'SELECT * FROM calls ORDER BY updated_at DESC, number DESC'
    ).all()
    const list = rows.map(row => this.#callRecord(row))
    const needle = search.trim().toLowerCase()
    if (!needle) return list
    return list.filter(record => [
      record.id, record.customer, record.site, record.serviceType, record.technician,
      record.intakeNotes, record.intakeFrom, record.status
    ].join(' ').toLowerCase().includes(needle))
  }

  call(number) {
    const row = this.#db.prepare('SELECT * FROM calls WHERE number = ?').get(number)
    return row ? this.#callRecord(row) : null
  }

  /**
   * The service-dates column holds a JSON array since v0.1.0. A v0.0.x record
   * (or a hand-typed value) can still hold a comma-separated string, so both are
   * accepted — the report header formats whatever comes back as a list.
   */
  #datesFrom(raw) {
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.map(item => String(item)).filter(Boolean)
    } catch {
      // not JSON: fall through to the comma-separated form
    }
    return dateList(raw)
  }

  /** A link that points at nothing is dropped rather than failing the save. */
  #existingId(table, value) {
    const id = text(value, { max: 60 })
    if (!id) return null
    return this.#db.prepare('SELECT id FROM ' + table + ' WHERE id = ?').get(id) ? id : null
  }

  #callRecord(row) {
    const notes = this.#db.prepare('SELECT id, at, body FROM call_notes WHERE number = ? ORDER BY id').all(row.number)
    const time = this.#db.prepare('SELECT * FROM call_time WHERE number = ? ORDER BY id').all(row.number)
    return {
      id: row.number,
      number: row.number,
      customerId: row.customer_id ?? null,
      customer: row.customer,
      site: row.site,
      contact: row.contact,
      technician: row.technician,
      serviceType: row.service_type,
      status: row.status,
      priority: row.priority,
      openedOn: row.opened_on,
      dueOn: row.due_on,
      serviceDates: this.#datesFrom(row.service_dates),
      equipment: row.equipment,
      assetId: row.asset_id ?? null,
      contactId: row.contact_id ?? null,
      callerId: row.caller_id ?? null,
      intakeFrom: row.intake_from,
      intakeReceivedOn: row.intake_received_on,
      intakeNotes: row.intake_notes,
      followUp: row.follow_up,
      // `notes` stays an array of strings because that is what the report
      // template and the AI polish prompt have always consumed.
      notes: notes.map(note => note.body),
      noteEntries: notes.map(note => ({ id: note.id, at: note.at, text: note.body })),
      polished: parseJson(row.polished_json, null),
      timer: parseJson(row.timer_json, null),
      timeEntries: time.map(entry => ({
        id: entry.id,
        category: entry.category,
        label: entry.label,
        billable: Boolean(entry.billable),
        startedAt: entry.started_at,
        endedAt: entry.ended_at,
        startedAtMs: entry.started_at_ms,
        endedAtMs: entry.ended_at_ms,
        notes: entry.notes
      })),
      totalMinutes: row.total_minutes,
      files: this.#documentsFor(row.number),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  saveCall(record, { expectedUpdatedAt, stamp } = {}) {
    const number = text(record?.id ?? record?.number, { max: 60 })
    if (!parseId(number)) throw new TypeError(`invalid service call number: ${number}`)
    const existing = this.#db.prepare('SELECT updated_at FROM calls WHERE number = ?').get(number)
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
      if (!existing) throw Object.assign(new Error('record no longer exists'), { code: 'conflict' })
      if (existing.updated_at !== expectedUpdatedAt) {
        throw Object.assign(new Error('record changed since it was loaded'), { code: 'conflict' })
      }
    }
    const customer = this.#linkCustomer(record.customer ?? '')
    // `stamp` is how a row pulled from the shared server keeps the timestamp it
    // was written with anywhere else; dragging it to "now" would make every
    // exchange look like a fresh local edit and push it back forever.
    const at = stamp ? text(stamp, { max: 40 }) || nowIso() : nowIso()
    const createdAt = text(record.createdAt, { max: 40 }) || at
    return this.transaction(() => {
      this.#db.prepare(`
        INSERT INTO calls (number, customer_id, customer, site, contact, technician, service_type, status,
          priority, opened_on, due_on, service_dates, equipment, asset_id, contact_id, caller_id,
          intake_from, intake_received_on, intake_notes, follow_up, polished_json, timer_json,
          total_minutes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(number) DO UPDATE SET
          customer_id = excluded.customer_id, customer = excluded.customer, site = excluded.site,
          contact = excluded.contact, technician = excluded.technician, service_type = excluded.service_type,
          status = excluded.status, priority = excluded.priority, opened_on = excluded.opened_on,
          due_on = excluded.due_on, service_dates = excluded.service_dates, equipment = excluded.equipment,
          asset_id = excluded.asset_id, contact_id = excluded.contact_id, caller_id = excluded.caller_id,
          intake_from = excluded.intake_from, intake_received_on = excluded.intake_received_on,
          intake_notes = excluded.intake_notes, follow_up = excluded.follow_up,
          polished_json = excluded.polished_json, timer_json = excluded.timer_json,
          total_minutes = excluded.total_minutes, updated_at = excluded.updated_at
      `).run(
        number, customer.id, customer.name, text(record.site, { max: 200 }), text(record.contact, { max: 200 }),
        text(record.technician, { max: 200 }), text(record.serviceType, { max: 140 }),
        text(record.status, { max: 40, fallback: 'open' }), text(record.priority, { max: 40 }),
        text(record.openedOn, { max: 40 }), text(record.dueOn, { max: 40 }),
        jsonColumn(dateList(record.serviceDates)), text(record.equipment, { max: 4_000 }),
        this.#existingId('assets', record.assetId), this.#existingId('contacts', record.contactId),
        this.#existingId('contacts', record.callerId),
        text(record.intakeFrom, { max: 200 }), text(record.intakeReceivedOn, { max: 40 }),
        text(record.intakeNotes, { max: 20_000 }), text(record.followUp, { max: 20_000 }),
        jsonColumn(record.polished), jsonColumn(record.timer),
        integer(record.totalMinutes ?? this.#sumMinutes(record.timeEntries)),
        createdAt, at
      )
      if (Array.isArray(record.noteEntries)) this.#replaceNotes(number, record.noteEntries)
      else if (Array.isArray(record.notes)) this.#replaceNotes(number, record.notes.map(body => ({ body, at })))
      // A single string is one note, not zero: the report and the polish prompt
      // both read `notes` as a list, so silently dropping the text loses work.
      else if (typeof record.notes === 'string' && record.notes.trim()) {
        this.#replaceNotes(number, textList(record.notes).map(body => ({ body, at })))
      }
      if (Array.isArray(record.timeEntries)) this.#replaceTime(number, record.timeEntries)
      return this.call(number)
    })
  }

  #sumMinutes(entries) {
    // One implementation, shared with the page and the manual-entry route, so a
    // call's total cannot be computed two ways and disagree with itself.
    return sumEntryMinutes(entries)
  }

  #replaceNotes(number, entries) {
    this.#db.prepare('DELETE FROM call_notes WHERE number = ?').run(number)
    const insert = this.#db.prepare('INSERT INTO call_notes (number, at, body) VALUES (?, ?, ?)')
    for (const entry of entries) {
      const body = text(entry?.body ?? entry?.text ?? entry, { max: 8_000 })
      if (!body) continue
      insert.run(number, text(entry?.at, { max: 40 }) || nowIso(), body)
    }
  }

  #replaceTime(number, entries) {
    this.#db.prepare('DELETE FROM call_time WHERE number = ?').run(number)
    const insert = this.#db.prepare(`INSERT INTO call_time (number, category, label, billable, started_at,
      ended_at, started_at_ms, ended_at_ms, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const entry of entries) {
      const category = text(entry?.category, { max: 60 })
      if (!category) continue
      insert.run(number, category, text(entry?.label, { max: 120 }) || category,
        entry?.billable === false ? 0 : 1, text(entry?.startedAt, { max: 40 }), text(entry?.endedAt, { max: 40 }),
        integer(entry?.startedAtMs), integer(entry?.endedAtMs), text(entry?.notes, { max: 2_000 }))
    }
  }

  addNote(number, body, at = nowIso()) {
    const record = this.call(number)
    if (!record) return null
    const clean = text(body, { max: 8_000 })
    if (!clean) return null
    const result = this.#db.prepare('INSERT INTO call_notes (number, at, body) VALUES (?, ?, ?)')
      .run(number, text(at, { max: 40 }) || nowIso(), clean)
    this.#db.prepare('UPDATE calls SET updated_at = ? WHERE number = ?').run(nowIso(), number)
    return { id: Number(result.lastInsertRowid), at, text: clean }
  }

  deleteNote(number, id) {
    const result = this.#db.prepare('DELETE FROM call_notes WHERE number = ? AND id = ?').run(number, integer(id))
    if (result.changes > 0) this.#db.prepare('UPDATE calls SET updated_at = ? WHERE number = ?').run(nowIso(), number)
    return result.changes > 0
  }

  deleteCall(number) {
    const record = this.call(number)
    if (!record) return null
    this.transaction(() => {
      this.#db.prepare('DELETE FROM calls WHERE number = ?').run(number)
      this.#db.prepare('DELETE FROM documents WHERE number = ?').run(number)
    })
    return record
  }

  /** Rename in place: the number is a key, not a file name, so children follow. */
  renameCall(from, to) {
    if (!parseId(to)) throw new TypeError(`invalid service call number: ${to}`)
    return this.transaction(() => {
      const record = this.call(from)
      if (!record) return null
      if (this.#db.prepare('SELECT 1 FROM calls WHERE number = ?').get(to)) {
        throw new TypeError(`${to} already exists`)
      }
      this.#db.prepare('UPDATE calls SET number = ? WHERE number = ?').run(to, from)
      this.#db.prepare('UPDATE call_notes SET number = ? WHERE number = ?').run(to, from)
      this.#db.prepare('UPDATE call_time SET number = ? WHERE number = ?').run(to, from)
      this.#db.prepare('UPDATE documents SET number = ? WHERE number = ?').run(to, from)
      return this.call(to)
    })
  }

  /* --------------------------------------------------------------- quotes */

  quotes({ search = '' } = {}) {
    const rows = this.#db.prepare('SELECT * FROM quotes ORDER BY updated_at DESC, number DESC').all()
    const list = rows.map(row => this.#quoteRecord(row))
    const needle = search.trim().toLowerCase()
    if (!needle) return list
    return list.filter(record => [
      record.id, record.customer, record.site, record.quoteType, record.projectSummary,
      record.fields?.title, record.fields?.projectName
    ].join(' ').toLowerCase().includes(needle))
  }

  quote(number) {
    const row = this.#db.prepare('SELECT * FROM quotes WHERE number = ?').get(number)
    return row ? this.#quoteRecord(row) : null
  }

  #quoteRecord(row) {
    const lines = this.#db.prepare('SELECT * FROM quote_lines WHERE number = ? ORDER BY kind, position, id').all(row.number)
    const listOf = kind => lines.filter(line => line.kind === kind).map(line => line.body)
    const pricing = lines.filter(line => line.kind === 'pricing').map(line => ({
      id: line.id,
      description: line.body,
      qty: line.qty,
      unit: line.unit,
      unitPrice: line.unit_cents / 100
    }))
    const fields = {
      title: row.title,
      customer: row.customer,
      projectName: row.project_name,
      technology: row.technology,
      licensing: row.licensing,
      scopeShort: row.scope_short,
      summary: row.summary,
      scopeProse: row.scope_prose,
      activities: listOf('activities'),
      providerResponsibilities: listOf('providerResponsibilities'),
      customerResponsibilities: listOf('customerResponsibilities'),
      assumptions: listOf('assumptions'),
      deliveryRemote: row.delivery_remote,
      deliveryOnSite: row.delivery_on_site,
      paymentSchedule: row.payment_schedule,
      terms: row.terms,
      billingEntity: row.billing_entity,
      notes: row.notes
    }
    const hasFields = QUOTE_CONTENT_KEYS.some(key => {
      const value = fields[key]
      return Array.isArray(value) ? value.length > 0 : Boolean(String(value ?? '').trim())
    })
    return {
      id: row.number,
      number: row.number,
      customerId: row.customer_id ?? null,
      customer: row.customer,
      site: row.site,
      projectSummary: row.project_summary,
      quoteType: row.quote_type,
      status: row.status,
      preparedOn: row.prepared_on,
      validUntil: row.valid_until,
      contact: row.contact,
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone,
      reference: row.reference,
      preparedBy: row.prepared_by,
      intakeFrom: row.intake_from ?? '',
      intakeReceivedOn: row.intake_received_on ?? '',
      intakeNotes: row.intake_notes ?? '',
      currency: row.currency,
      pricing,
      totals: {
        lines: pricing.reduce((sum, line) => sum + line.qty * line.unitPrice, 0),
        count: pricing.length
      },
      // `customer` and `billingEntity` are identity, not draft content: a quote
      // created with only a customer name has no text to render yet.
      hasContent: hasFields,
      fields,
      files: this.#documentsFor(row.number),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  saveQuote(record, { expectedUpdatedAt, stamp } = {}) {
    const number = text(record?.id ?? record?.number, { max: 60 })
    if (!parseId(number)) throw new TypeError(`invalid quote number: ${number}`)
    const existing = this.#db.prepare('SELECT updated_at FROM quotes WHERE number = ?').get(number)
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
      if (!existing) throw Object.assign(new Error('record no longer exists'), { code: 'conflict' })
      if (existing.updated_at !== expectedUpdatedAt) {
        throw Object.assign(new Error('record changed since it was loaded'), { code: 'conflict' })
      }
    }
    const customer = this.#linkCustomer(record.customer ?? '')
    const fields = record.fields ?? null
    // See saveCall: a pulled row keeps the timestamp it was written with.
    const at = stamp ? text(stamp, { max: 40 }) || nowIso() : nowIso()
    const createdAt = text(record.createdAt, { max: 40 }) || at
    return this.transaction(() => {
      this.#db.prepare(`
        INSERT INTO quotes (number, customer_id, customer, site, project_summary, quote_type, status,
          prepared_on, valid_until, contact, contact_email, contact_phone, reference, prepared_by,
          intake_from, intake_received_on, intake_notes,
          title, project_name, technology, licensing, scope_short, summary, scope_prose,
          delivery_remote, delivery_on_site, payment_schedule, terms, billing_entity, notes, currency,
          created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(number) DO UPDATE SET
          customer_id = excluded.customer_id, customer = excluded.customer, site = excluded.site,
          project_summary = excluded.project_summary, quote_type = excluded.quote_type, status = excluded.status,
          prepared_on = excluded.prepared_on, valid_until = excluded.valid_until, contact = excluded.contact,
          contact_email = excluded.contact_email, contact_phone = excluded.contact_phone,
          reference = excluded.reference, prepared_by = excluded.prepared_by,
          intake_from = excluded.intake_from, intake_received_on = excluded.intake_received_on,
          intake_notes = excluded.intake_notes, title = excluded.title,
          project_name = excluded.project_name, technology = excluded.technology, licensing = excluded.licensing,
          scope_short = excluded.scope_short, summary = excluded.summary, scope_prose = excluded.scope_prose,
          delivery_remote = excluded.delivery_remote, delivery_on_site = excluded.delivery_on_site,
          payment_schedule = excluded.payment_schedule, terms = excluded.terms,
          billing_entity = excluded.billing_entity, notes = excluded.notes, currency = excluded.currency,
          updated_at = excluded.updated_at
      `).run(
        number, customer.id, customer.name, text(record.site, { max: 200 }),
        text(record.projectSummary, { max: 8_000 }), text(record.quoteType, { max: 140 }),
        text(record.status, { max: 40, fallback: 'draft' }), text(record.preparedOn, { max: 40 }),
        text(record.validUntil, { max: 40 }), text(record.contact, { max: 200 }),
        text(record.contactEmail, { max: 200 }), text(record.contactPhone, { max: 60 }),
        text(record.reference, { max: 120 }), text(record.preparedBy, { max: 200 }),
        text(record.intakeFrom, { max: 200 }), text(record.intakeReceivedOn, { max: 40 }),
        text(record.intakeNotes, { max: 20_000 }),
        text(fields?.title, { max: 300 }), text(fields?.projectName, { max: 300 }),
        text(fields?.technology, { max: 2_000 }), text(fields?.licensing, { max: 2_000 }),
        text(fields?.scopeShort, { max: 2_000 }), text(fields?.summary, { max: 20_000 }),
        text(fields?.scopeProse, { max: 20_000 }), text(fields?.deliveryRemote, { max: 4_000 }),
        text(fields?.deliveryOnSite, { max: 4_000 }), text(fields?.paymentSchedule, { max: 4_000 }),
        text(fields?.terms, { max: 8_000 }), text(fields?.billingEntity, { max: 200 }),
        text(fields?.notes, { max: 8_000 }), text(record.currency, { max: 8, fallback: 'USD' }) || 'USD',
        createdAt, at
      )
      if (fields) this.#replaceQuoteLists(number, fields)
      if (Array.isArray(record.pricing)) this.#replacePricing(number, record.pricing)
      return this.quote(number)
    })
  }

  #replaceQuoteLists(number, fields) {
    this.#db.prepare('DELETE FROM quote_lines WHERE number = ? AND kind <> ?').run(number, 'pricing')
    const insert = this.#db.prepare(
      'INSERT INTO quote_lines (number, kind, position, body, qty, unit, unit_cents) VALUES (?, ?, ?, ?, 0, \'\', 0)'
    )
    for (const kind of QUOTE_LIST_KINDS) {
      const items = textList(fields?.[kind])
      items.forEach((item, index) => insert.run(number, kind, index, item))
    }
  }

  #replacePricing(number, lines) {
    this.#db.prepare('DELETE FROM quote_lines WHERE number = ? AND kind = ?').run(number, 'pricing')
    const insert = this.#db.prepare(
      'INSERT INTO quote_lines (number, kind, position, body, qty, unit, unit_cents) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    let position = 0
    for (const line of lines) {
      const description = text(line?.description, { max: 500 })
      if (!description) continue
      const qty = Number(line?.qty)
      insert.run(number, 'pricing', position++, description,
        Number.isFinite(qty) && qty > 0 ? qty : 1,
        text(line?.unit, { max: 40 }), cents(Number(line?.unitPrice) * 100))
    }
  }

  deleteQuote(number) {
    const record = this.quote(number)
    if (!record) return null
    this.transaction(() => {
      this.#db.prepare('DELETE FROM quotes WHERE number = ?').run(number)
      this.#db.prepare('DELETE FROM documents WHERE number = ?').run(number)
    })
    return record
  }

  renameQuote(from, to) {
    if (!parseId(to)) throw new TypeError(`invalid quote number: ${to}`)
    return this.transaction(() => {
      const record = this.quote(from)
      if (!record) return null
      if (this.#db.prepare('SELECT 1 FROM quotes WHERE number = ?').get(to)) {
        throw new TypeError(`${to} already exists`)
      }
      this.#db.prepare('UPDATE quotes SET number = ? WHERE number = ?').run(to, from)
      this.#db.prepare('UPDATE quote_lines SET number = ? WHERE number = ?').run(to, from)
      this.#db.prepare('UPDATE documents SET number = ? WHERE number = ?').run(to, from)
      return this.quote(to)
    })
  }

  /* ------------------------------------------------------------ documents */

  #documentsFor(number) {
    // Newest group first, and inside a group the Word file before the PDF that
    // was made from it - the order the page lists the buttons in.
    //
    // The group is ordered by the newest file it holds, not by each file's own
    // timestamp: the docx and the pdf are written about half a second apart, so
    // ordering on `created_at DESC` alone put the PDF first.
    const rows = this.#db.prepare(
      `SELECT base, kind, path, bytes, created_at FROM documents WHERE number = ?
        ORDER BY MAX(created_at) OVER (PARTITION BY base) DESC, base,
                 CASE kind WHEN 'docx' THEN 0 WHEN 'pdf' THEN 1 ELSE 2 END`
    ).all(number)
    const groups = new Map()
    for (const row of rows) {
      // A file deleted from Explorer must stop being offered: a dead link in the
      // document list reads as a broken plugin rather than a missing file.
      if (!fs.existsSync(row.path)) continue
      const group = groups.get(row.base) ?? { base: row.base, out: '', files: [], at: row.created_at, bytes: 0 }
      group.files.push({ kind: row.kind, path: row.path, bytes: row.bytes })
      group.bytes += row.bytes
      if (!group.out || row.kind === 'docx') group.out = row.path
      groups.set(row.base, group)
    }
    return [...groups.values()]
  }

  recordDocument({ number, base, kind, filePath, bytes = 0 }) {
    const stat = bytes || (fs.existsSync(filePath) ? fs.statSync(filePath).size : 0)
    this.#db.prepare(`INSERT INTO documents (number, base, kind, path, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(number, base, kind) DO UPDATE SET path = excluded.path, bytes = excluded.bytes, created_at = excluded.created_at`)
      .run(number, base, kind, filePath, stat, nowIso())
    return { kind, path: filePath, bytes: stat }
  }

  forgetDocument({ number, base, kind }) {
    // `kind` is optional: the page forgets a whole group (the .docx and the
    // .pdf together), so the WHERE clause narrows only when a kind is given.
    const statement = kind
      ? 'DELETE FROM documents WHERE number = ? AND base = ? AND kind = ?'
      : 'DELETE FROM documents WHERE number = ? AND base = ?'
    const result = kind
      ? this.#db.prepare(statement).run(number, base, kind)
      : this.#db.prepare(statement).run(number, base)
    return result.changes > 0
  }

  /**
   * Remember a set of files a generator just wrote. Called once per file group
   * (docx, then pdf) so a failed PDF conversion still leaves the Word file
   * registered - that is exactly the case the old JSON store lost.
   */
  recordDraft({ number, base, files }) {
    return this.transaction(() => {
      for (const file of files ?? []) {
        if (!file?.path || file.kind === 'warning') continue
        this.recordDocument({ number, base, kind: file.kind, filePath: file.path })
      }
      const at = nowIso()
      const table = this.#db.prepare('SELECT 1 FROM calls WHERE number = ?').get(number) ? 'calls' : 'quotes'
      this.#db.prepare(`UPDATE ${table} SET updated_at = ? WHERE number = ?`).run(at, number)
      return table === 'calls' ? this.call(number) : this.quote(number)
    })
  }

  /** Documents whose path no longer exists - used by the repair button. */
  danglingDocuments() {
    const rows = this.#db.prepare('SELECT number, base, kind, path FROM documents').all()
    return rows.filter(row => !fs.existsSync(row.path))
  }

  pruneDanglingDocuments() {
    const dangling = this.danglingDocuments()
    for (const row of dangling) this.forgetDocument(row)
    return dangling
  }

  /**
   * Re-link documents that are on disk but not in the table.
   *
   * A v1.0.0 record kept its files in the JSON, so the one-time import can
   * leave perfectly good PDFs unreferenced — and a file copied in from
   * elsewhere has no link at all. Both are recovered by reading the output
   * folder: a file belongs to the record its name starts with.
   */
  adoptOutputs(outputDir) {
    let names = []
    try {
      names = fs.readdirSync(outputDir)
    } catch {
      return { adopted: 0 }
    }
    const known = new Set(this.#db.prepare("SELECT number || '|' || path AS key FROM documents").all().map(row => row.key))
    let adopted = 0
    for (const name of names) {
      const match = /^(.+)\.(docx|pdf)$/i.exec(name)
      if (!match) continue
      const base = match[1]
      const kind = match[2].toLowerCase()
      const filePath = path.join(outputDir, name)
      // The record id is the leading part of the file name; try the longest
      // prefix first so `FC-Q-2026-001-…` is not read as `FC-Q`.
      let number = null
      const parts = base.split('-')
      for (let take = parts.length - 1; take >= 2; take -= 1) {
        const candidate = parts.slice(0, take).join('-')
        if (parseId(candidate)) { number = candidate; break }
      }
      if (!number || known.has(`${number}|${filePath}`)) continue
      const exists = this.#db.prepare('SELECT 1 FROM calls WHERE number = ?').get(number)
        || this.#db.prepare('SELECT 1 FROM quotes WHERE number = ?').get(number)
      if (!exists) continue
      this.recordDocument({ number, base, kind, filePath })
      known.add(`${number}|${filePath}`)
      adopted += 1
    }
    return { adopted }
  }

  /* --------------------------------------------------------------- legacy */

  /**
   * Import the v0.0.x JSON records once, then park the folder.
   *
   * Files are moved rather than copied: leaving `data/calls/*.json` in place
   * invites a future reader to treat them as authoritative and resurrect a
   * record that was deleted from the database.
   */
  importLegacyJson({ callsDir, quotesDir, archiveDir }) {
    if (this.meta('legacy_import_at')) return { imported: 0, skipped: 0, alreadyDone: true }
    let imported = 0
    let skipped = 0
    const readDir = dir => {
      try {
        return fs.readdirSync(dir).filter(name => name.endsWith('.json'))
      } catch {
        return []
      }
    }
    this.transaction(() => {
      for (const [dir, kind] of [[callsDir, 'calls'], [quotesDir, 'quotes']]) {
        for (const name of readDir(dir)) {
          const number = name.slice(0, -'.json'.length)
          if (!parseId(number)) { skipped += 1; continue }
          let parsed
          try {
            parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
          } catch {
            skipped += 1
            continue
          }
          if (!parsed || typeof parsed !== 'object') { skipped += 1; continue }
          const record = { ...parsed, id: number }
          if (kind === 'calls') {
            if (this.#db.prepare('SELECT 1 FROM calls WHERE number = ?').get(number)) { skipped += 1; continue }
            this.saveCall(record)
          } else {
            if (this.#db.prepare('SELECT 1 FROM quotes WHERE number = ?').get(number)) { skipped += 1; continue }
            this.saveQuote(record)
          }
          imported += 1
        }
      }
      this.setMeta('legacy_import_at', nowIso())
    })
    // Archive outside the transaction: moving files cannot be rolled back, so it
    // happens only once the database is safely committed.
    for (const [dir, kind] of [[callsDir, 'calls'], [quotesDir, 'quotes']]) {
      if (!fs.existsSync(dir)) continue
      const target = path.join(archiveDir, kind)
      fs.mkdirSync(archiveDir, { recursive: true })
      try {
        fs.rmSync(target, { recursive: true, force: true })
        fs.renameSync(dir, target)
      } catch {
        // A file still open elsewhere should not fail the import.
      }
    }
    return { imported, skipped, alreadyDone: false }
  }

  /* ------------------------------------------------------------- exchange */

  /**
   * Every row of one kind that changed after `since`, in the shape the shared
   * server stores. A deleted row travels as a tombstone: the row itself is
   * already gone here.
   *
   * The cursor is `"<stamp>\u0000<key>"`, not a bare stamp, because a bulk edit
   * stamps many rows in the same millisecond: comparing on the stamp alone
   * either re-sends them forever or skips the ones that came after the cursor.
   */
  syncChanges(entity, since = '') {
    const def = SYNC_ENTITIES[entity]
    if (!def) throw new TypeError(`unknown sync entity: ${entity}`)
    const [sinceAt, sinceKey] = cursorParts(since)
    const out = []
    const rows = this.#db.prepare(
      `SELECT ${def.key} AS id, updated_at AS updatedAt FROM ${def.table}
        WHERE updated_at > ? OR (updated_at = ? AND ${def.key} > ?)
        ORDER BY updated_at, ${def.key}`
    ).all(sinceAt, sinceAt, sinceKey)
    for (const row of rows) {
      const payload = this.syncPayload(entity, row.id)
      if (payload) out.push({ id: row.id, updatedAt: row.updatedAt, deleted: false, payload })
    }
    const gone = this.#db.prepare(
      `SELECT id, at FROM deletions WHERE entity = ?
        AND (at > ? OR (at = ? AND id > ?)) ORDER BY at, id`
    ).all(entity, sinceAt, sinceAt, sinceKey)
    for (const row of gone) out.push({ id: row.id, updatedAt: row.at, deleted: true, payload: null })
    // Oldest first: the server keeps the newest stamp, so replaying in time
    // order leaves the same answer it would have reached one at a time.
    out.sort((a, b) => `${a.updatedAt}|${a.id}`.localeCompare(`${b.updatedAt}|${b.id}`))
    return out
  }

  /** One row in wire shape, or null when it no longer exists. */
  syncPayload(entity, id) {
    if (entity === 'calls' || entity === 'quotes') {
      const record = entity === 'calls' ? this.call(id) : this.quote(id)
      if (!record) return null
      // Document paths point at this machine's disk; they must not travel.
      const { files, ...rest } = record
      return rest
    }
    if (entity === 'assets') {
      const row = this.#db.prepare('SELECT * FROM assets WHERE id = ?').get(id)
      if (!row) return null
      return {
        id: row.id, customerId: row.customer_id, name: row.name, make: row.make, model: row.model,
        serial: row.serial, location: row.location, notes: row.notes,
        createdAt: row.created_at, updatedAt: row.updated_at
      }
    }
    if (entity === 'lookups') {
      const { domain, value } = splitLookupKey(id)
      const row = this.#db.prepare(
        'SELECT domain, value, label, sort, meta_json FROM lookups WHERE domain = ? AND value = ?'
      ).get(domain, value)
      if (!row) return null
      return { domain: row.domain, value: row.value, label: row.label, sort: row.sort, meta: parseJson(row.meta_json, {}) }
    }
    const row = this.#db.prepare(`SELECT * FROM ${SYNC_ENTITIES[entity].table} WHERE id = ?`).get(id)
    if (!row) return null
    if (entity === 'customers') {
      return {
        id: row.id, name: row.name, code: row.code, address: row.address, notes: row.notes,
        csdNumber: row.csd_number ?? '', paymentTerms: row.payment_terms ?? '',
        addressLine1: row.address_line1 ?? '', addressLine2: row.address_line2 ?? '',
        city: row.city ?? '', state: row.state ?? '', zip: row.zip ?? '', country: row.country ?? '',
        createdAt: row.created_at, updatedAt: row.updated_at
      }
    }
    return {
      id: row.id, customerId: row.customer_id, name: row.name,
      firstName: row.first_name ?? '', lastName: row.last_name ?? '',
      role: row.role, email: row.email,
      phone: row.phone, notes: row.notes, createdAt: row.created_at, updatedAt: row.updated_at
    }
  }

  /**
   * Applies one row from the server, newest stamp wins. Returns whether the
   * local copy changed. A tie keeps the local row: this workstation's own
   * edit was written last and the exchange cannot tell the two apart.
   */
  syncApply(entity, row) {
    const def = SYNC_ENTITIES[entity]
    if (!def) throw new TypeError(`unknown sync entity: ${entity}`)
    const id = text(row?.id, { max: 200 })
    const at = text(row?.updatedAt, { max: 40 })
    if (!id || !at) return false
    const payload = typeof row.payload === 'string' ? parseJson(row.payload, null) : row.payload

    if (entity === 'calls' || entity === 'quotes') {
      const local = this.#db.prepare(`SELECT updated_at FROM ${def.table} WHERE ${def.key} = ?`).get(id)
      if (local && local.updated_at > at) return false
      if (row.deleted) {
        if (!local) return false
        this.transaction(() => {
          this.#db.prepare(`DELETE FROM ${def.table} WHERE ${def.key} = ?`).run(id)
          this.#db.prepare('DELETE FROM documents WHERE number = ?').run(id)
        })
        return true
      }
      if (!payload) return false
      try {
        if (entity === 'calls') this.saveCall(payload, { stamp: at })
        else this.saveQuote(payload, { stamp: at })
      } catch {
        return false
      }
      return true
    }

    if (entity === 'lookups') {
      const { domain, value } = splitLookupKey(id)
      if (!DOMAINS.includes(domain)) return false
      if (row.deleted) {
        return this.#db.prepare('DELETE FROM lookups WHERE domain = ? AND value = ?').run(domain, value).changes > 0
      }
      if (!payload?.value) return false
      this.#db.prepare(`
        INSERT INTO lookups (domain, value, label, sort, meta_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(domain, value) DO UPDATE SET label = excluded.label, sort = excluded.sort,
          meta_json = excluded.meta_json, updated_at = excluded.updated_at
      `).run(domain, value, text(payload.label, { max: 140 }) || value, integer(payload.sort),
        JSON.stringify(payload.meta ?? {}), at)
      return true
    }

    if (entity === 'customers') {
      if (row.deleted) return this.#db.prepare('DELETE FROM customers WHERE id = ?').run(id).changes > 0
      if (!payload?.name) return false
      const local = this.#db.prepare('SELECT updated_at FROM customers WHERE id = ?').get(id)
      if (local && local.updated_at > at) return false
      // Two workstations that typed the same customer name created two rows;
      // the unique index means only one can land. Keep the local one and let
      // the next exchange settle it, rather than failing the whole batch.
      const clash = this.#db.prepare('SELECT id FROM customers WHERE lower(name) = lower(?) AND id <> ?')
        .get(payload.name, id)
      if (clash) return false
      this.#db.prepare(`
        INSERT INTO customers (id, name, code, csd_number, payment_terms, address, address_line1,
          address_line2, city, state, zip, country, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, code = excluded.code,
          csd_number = excluded.csd_number, payment_terms = excluded.payment_terms,
          address = excluded.address, address_line1 = excluded.address_line1,
          address_line2 = excluded.address_line2, city = excluded.city, state = excluded.state,
          zip = excluded.zip, country = excluded.country, notes = excluded.notes,
          updated_at = excluded.updated_at
      `).run(id, text(payload.name, { max: 200 }), text(payload.code, { max: 40 }),
        text(payload.csdNumber, { max: 60 }), text(payload.paymentTerms, { max: 200 }),
        text(payload.address, { max: 400 }), text(payload.addressLine1, { max: 200 }),
        text(payload.addressLine2, { max: 200 }), text(payload.city, { max: 120 }),
        text(payload.state, { max: 40 }), text(payload.zip, { max: 20 }), text(payload.country, { max: 80 }),
        text(payload.notes, { max: 4_000 }), text(payload.createdAt, { max: 40 }) || at, at)
      return true
    }

    if (entity === 'assets') {
      if (row.deleted) return this.#db.prepare('DELETE FROM assets WHERE id = ?').run(id).changes > 0
      const name = cleanAssetName(payload?.name)
      if (!name) return false
      // A child waits for its parent, the rule contacts already follow: an asset
      // that arrives before its customer is applied on the next exchange.
      if (!this.#db.prepare('SELECT 1 AS ok FROM customers WHERE id = ?').get(payload.customerId)) return false
      const local = this.#db.prepare('SELECT updated_at FROM assets WHERE id = ?').get(id)
      if (local && local.updated_at > at) return false
      // Two workstations that spelled one machine differently each made an
      // asset; the unique index means one lands and the next exchange settles
      // the other, rather than failing the whole batch.
      const clash = this.#db.prepare('SELECT id FROM assets WHERE customer_id = ? AND lower(name) = lower(?) AND id <> ?')
        .get(payload.customerId, name, id)
      if (clash) return false
      this.#db.prepare(
        'INSERT INTO assets (id, customer_id, name, make, model, serial, location, notes, created_at, updated_at)' +
        ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)' +
        ' ON CONFLICT(id) DO UPDATE SET customer_id = excluded.customer_id, name = excluded.name,' +
        ' make = excluded.make, model = excluded.model, serial = excluded.serial,' +
        ' location = excluded.location, notes = excluded.notes, updated_at = excluded.updated_at'
      ).run(id, payload.customerId, name, text(payload.make, { max: 120 }), text(payload.model, { max: 120 }),
        text(payload.serial, { max: 120 }), text(payload.location, { max: 200 }),
        text(payload.notes, { max: 2_000 }), text(payload.createdAt, { max: 40 }) || at, at)
      return true
    }

    if (entity === 'contacts') {
      if (row.deleted) return this.#db.prepare('DELETE FROM contacts WHERE id = ?').run(id).changes > 0
      const person = contactNameFields(payload ?? {})
      const name = text(person.name, { max: 200 })
      if (!name) return false
      // A contact whose customer has not arrived yet waits for the next
      // exchange instead of being written without a parent.
      if (!this.#db.prepare('SELECT 1 AS ok FROM customers WHERE id = ?').get(payload.customerId)) return false
      const local = this.#db.prepare('SELECT updated_at FROM contacts WHERE id = ?').get(id)
      if (local && local.updated_at > at) return false
      this.#db.prepare(`
        INSERT INTO contacts (id, customer_id, name, first_name, last_name, role, email, phone, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET customer_id = excluded.customer_id, name = excluded.name,
          first_name = excluded.first_name, last_name = excluded.last_name,
          role = excluded.role, email = excluded.email, phone = excluded.phone, notes = excluded.notes,
          updated_at = excluded.updated_at
      `).run(id, payload.customerId, name, person.firstName, person.lastName, text(payload.role, { max: 120 }),
        text(payload.email, { max: 200 }), text(payload.phone, { max: 60 }), text(payload.notes, { max: 4_000 }),
        text(payload.createdAt, { max: 40 }) || at, at)
      return true
    }
    return false
  }

  syncCursor(entity, direction) {
    return this.meta(`sync.${direction}.${entity}`) ?? ''
  }

  setSyncCursor(entity, direction, at) {
    // Room for the stamp, the separator and the longest id (a lookup key carries
    // its domain too); 40 cut the id off and made every push start one row back.
    this.setMeta(`sync.${direction}.${entity}`, text(at, { max: 300 }))
  }

  /**
   * Forget what was already sent, so the next exchange offers every row again.
   * Upserts are idempotent, so a second copy of a row that did land changes
   * nothing; a row that never landed finally does. The pull watermarks stay:
   * they mark what came in, and nothing about them is in doubt.
   */
  resetPushCursors() {
    const cleared = this.#db.prepare("DELETE FROM meta WHERE key LIKE 'sync.push.%'").run().changes
    return Number(cleared) || 0
  }

  /* ---------------------------------------------------------------- stats */

  stats() {
    const one = (sql, ...params) => Number(this.#db.prepare(sql).get(...params)?.n ?? 0)
    const minutes = Number(this.#db.prepare('SELECT COALESCE(SUM(total_minutes), 0) AS n FROM calls').get().n)
    // Timestamps are ISO-8601 with a `T` separator, so the cutoff must be one
    // too: SQLite's `datetime('now')` uses a space and would sort before it.
    const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString()
    return {
      calls: one('SELECT COUNT(*) AS n FROM calls'),
      callsOpen: one("SELECT COUNT(*) AS n FROM calls WHERE status IN ('open', 'scheduled', 'in-progress')"),
      callsWeek: one('SELECT COUNT(*) AS n FROM calls WHERE updated_at >= ?', cutoff),
      quotes: one('SELECT COUNT(*) AS n FROM quotes'),
      quotesDraft: one("SELECT COUNT(*) AS n FROM quotes WHERE status = 'draft'"),
      quotesValue: Number(this.#db.prepare(`
        SELECT COALESCE(SUM(qty * unit_cents), 0) AS n FROM quote_lines WHERE kind = 'pricing'`).get().n) / 100,
      customers: one('SELECT COUNT(*) AS n FROM customers'),
      contacts: one('SELECT COUNT(*) AS n FROM contacts'),
      assets: one('SELECT COUNT(*) AS n FROM assets'),
      minutes,
      hours: Math.round(minutes / 60 * 10) / 10
    }
  }
}

/** Open (creating on first use) the hub database. */
export function openDb(file) {
  return new HubDb(file)
}