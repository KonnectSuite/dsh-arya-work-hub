// Contacts: a person's name kept as the two fields a person has.
//
// The register kept one string ("Dana Whitfield") because the screen drew one
// box. Two fields are the shape the data actually has, and a field technician
// often has only the first one — a surname is not a requirement to be reachable.
//
// Every rule here is a pure function so the migration and the form agree on the
// same answer: a name is never guessed at, and it is never lost.

/** Bounded, control-character-free text; the same rule the store applies. */
export function clean(value, max = 120) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim()
}

/**
 * One string into first and last.
 *
 * The split is on the first space, which keeps a multi-word surname whole
 * ("Ana van der Berg" leaves "van der Berg" as the surname) and never drops a
 * word. A single word is a first name and an empty surname, not an error — the
 * contact stays valid, because a field technician often has only one name on
 * file.
 */
export function splitContactName(value) {
  const name = clean(value, 200)
  if (!name) return { firstName: '', lastName: '' }
  const at = name.indexOf(' ')
  if (at < 0) return { firstName: name, lastName: '' }
  return {
    firstName: name.slice(0, at).trim(),
    lastName: name.slice(at + 1).trim()
  }
}

/** The one string every list, document and record link reads. */
export function composeContactName(firstName, lastName) {
  const first = clean(firstName, 120)
  const last = clean(lastName, 120)
  return [first, last].filter(Boolean).join(' ')
}

/**
 * What a migration run will do, before it does it.
 *
 * `converted` counts rows that split into two parts; `singleWord` lists the
 * rows that stay on a first name alone, so the report can name a number instead
 * of claiming everything went perfectly. `unchanged` is a row that already had
 * its parts (a rerun must not re-split it).
 */
export function planContactSplit(rows = []) {
  const updates = []
  const singleWord = []
  let converted = 0
  let unchanged = 0
  for (const row of rows) {
    const first = clean(row?.first_name ?? row?.firstName ?? '')
    const last = clean(row?.last_name ?? row?.lastName ?? '')
    if (first || last) {
      unchanged += 1
      continue
    }
    const parts = splitContactName(row?.name)
    if (!parts.firstName) {
      unchanged += 1
      continue
    }
    updates.push({ id: row.id, ...parts })
    if (parts.lastName) converted += 1
    else singleWord.push({ id: row.id, name: clean(row?.name, 200) })
  }
  return { updates, converted, singleWord, unchanged }
}

/** What the form should store: the parts win, a lone name field is split. */
export function contactNameFields(input = {}) {
  const first = clean(input.firstName ?? input.first_name ?? '')
  const last = clean(input.lastName ?? input.last_name ?? '')
  if (first || last) return { firstName: first, lastName: last, name: composeContactName(first, last) }
  const parts = splitContactName(input.name)
  return { ...parts, name: composeContactName(parts.firstName, parts.lastName) }
}