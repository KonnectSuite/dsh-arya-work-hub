// Logged time: the arithmetic behind a manually entered visit.
//
// As of schema 4 a time entry is already a start/end pair with millisecond
// stamps — the timer fills one in when it is stopped, and a call's total is the
// sum of those differences. Nothing about that shape changes here: manual entry
// writes the same pair, which is why a forgotten start is recoverable without a
// second storage model, and why a hand-entered visit and a timed one add up
// together.
//
// The only judgement is the calendar. Times are typed as a date and two clock
// times in the operator's own time zone, and a visit that ends after midnight
// is the normal case on a night call, not an error.

const DAY_MS = 86_400_000

/** "2026-03-04" + "08:15" -> milliseconds in local time, or null. */
export function localStamp(date, time) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '').trim())
  const clock = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim())
  if (!day || !clock) return null
  const hours = Number(clock[1])
  const minutes = Number(clock[2])
  if (hours > 23 || minutes > 59) return null
  const at = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), hours, minutes, 0, 0)
  if (Number.isNaN(at.getTime())) return null
  // A date the calendar does not have (31 February) rolls over in JS; reject it
  // rather than logging time in the wrong month.
  if (at.getFullYear() !== Number(day[1]) || at.getMonth() !== Number(day[2]) - 1
    || at.getDate() !== Number(day[3])) return null
  return at.getTime()
}

/** A millisecond stamp back to "YYYY-MM-DD" and "HH:MM", both local. */
export function splitStamp(ms) {
  const date = new Date(Number(ms))
  if (Number.isNaN(date.getTime())) return { date: '', time: '' }
  const pad = value => String(value).padStart(2, '0')
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
}

/**
 * One manual entry, ready to store.
 *
 * Returns `{ok:true, entry}` or `{ok:false, error}` with a sentence a person can
 * act on. An end at or before the start means the work ran past midnight and the
 * entry ends the next morning; a visit longer than a day is not a visit, and is
 * refused instead of silently inflated to 23 hours.
 */
export function manualEntry({ date, start, end, category, billable, notes } = {}) {
  const began = localStamp(date, start)
  const finished = localStamp(date, end)
  if (!String(category ?? '').trim()) return { ok: false, error: 'Pick a time category first.' }
  if (began === null || finished === null) {
    return { ok: false, error: 'Enter the date as 2026-03-04 and the times as 08:15 and 16:40.' }
  }
  // Only a strictly earlier end runs past midnight: an identical pair is a
  // typing mistake worth saying out loud, not a 24-hour visit.
  const endsAt = finished < began ? finished + DAY_MS : finished
  const minutes = Math.round((endsAt - began) / 60_000)
  if (minutes <= 0) return { ok: false, error: 'The end time is the same as the start time.' }
  if (minutes > 24 * 60) return { ok: false, error: 'That is longer than a day. Check the dates.' }
  const startParts = splitStamp(began)
  const endParts = splitStamp(endsAt)
  return {
    ok: true,
    minutes,
    entry: {
      category: String(category).trim(),
      billable: billable !== false,
      startedAt: `${startParts.date}T${startParts.time}:00`,
      endedAt: `${endParts.date}T${endParts.time}:00`,
      startedAtMs: began,
      endedAtMs: endsAt,
      notes: String(notes ?? '').trim().slice(0, 2_000)
    }
  }
}

/** The minutes one stored entry covers; a running or half-written row is zero. */
export function entryMinutes(entry) {
  const start = Number(entry?.startedAtMs ?? 0)
  const end = Number(entry?.endedAtMs ?? 0)
  if (!start || !end || end <= start) return 0
  return Math.round((end - start) / 60_000)
}

/**
 * A call's total. It is always recomputed from the entries rather than
 * incremented, so editing or deleting one cannot leave the total drifting away
 * from the rows it is supposed to summarise.
 */
export function totalMinutes(entries) {
  if (!Array.isArray(entries)) return 0
  // Summed as milliseconds and rounded once, which is what the store did
  // before this module existed: rounding each entry first would make a call
  // of three forty-second segments total one minute instead of two.
  const ms = entries.reduce((sum, entry) => {
    const start = Number(entry?.startedAtMs ?? 0)
    const end = Number(entry?.endedAtMs ?? 0)
    return sum + Math.max(0, end - start)
  }, 0)
  return Math.round(ms / 60_000)
}