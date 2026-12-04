// Picklists that can grow while you are using them.
//
// Every dropdown in the hub selects a record or a list value that somebody
// maintains elsewhere. Bouncing to another page to add one and then coming back
// to re-enter what was already typed is how a form loses a half-written
// service call, so an open list carries an "add new" row that creates the value,
// selects it, and leaves everything else on the form alone.
//
// Three rules keep that from becoming a mess:
//
//   * typing a name that is already on the list selects the existing entry
//     instead of creating a near-duplicate. The comparison ignores case and runs
//     of spaces, because "Accounts Payable" and "accounts  payable" are the same
//     role and the register must not fork.
//   * the list filters on any part of a name, not just the start: the customer
//     register is long enough that "gro" has to find GROSFILLEX.
//   * the add-new row is not one of the options: it lives outside the scrolling
//     part of the popup, so a long list can never hide it. That is why
//     `optionsWithAdd` exists for the older `<select>` path while the picker
//     renders the row itself.

/** The sentinel an "add new" row carries through a `<select>`. */
export const ADD_NEW = '__add_new__'

export function cleanPick(value, max = 140) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim()
}

const fold = value => cleanPick(value).toLowerCase()

/**
 * What to do with a name typed into a picklist.
 *
 * `{ok:true, value, created:false}` means the list already had it (in some
 * spelling) and the existing value is the one to select. `created:true` means a
 * new value is to be added. `{ok:false}` carries a sentence for the form.
 */
export function resolvePick(options = [], typed) {
  const value = cleanPick(typed)
  if (!value) return { ok: false, error: 'Type a name first.' }
  const wanted = fold(value)
  const hit = (Array.isArray(options) ? options : []).find(option => {
    const candidate = typeof option === 'string' ? option : option?.value
    const label = typeof option === 'string' ? option : option?.label
    return fold(candidate) === wanted || (label !== undefined && fold(label) === wanted)
  })
  if (hit) {
    const existing = typeof hit === 'string' ? hit : hit.value ?? hit.label
    return { ok: true, value: String(existing), created: false }
  }
  return { ok: true, value, created: true }
}

/**
 * The rows a picker shows for what has been typed so far.
 *
 * Matching runs on any part of the label or the stored value, so "gro" finds
 * GROSFILLEX and "pack" finds PACKAGING. An empty query keeps the whole list, in
 * the order the caller gave it.
 */
export function filterPicks(options = [], query = '') {
  // A row keeps everything the caller gave it. `id` is how a chosen record stays
  // linked to the call, and `meta` is the note the row shows on the right;
  // rebuilding the row as {value,label} quietly dropped both, so picking an
  // existing customer, person or machine saved a name with no link behind it.
  const list = (Array.isArray(options) ? options : []).map(option =>
    (typeof option === 'string'
      ? { value: option, label: option }
      : { ...option, value: String(option?.value ?? ''), label: option?.label ?? String(option?.value ?? '') }))
  const needle = fold(query)
  if (!needle) return list
  return list.filter(option => option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle))
}

/** The options a `<select>` shows, with the add-new row last. */
export function optionsWithAdd(options = [], addLabel = 'Add new…') {
  const list = (Array.isArray(options) ? options : []).map(option =>
    (typeof option === 'string' ? { value: option, label: option } : { value: String(option.value), label: option.label ?? String(option.value) }))
  list.push({ value: ADD_NEW, label: addLabel })
  return list
}