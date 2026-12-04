// Editable dropdown lists for FrommConnect Hub.
//
// Every list here is seeded into SQLite on first run and then edited from
// Setup → Lists. The plugin never treats a list as a closed set: a user may type
// a value that is not in it, and the typed value is added back to the list. That
// is deliberate - a field that refuses the thing the customer actually said is
// how people end up writing "Misc" in every box.
//
// `value` is what gets stored on a record; `label` is what a human reads. They
// differ only for time categories, whose ids are stable because logged hours
// reference them.

export const DOMAINS = Object.freeze(['service_type', 'quote_type', 'time_category', 'contact_role'])

export const DOMAIN_LABELS = Object.freeze({
  service_type: 'Service types',
  quote_type: 'Quote types',
  time_category: 'Time categories',
  contact_role: 'Contact roles'
})

/**
 * Billable flags for time categories follow the ConnectOps SOP §3.5/§9: travel,
 * on-site labour, panel build, programming and drawings bill; quoting and scope
 * discovery do not, because they happen before there is a job to bill.
 */
export const TIME_CATEGORY_SEEDS = Object.freeze([
  { value: 'travel', label: 'Travel', billable: true },
  { value: 'labor-onsite', label: 'Labor — on site', billable: true },
  { value: 'panel-build', label: 'Panel build', billable: true },
  { value: 'plc-hmi-programming', label: 'PLC / HMI programming', billable: true },
  { value: 'drawings', label: 'Drawings', billable: true },
  { value: 'quoting', label: 'Quoting', billable: false },
  { value: 'scope-discovery', label: 'Scope & discovery', billable: false }
])

export const SERVICE_TYPE_SEEDS = Object.freeze([
  'Field service support',
  'Emergency breakdown',
  'Preventive maintenance',
  'Startup and commissioning',
  'Panel building',
  'Automation engineering',
  'Legacy control system migration',
  'Controls / SCADA / HMI development',
  'Training'
])

export const QUOTE_TYPE_SEEDS = Object.freeze([
  'Turnkey automation solution',
  'Panel build',
  'Legacy control system migration',
  'SCADA / HMI development',
  'Controls upgrade',
  'Field service agreement',
  'Engineering support'
])

/**
 * Who you talk to at a plant, in the order a service job meets them. These are
 * a starting point, not an enum: the list is edited in Setup like every other,
 * and "Other" exists so a role that stops being used has somewhere to go.
 */
export const CONTACT_ROLE_SEEDS = Object.freeze([
  'Primary contact',
  'Plant / maintenance manager',
  'Purchasing',
  'Engineering',
  'Service technician',
  'Accounts payable',
  'Other'
])

/** Rows to insert on a fresh database, already in the shape the table wants. */
export function seedLookups() {
  const rows = []
  for (const [index, value] of SERVICE_TYPE_SEEDS.entries()) {
    rows.push({ domain: 'service_type', value, label: value, sort: (index + 1) * 10, meta: {} })
  }
  for (const [index, value] of QUOTE_TYPE_SEEDS.entries()) {
    rows.push({ domain: 'quote_type', value, label: value, sort: (index + 1) * 10, meta: {} })
  }
  for (const [index, entry] of TIME_CATEGORY_SEEDS.entries()) {
    rows.push({
      domain: 'time_category',
      value: entry.value,
      label: entry.label,
      sort: (index + 1) * 10,
      meta: { billable: entry.billable }
    })
  }
  for (const [index, value] of CONTACT_ROLE_SEEDS.entries()) {
    rows.push({ domain: 'contact_role', value, label: value, sort: (index + 1) * 10, meta: {} })
  }
  return rows
}

/** 140 chars, no control characters, trimmed — a list entry is a label, not prose. */
export function cleanLookupValue(raw) {
  const text = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 140 ? text.slice(0, 140).trim() : text
}