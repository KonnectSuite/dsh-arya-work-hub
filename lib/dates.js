// Service dates as two real days, not as a sentence.
//
// A call stores `service_dates` as a list, because a visit can span more than
// one day. The screen used to ask for the list as text ("2026-03-04,
// 2026-03-05"), which is a date picker's job. These functions keep the list
// shape the database and the report already use while the screen shows a start
// and an end.
//
// Anything between the two ends is preserved: a record written before this
// change may carry three dates, and opening it must not silently drop the one
// in the middle.

const DAY = /^\d{4}-\d{2}-\d{2}$/

export function isIsoDate(value) {
  return DAY.test(String(value ?? '').trim())
}

/** The day part of a stored value, or '' when it is not a date. */
export function dayOf(value) {
  const match = String(value ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

/** Valid days, in order, without repeats. */
export function normaliseDates(list) {
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const day = dayOf(item)
    if (day && !out.includes(day)) out.push(day)
  }
  return out
}

/** The start, the end, and whatever sits between them. */
export function dateRange(list) {
  const days = normaliseDates(list)
  if (!days.length) return { start: '', end: '', middle: [] }
  if (days.length === 1) return { start: days[0], end: '', middle: [] }
  return { start: days[0], end: days[days.length - 1], middle: days.slice(1, -1) }
}

/**
 * Writes one end of the range back, keeping the middle.
 * Clearing an end removes it rather than leaving a hole.
 */
export function applyDateRange(list, which, value) {
  const { start, end, middle } = dateRange(list)
  const day = isIsoDate(value) ? String(value).trim() : ''
  const next = which === 'start' ? { start: day, end, middle } : { start, end: day, middle }
  return normaliseDates([next.start, ...next.middle, next.end])
}

/** The one-line form the report and the CSV still read. */
export function describeRange(list) {
  const { start, end } = dateRange(list)
  if (!start) return ''
  if (!end || end === start) return start
  return `${start} to ${end}`
}