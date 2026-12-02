// File-system helpers for FrommConnect Hub.
//
// The records themselves live in SQLite (`lib/db.js`) — see that file for the
// reason. What is left here is everything that is still a file on disk on
// purpose: the settings file, which a user may want to read or hand-edit, and
// the folder seeding that puts the bundled templates in place.

import fs from 'node:fs/promises'
import path from 'node:path'

async function exists(filePath) {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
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

/**
 * Write the settings file atomically: temp file in the same directory, then
 * rename over the target so a crash mid-write cannot leave half a file.
 */
export async function writeSettingsFile({ filePath, settings }) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await fs.writeFile(tmp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
  try {
    await fs.rename(tmp, filePath)
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw error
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