# Service calls, end to end

Who it's for: the person standing at the panel. The goal is that you write the notes **once**, in whatever form they exist on the roof, and the report and the timesheet both come out of that.

## On site

1. Sidebar → **FrommConnect** → **Service calls** → *New service call*.
2. Fill what you know in ten seconds: customer, site, who contacted you, date, service type, equipment tag. Everything else can stay blank.
3. **Start timer.** Pick the category — travel, on-site labour, panel build, PLC/HMI programming, drawings, quoting, scope/discovery. The billable flag follows the category default; change it only if the engagement says otherwise.
4. Write field notes as you go, in plain language: what the machine did, fault codes, what you checked, what you found, what you did. Don't write it for a report. Write it like you'd tell the shop. Notes autosave while you type.
5. Stop the timer when you move to something else. Start another later if the day splits — a call can hold as many entries as you need.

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

Send the PDF. Keep the Word file if you need to change something — it stays editable and regenerates nothing, so hand edits survive.

## Tracked time

Time is internal. The service report has no hours field and never will; the template has no place for one and the plugin won't add it.

To hand time to whoever does billing: **Export time CSV** on the call, or export everything for a date range. The CSV has Date, Service call, Customer, Site, Technician, Category, Billable, Hours, Notes — one row per timer entry.

## Numbering

Report numbers are `<prefix>-<year>-<sequence>`, default `SC-2026-008`. The sequence is derived from the records on disk, so a crash mid-write doesn't burn a number or reuse one. Change the prefix in Setup if your numbering scheme differs.

## Deleting

A call can be deleted from the list. Generated documents in the output folder are **not** deleted — they've possibly been sent. Delete those by hand if you need to.

## If something goes wrong

| What you see | What it means |
| --- | --- |
| Word file created, no PDF | AryaCode's converter wasn't available. The `.docx` is complete; convert it manually or update AryaCode. |
| "No model configured" | Setup tab will say whether it's a missing provider or a pinned model that no longer exists. |
| `[Square Brackets]` in the output | A template label was changed. See [docs/templates.md](templates.md). |
| "This record changed in another tab" | The same call open twice. Reload; nothing was overwritten. |
| Timer won't stop | It wasn't running. Start it first — the plugin refuses rather than logging a zero-hour entry. |
