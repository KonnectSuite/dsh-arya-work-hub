// Assets: the machines a customer keeps calling us about.
//
// Equipment used to be a sentence typed on a call, so the fourth visit to the
// same binder left no trace of the first three. An asset is a record that
// belongs to a customer; a call points at one, and the history is the list of
// calls that point at it.
//
// Two rules keep that list from fragmenting:
//
//   * a name is compared with case and runs of spaces folded, so "Binder  Line
//     3" and "binder line 3" are the same machine;
//   * an asset belongs to one customer, because two customers can both own a
//     "Line 3" and they are not the same machine.
//
// The functions here are the parts worth testing on their own: the name rules,
// the plan the migration follows to turn existing calls into assets, and the
// summary sentence that makes a repeat visit visible.

export const MAX_ASSET_NAME = 200

/** The name as it is stored: one line, no runs of spaces, no control bytes. */
export function cleanAssetName(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_ASSET_NAME)
    .trim()
}

/** Comparison key. Never stored: it exists so two spellings meet. */
export function foldAssetName(value) {
  return cleanAssetName(value).toLowerCase()
}

/** `2026-03-04T12:00:00.000Z` and `2026-03-04` both mean the 4th of March. */
export function isoDay(value) {
  const match = String(value ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

/**
 * Turns the equipment text already on the calls into the assets it names.
 *
 * Pure on purpose: the migration runs this, and a test can describe the awkward
 * cases (no customer, no text, the same machine typed three ways) without a
 * database. `creates` is one entry per (customer, folded name); `links` says
 * which call points at which entry.
 */
export function planAssetBackfill(rows = []) {
  const creates = new Map()
  const links = []
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = cleanAssetName(row?.equipment)
    const customerId = String(row?.customerId ?? '').trim()
    const number = String(row?.number ?? '').trim()
    // A call with no customer, no equipment text or no number teaches us
    // nothing about a machine, so it is skipped rather than guessed at.
    if (!name || !customerId || !number) continue
    const key = `${customerId}\u0000${foldAssetName(name)}`
    if (!creates.has(key)) creates.set(key, { key, customerId, name, callNumbers: [] })
    creates.get(key).callNumbers.push(number)
    links.push({ number, key })
  }
  return { creates: [...creates.values()], links }
}

/**
 * `{"count":4,"lastService":"2026-04-02",…}` — the numbers behind the sentence
 * "4 calls · last 2026-04-02". Calls without a usable date still count: the
 * visit happened, even if nobody wrote the day down.
 */
export function summariseAssetHistory(calls = []) {
  const entries = (Array.isArray(calls) ? calls : [])
    .map(call => ({
      number: String(call?.number ?? '').trim(),
      day: isoDay(call?.lastService ?? call?.serviceDate ?? call?.openedOn)
    }))
    .filter(entry => entry.number)
  const dated = entries.filter(entry => entry.day).sort((a, b) => (a.day === b.day ? a.number.localeCompare(b.number) : (a.day < b.day ? -1 : 1)))
  return {
    count: entries.length,
    dated: dated.length,
    firstService: dated.length ? dated[0].day : '',
    lastService: dated.length ? dated[dated.length - 1].day : '',
    numbers: entries.map(entry => entry.number)
  }
}