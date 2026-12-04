// Picklists that can grow while you are using them.
//
// Every dropdown in the hub selects a record or a list value that somebody
// maintains elsewhere. Bouncing to another page to add one and then coming back
// to re-enter what was already typed is how a form loses a half-written
// service call, so an open list carries an "add new" row that creates the value,
// selects it, and leaves everything else on the form alone.
//
// The one rule that stops that becoming a mess: typing a name that is already on
// the list selects the existing entry instead of creating a near-duplicate. The
// comparison ignores case and runs of spaces, because "Accounts Payable" and
// "accounts  payable" are the same role and the register must not fork.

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

/** The options a picklist shows, with the add-new row last. */
export function optionsWithAdd(options = [], addLabel = 'Add new…') {
  const list = (Array.isArray(options) ? options : []).map(option =>
    (typeof option === 'string' ? { value: option, label: option } : { value: String(option.value), label: option.label ?? String(option.value) }))
  list.push({ value: ADD_NEW, label: addLabel })
  return list
}