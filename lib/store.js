// JSON-on-disk persistence for FrommConnect Hub.
//
// One file per record under `<dataDir>/calls/<id>.json` and
// `<dataDir>/quotes/<id>.json`, plus the settings file at a fixed location.
// No database and no schema library: the records are small, human-readable,
// and a technician should be able to open one in Notepad when something looks
// wrong. Writes go to a temporary file and are renamed into place so a crash
// mid-write cannot leave a half-written record that the next list() chokes on.

import fs from 'node:fs/promises'
import path from 'node:path'
import { parseId } from './ids.js'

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

async function exists(filePath) {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

/** Write atomically: temp file in the same directory, then rename over the target. */
export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  try {
    await fs.rename(tmp, filePath)
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

/** The settings file, at a path the caller owns. Missing file → null. */
export async function readSettingsFile({ filePath }) {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

export async function writeSettingsFile({ filePath, settings }) {
  await writeJson(filePath, settings)
}

/**
 * Record store rooted at a data directory.
 *
 * `list` never throws on a corrupt record: it skips the file and reports the
 * problem, because one hand-edited JSON file must not blank the whole tab.
 */
export class Records {
  constructor({ dataDir, fsImpl = fs } = {}) {
    this.dataDir = dataDir
    this.fs = fsImpl
  }

  dir(kind) {
    return path.join(this.dataDir, kindDir(kind))
  }

  file(kind, id) {
    if (!parseId(id)) throw new TypeError(`invalid record id: ${id}`)
    return path.join(this.dir(kind), `${id}.json`)
  }

  async ensureDir(kind) {
    await this.fs.mkdir(this.dir(kind), { recursive: true })
  }

  /** Ids only — cheap enough to call on every create. */
  async listIds(kind) {
    let entries
    try {
      entries = await this.fs.readdir(this.dir(kind))
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    return entries
      .filter(name => name.endsWith('.json'))
      .map(name => name.slice(0, -'.json'.length))
      .filter(id => parseId(id))
  }

  async list(kind) {
    const ids = await this.listIds(kind)
    const records = []
    const problems = []
    for (const id of ids) {
      try {
        const raw = await this.fs.readFile(this.file(kind, id), 'utf8')
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') records.push(parsed)
        else problems.push({ id, message: 'not an object' })
      } catch (error) {
        problems.push({ id, message: error.message })
      }
    }
    records.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
    return { records, problems }
  }

  async get(kind, id) {
    try {
      const raw = await this.fs.readFile(this.file(kind, id), 'utf8')
      return JSON.parse(raw)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      if (error instanceof SyntaxError) return null
      throw error
    }
  }

  async exists(kind, id) {
    return exists(this.file(kind, id))
  }

  /**
   * Write a record. When `expectedUpdatedAt` is given and disagrees with what is
   * on disk, the write is refused with a conflict so two open editors cannot
   * silently overwrite each other.
   */
  async put(kind, record, { expectedUpdatedAt } = {}) {
    const current = await this.get(kind, record.id)
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== null) {
      if (!current) {
        const error = new Error('record no longer exists')
        error.code = 'conflict'
        throw error
      }
      if (current.updatedAt !== expectedUpdatedAt) {
        const error = new Error('record changed since it was loaded')
        error.code = 'conflict'
        throw error
      }
    }
    await this.ensureDir(kind)
    await writeJson(this.file(kind, record.id), record)
    return record
  }

  async remove(kind, id) {
    try {
      await this.fs.rm(this.file(kind, id), { force: true })
      return true
    } catch (error) {
      if (error.code === 'ENOENT') return false
      throw error
    }
  }
}

/** Create the folders the plugin needs, returning the list of paths created. */
export async function ensureFolders({ templateDir, dataDir, outputDir, bundledTemplates, fsImpl = fs }) {
  const created = []
  for (const dir of [templateDir, dataDir, outputDir]) {
    if (!dir) continue
    const already = await exists(dir)
    await fsImpl.mkdir(dir, { recursive: true })
    if (!already) created.push(dir)
  }
  // Seed the template folder once. Existing files are never overwritten, so a
  // user's edited template survives every update and every re-open.
  for (const { source, name } of bundledTemplates ?? []) {
    const target = path.join(templateDir, name)
    if (await exists(target)) continue
    try {
      await fsImpl.mkdir(templateDir, { recursive: true })
      await fsImpl.copyFile(source, target)
      created.push(target)
    } catch {
      // A missing bundled template is reported by the dependency probe rather
      // than crashing startup.
    }
  }
  return created
}
