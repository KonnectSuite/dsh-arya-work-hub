# Service calls, end to end

Who it's for: the person standing at the panel. The goal is that you write the notes **once**, in whatever form they exist on the roof, and the report and the timesheet both come out of that.

## The call starts on the phone

1. Sidebar → **FrommConnect** → **Service calls** → *New service call*.
2. Fill the intake line in ten seconds: customer, site, who called, which day, priority, and what they said. The intake notes are the raw sentence from the phone — "line 3 down, burnt drive, they want it back today" — not a report yet. Paste them from wherever you took them; they stay with the call.
3. Everything else can stay blank. A record exists from the first save, not from a complete form.

The customer name you type is matched against the **Customers** register, case-insensitively. Type an existing name and the record joins that customer's history; type a new one and the customer is created when you save. The name stays exactly as you typed it — the printed name is the record's, the link is what gives you history.

## On site

1. Open the call → **Time** → *Start timer*. Pick the category — travel, on-site labour, panel build, PLC/HMI programming, drawings, quoting, scope/discovery. The billable flag follows the category default; change it only if the engagement says otherwise.
2. Write field notes as you go, in plain language: what the machine did, fault codes, what you checked, what you found, what you did. Don't write it for a report. Write it like you'd tell the shop. Notes save as you type, and each entry keeps its own timestamp.
3. Stop the timer when you move to something else. Start another later if the day splits — a call can hold as many entries as you need.

The timer is stored as a start timestamp, so closing the panel, reloading the page, or restarting AryaCode does not lose it. It keeps counting from when you actually started.

## Before you leave

**Polish notes** turns the rough notes into the five sections the report uses:

- Issue summary
- Initial troubleshooting steps
- Findings and engineering assessment
- Corrective action taken
- Recommendations / next steps

Read them. They are editable, and they are what lands in the document. Polish does not add part numbers, addresses, dollar figures or anything else it wasn't given — if it invented a detail, delete it. If it dropped one, type it back in.

**Create service report** writes two files into your output folder (default `~/.dsh-frommconnect/output`):

```
SC-2026-008-service-report.docx
SC-2026-008-service-report.pdf
```

Both appear under **Documents** on the call, where you can open the PDF without leaving the page, reveal either file in Explorer, or remove it from the list (the file itself is never deleted — it may have been sent). Send the PDF. Keep the Word file if you need to change something — it stays editable and regenerates nothing, so hand edits survive.

## Tracked time

Time is internal. The service report has no hours field and never will; the template has no place for one and the plugin won't add it.

To hand time to whoever does billing: **Export time CSV** on the call, or export everything for a date range. The CSV has Date, Service call, Customer, Site, Technician, Category, Billable, Hours, Notes — one row per timer entry, with a byte-order mark so Excel opens the em dashes correctly.

## Numbering and renaming

Report numbers are `<prefix>-<year>-<sequence>`, default `SC-2026-008`. The sequence comes from the numbers already issued, so a crash mid-write doesn't burn a number or reuse one. Change the prefix in Setup if your numbering scheme differs.

The number can be **renamed** from the list. The id is stable, so the rename moves the notes, the time entries and the document list with it; nothing is copied and nothing is orphaned.

## Deleting

Delete from the list, not from the editor. A confirm step asks first, and the toast offers **Undo**, which puts the whole call back — notes, time and document links included. Generated documents in the output folder are **not** deleted — they've possibly been sent. Delete those by hand if you need to.

## If something goes wrong

| What you see | What it means |
| --- | --- |
| Word file created, no PDF | AryaCode's converter wasn't available. The `.docx` is complete and still listed on the record; convert it manually or update AryaCode. |
| "No model configured" | Setup will say whether it's a missing provider or a pinned model that no longer exists. |
| `[Square Brackets]` in the output | A template label was changed. See [docs/templates.md](templates.md). |
| "This record changed elsewhere" | The same call was edited in another window and the newer copy won. Reload; the other window's text is what was saved. |
| Timer won't stop | It wasn't running. Start it first — the plugin refuses rather than logging a zero-hour entry. |
| A category won't delete | Time entries still point at it. Rename it, or move the entries' category first; the list says which. |