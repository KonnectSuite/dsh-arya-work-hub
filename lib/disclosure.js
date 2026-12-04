// Sections that start closed.
//
// The Setup page and the registers put the thing you came to do first and the
// supporting detail under it. A dependency report that is nine rows of green
// ticks above the form you actually opened the page to edit is noise on every
// visit after the first, so it starts closed — and so does anything else whose
// content is reassurance rather than an action.
//
// Kept pure so the default is a stated rule with a test on it, not a `false`
// buried in a component.

/** Every id closed, in one object: the state a page starts in. */
export function initialDisclosure(ids = []) {
  const state = {}
  for (const id of Array.isArray(ids) ? ids : []) state[String(id)] = false
  return state
}

/** One section opened or closed; nothing else changes. */
export function toggleDisclosure(state, id) {
  const key = String(id)
  return { ...(state ?? {}), [key]: !(state ?? {})[key] }
}

/** Open is opt-in: an id nobody has touched reads as closed. */
export function isOpen(state, id) {
  return (state ?? {})[String(id)] === true
}

/** How many of `ids` are open — the one number a summary line needs. */
export function openCount(state, ids = []) {
  return (Array.isArray(ids) ? ids : []).filter(id => isOpen(state, id)).length
}