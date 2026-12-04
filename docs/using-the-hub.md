# Using the hub

Current release: v0.4.1 (2026-12-04).

`FrommConnect` in the left sidebar opens one page with six sections:
**Overview**, **Service calls**, **Quotes**, **Customers**, **Lists** and
**Setup**. This page is the day-to-day path through them. How to install it, and
what it needs on a machine, is in [README.md](../README.md); the field process
behind each workflow is in [workflow-service-calls.md](workflow-service-calls.md)
and [workflow-quotes.md](workflow-quotes.md).

## A service call, end to end

1. **Service calls** then *New service call*. Choose the customer first:
   Contact, Equipment and Caller all say "Pick a customer first" until you do,
   rather than offering the whole register.
2. Fill in site, dates and service type. **Service start** and **Service end**
   are real date controls, as is every other date in the hub; nothing is typed
   as text, so "next tuesday" cannot be saved into a date field.
3. **Start timer** and pick the category. Categories and their billable flags
   follow the ConnectOps SOP, and a running timer survives a page reload or an
   AryaCode restart. A visit nobody watched a clock for can be entered by hand as
   a date with two times, or as plain hours, into the same table.
4. Write the field notes the way you would say them on the phone. They autosave
   and append to a log, so the earlier version of a thought is not lost.
5. **Polish notes** turns them into the five report sections - issue summary,
   initial troubleshooting steps, findings and engineering assessment,
   corrective action taken, recommendations / next steps. Every section is
   editable afterwards; change any word the model got wrong.
6. **Create service report** writes `<id>-service-report.docx` and the matching
   PDF into the output folder, lists both on the record and opens them from the
   page. Tracked time stays internal: the template has no time or cost field.

### Machines remember their own history

Equipment typed on a call becomes a record filed under that customer (the tests
use the invented *Example Line 3*). On a later call for the same customer it is
offered in the list, and choosing it shows its history on the call itself - how
many calls, when it was last serviced, and which calls they were. A machine or
contact that a call still points at cannot be deleted; the calls have to be moved
off it first.

### If a caller or contact is not on the list

Both fields have **+ Add new** pinned at the bottom of the dropdown. It files the
person under the selected customer and selects them, so the next call offers them
straight away. Typing a name that already exists reuses that person instead of
creating a second row.

## A quote, end to end

1. **Quotes** then *New quote*. Customer, site, and the project summary in plain
   sentences: what is there now, what it should do, how many units.
2. **Draft with AI** fills title, technology, licensing, scope, activities, both
   responsibility lists, assumptions and delivery prose in the house register.
3. Review and edit. Add or remove activity lines. Every field stays editable text
   until you generate the document.
4. **Create quote document** fills
   `templates/Project Quote Template.docx` and writes the Word draft into the
   output folder.

No prices, rates or dollar amounts are printed. The pricing table on the record
is internal and never reaches the document.

## Customers, contacts and lists

The **Customers** section is the register every name on a record links to. A
customer carries its CSD number, payment terms, a structured address (line 1,
line 2, city, state, ZIP, country) and its contacts, and its machines.

Two rules are worth knowing before you tidy up:

- **Renaming** a customer updates the printed name on its records.
- **Deleting** one is refused while any record still names it, and the refusal
  tells you the record numbers so nothing is orphaned.

**Lists** holds service types, quote types and time categories as editable rows
rather than constants. Renaming a category rewrites the records that use it;
deleting one is refused while time entries still point at it.

## Where the files go

Default root `~/.dsh-fromconnect` (Windows: `C:\Users\<you>\.dsh-fromconnect`):

```
settings.json      plugin settings
templates/         the two .docx templates, copied here on first run
data/hub.sqlite    customers, contacts, lists, machines, calls, time, notes, quotes, documents
data/legacy-json/  v1.0.0 records, imported on first run and kept as a backup
output/            every generated .docx, .pdf and time CSV
```

Nothing in `output/` is ever deleted by the plugin; the record keeps a pointer to
the file. On the first start after an upgrade, files already in `output/` are
matched back to their records by name.

## Upgrading

See [UPDATE.md](../UPDATE.md). 0.4.1 changes no behaviour; it is the 0.4.0 code
with example names and internal identifiers replaced by invented placeholders.
Before the first start on a new version, copy `~/.dsh-fromconnect` somewhere safe.