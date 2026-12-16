# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow Semantic Versioning.

The public contract of this plugin is: the package name `@aryacode/dsh-arya-work-hub`, the cordis row id `frommconnect-hub`, the sidebar and main-panel id `frommconnect`, the settings keys in `lib/settings.js`, the template placeholder labels documented in `docs/templates.md`, the record shapes served by `/api/frommconnect.*`, and the HTTP routes themselves. Changing any of those is a major version.

## [Unreleased]

## [0.4.2] — 2026-12-16

### Changed

- **Runs on AryaCode 0.3.0-rc.2.** `engines.dsh` widens from `>=0.2.1 <0.3.0-0` to `>=0.2.1 <0.4.0`. AryaCode 0.3.0 mounts the Host PDF converter as `officeKit` (row `office-kit`) instead of `officeToPdf`; the plugin takes whichever the Host exposes, so DOCX → PDF works on both and the Setup row no longer reports the converter missing on 0.3.0.
- **Docs.** README.md follows the standard shape (what it does, requirements, install, usage,
  configuration, development) and the docs name this release. 0.4.2 changes no behaviour beyond the
  compatibility work above.

## [0.4.1] — 2026-12-04

A data-hygiene release. The plugin's own behaviour is unchanged: the code, the settings keys, the record shapes and the routes are the same as 0.4.0, and no record is read or written differently.

### Changed

- **The examples in the source and the tests are invented.** Comments that explained a rule with a real person's name, a real machine and a real city now use the placeholders the fixtures already used (`Jane Doe`, `Example Line 3`), and the sentences around them still explain the same rules. Nothing in the running plugin reads these strings — they were documentation and test data.
- **The internal findings note no longer names the shop's database or its own record numbers**, and the repository path in it no longer carries an account name.

### Added

- **The data guard looks at names, and at what actually ships.** It looked for numeric and file shapes only, so a person's name could sit in a comment or a test fixture and never be seen — which is how the names above survived. It now refuses a person-shaped name in a name field unless it is one of the invented placeholders, covers `lib/` and `test/` along with the rest of the tree, and scans the file list `npm pack` would ship rather than only what git tracks. `npm run guard:live` writes the real strings from this computer's hub store to an untracked file that the guard then refuses by value; CI has no such file and says so.

## [0.4.0] — 2026-12-04

### Added

- **A customer's CSD data has fields of its own.** A CSD number, the payment terms, and the address kept as line 1, line 2, city, state, ZIP and country — instead of the number sitting in *Short name*, the terms in *Notes*, and the address as one string with nowhere to put a second line. The single-line Address box the page draws is composed from the parts, so a printed document and the register cannot disagree; an installed database fills the parts from the line it already had the first time it opens. `scripts/import-csd.mjs` loads a CSD export into the new fields by exact customer name, and never writes Notes.
- **Searching the register finds a CSD number**, next to the name and the short name.
- **A service call takes time nobody watched a clock for.** A visit can be entered as a date and two clock times — or as plain hours — with its category, and it lands in the same table the timer writes, so the total on the record and the CSV export count it the same way. A call that runs past midnight is a night call, not an error; a category that is not on the list is refused with a sentence instead of being stored. The timer itself is unchanged: it still stores only its start stamp and still survives a reload or a restart.
- **A machine is a record, not a line of text.** Equipment typed on a call becomes an asset filed under that customer (*Example Line 3*), offered from that customer's machines on later calls, and shown with its history — how many calls, when it was last serviced, and which calls they were — so a machine that keeps failing is visible at a glance instead of buried in prose. An asset a call still names cannot be deleted until those calls are moved off it.
- **A date is picked, never typed.** Service start and end, quotes, closed, follow-up, the intake received stamp and the manual time entry all use the same real date control, feeding the same list the record and the CSV already read; no date in the hub is free text any more, so "next tuesday" cannot be saved into a date field.
- **Contact and Caller are the same list of the customer's people.** Both pick from the selected customer's contacts, with **+ Add new** inside the list; both file a newly typed person under that customer and select them, and both clear when the customer changes. A caller stored as text on an older record keeps showing as its selected option until somebody picks a real person, so opening and saving an old call never wipes who was on the phone.

### Fixed

- **A Short name that saved and showed as blank.** The page wrote that box to `shortName` while the record kept the value in `code`, so what was typed was stored and then rendered from a key nothing filled. The box now reads and writes the field the record actually has.
- **A "Default site" box that saved nowhere.** The same key mismatch: the customer screen offered a field the customer record never had. It is gone, and the address parts take its place.
- **"+ Add new" could be scrolled out of reach.** Every record picker was the browser's own suggestion list, which cannot scroll inside itself or hold a row in place, so on a long register the row that adds somebody new sat below the bottom of the screen with no way to reach it. Pickers are now a bounded popup with its own scrolling list and **+ Add new** pinned outside the scroll, and typing filters on any part of a name rather than only the start.
- **Picking an existing row stored no link at all.** The picker rebuilt each row from the label it showed and dropped the record's id, so choosing a customer that already existed saved a record that pointed at nobody — quietly, because the field still looked filled in. Rows carry their id now, and a test pins it.
- **A full name typed into a picker became a person with no surname.** The inline Add posted the whole typed name as the first name, so "Jane Doe" was stored with an empty last name and nothing left to split. It now posts the one string and the store splits it on the first space without dropping a word; typing the same person a second time reuses the row instead of making a second one.

### Changed

- The customer record served to the page gained `csdNumber`, `paymentTerms`, `addressLine1`, `addressLine2`, `city`, `state`, `zip` and `country`. Records already on the shared server keep working: a payload without the new keys applies with them empty, and an older workstation ignores what it does not know.
- **A contact carries its name in parts and a role from a list.** First and last name are stored separately and the display name is rebuilt from them, so editing one part leaves the other where it was; roles are rows that can be added and renamed (the contacts follow) and are refused for deletion while somebody still holds them. An installed database gains the name parts with every contact intact.
- **Sections that only reassure start closed.** The dependency report in Setup and the supporting detail in the registers open folded, so the page starts on the thing you came to do; open is opt-in, and a section nobody has touched reads as closed.
- **A call carries links, not just names.** `callerId` and `assetId` join `customerId` and `contactId` on the record, and `assets` is a record kind of its own in the exchange with the shared server, counted in its report like the others. A payload without the new keys still applies with them empty, and an older workstation ignores what it does not know — but it must not write before it is updated; see the migration note below.

### Migration

Schema 5 → 6 adds the asset table and the two new links on a call. It runs itself on the first open after the update: existing customers, contacts and calls are carried forward untouched, and nothing is invented — a machine or a contact is only created from text the store can prove, so on this shop's own store every backfill counter still reads `0` (`asset_backfill_assets`, `asset_backfill_calls`, `contact_link_backfilled`, `contact_split_converted`, `contact_split_single_word`). Nothing to export or re-import, and the store is at `schema_version` 6 afterwards.

**Update every workstation before it writes.** A machine still on 0.3.4 knows none of these record shapes: it would push calls carrying a machine name and a caller as text, and pull rows whose links it does not understand. Update it to 0.4.0 first — fetch, reinstall the plugin, let the store migrate on first open — and only then let it sync.

## [0.3.4] — 2026-12-02

### Fixed

- **The counts are live records.** After deleting both test customers the report still said "On the server: 2 customers", because a delete travels as a marked row rather than a vanished one and the count included those markers. The report now counts rows that are still live.
- **A delete's own echo is not a skip.** Syncing after a deletion pulled the tombstones back and reported "2 could not be applied" — the wording reserved for a name clash. A tombstone for a row this computer no longer has is the normal echo of its own delete and is now silent.

## [0.3.3] — 2026-12-02

### Fixed

- **Re-send everything answered with a bare 400.** The action called the database factory as though it were the database, so it threw before it could reply and the Host passed on an empty 400. It now opens the database the way every other action does. A test pins the action so a button wired to an action the Host does not know cannot pass again.

## [0.3.2] — 2026-12-02

### Added

- **Re-send everything.** A quiet button beside **Sync now** forgets which rows have already been offered and sends them all again. Sending is an upsert, so a row that did land is overwritten by itself; a row the server never took finally arrives. The pull watermarks are left alone — they record what came in, and nothing about them is in doubt.
- **A warning when the server is behind.** If the server holds fewer customers, calls or quotes than this computer has, the Sync report says so with the numbers ("0 of 1 customers"), because a missing row cannot be spotted from the exchange itself once the watermark has moved past it.

## [0.3.1] — 2026-12-02

### Added

- **The server's side of the story.** After every exchange the Sync section says how many records the server holds — customers, contacts, calls, quotes, lookups — and how many arrived but could not be applied. "0 came in" used to look the same whether the server never had the record or this computer refused it.
- **The page keeps itself current.** The exchange timer runs on the Host, so a record another workstation pushed only appeared after a reload. The page now asks for the state again every twenty seconds while it is visible.

### Fixed

- A record pulled from the server that this computer cannot take — two workstations typing the same customer name, for instance — is counted as skipped and named in the report, instead of being dropped in silence while the exchange still reported success.

## [0.3.0] — 2026-12-02

### Added

- **Install psql from the dependency row.** `psql` — the client that talks to a shared PostgreSQL database — is now an optional dependency with its own row in Setup. When records live on this computer the row says it is not needed; switch to *Shared server* on a machine without it and the row turns red and offers **Install psql**. The button fetches the official EDB Windows binaries, unpacks `bin` and `lib` into `%USERPROFILE%\.dsh-frommconnect\tools\psql`, proves the newly unpacked client starts before touching anything, and shows the download's progress in the row. Nothing needs administrator rights. SQL Server's `sqlcmd` is not fetched this way — the row says where it comes from instead of pretending.

### Changed

- **The package is `@aryacode/dsh-arya-work-hub`.** It matches the repository name at last; the plugin card in the Harness read `aryacode/dsh-arya-frommconnect-hub`, which named the customer rather than the product. Records and settings are untouched: they live in `~/.dsh-frommconnect`, not under the package name. **Installs have to be re-added once** — the dependency key in the profile's `package.json` and the `dsh.profile.bundles` entry both change.

## [0.2.0] — 2026-12-02

### Added

- **A customer or a contact can be deleted**, from the customer pane and from the contact row. Both ask first, and both refuse while a record still names the row: a customer that a quote or a service call carries answers with the numbers (`Example Automation is still on 1 quote (FC-Q-2026-001). Delete those records first, or keep this one.`), and a contact that a call or quote names answers the same way. A customer with no records goes, and its contacts go with it in one step. A delete travels to the shared server as a tombstone, so the other workstations drop the row too.

### Changed

- The customer pane clears its selection after a delete instead of leaving a row on screen that no longer exists.

## [0.1.1] — 2026-12-02

### Fixed

- **Sync now answered `Cannot read properties of undefined (reading 'database')`.** The exchange was handed the settings object where it expected the database profile, so the button could never succeed even with a working server. A missing profile now answers "Choose *Shared server* and name the server first" instead of throwing.
- **The report under Sync now read the wrapper, not the report.** The route answers `{ ok, sync }`; the row now receives `sync`, so it shows the counts, the stamp and the server's message instead of blank fields.

### Changed

- **The password field sits above the buttons that need it.** Reading the database section top to bottom, *Test connection* is now the last thing, not the first — it was asking for a secret the reader had not reached yet.
- **Save rides the bottom of the window.** The lone Save button under 1,800 px of fields is gone; a sticky bar shows *Unsaved changes* while the form differs from the saved settings, so a connection test followed by a walk away no longer loses the typing.
- **The Team database section follows the job.** On a machine with nothing configured it is first (that is why you opened Setup); once records are shared it moves to the end and the daily work leads.

## [0.1.0] — 2026-12-02

First public release.

A work hub for a systems integrator, as one entry in the DeepSeek Harness / AryaCode sidebar: a service call from the phone call to the finished report, and a project quote from a scope conversation to a Word draft. Records live in SQLite on the workstation and can be shared between workstations through the shop's own database — no cloud service, no tunnel, and the shop keeps working when the server does not.

- **Service calls.** Intake notes from the call, job details, a per-call timer whose categories follow the shop's billable rules on site, field notes, AI polish into the five report sections, then the service report as Word and PDF from a template you can edit.
- **Quotes.** Customer name and a project summary become a drafted quote in the register of the house examples — title, technology, licensing, scope, activities, both responsibility lists, assumptions and delivery prose — then filled into `Project Quote Template.docx`. No prices: the quote is internal work, the invoice is not.
- **Customers, contacts, documents and lists.** Every name typed on a record links to a customer row with its history; generated documents are listed on the record and open in the page; service types, quote types and time categories are rows you can add to, rename and delete.
- **Setup that tells the truth.** A dependency table with installed / missing / broken / outdated rows and the buttons that can actually fix them, a real settings form, and a team database (SQL Server or PostgreSQL on the LAN) with *Test connection*, the server's databases and schemas as choices, and **Sync now**.
- **Store-and-forward sync.** Each save goes to the local database first and travels to the shared one when it answers; last-writer-wins on `updated_at`, deletes as tombstones, documents stay on the machine that wrote them.
- Tests (`node --test`) drive the HTTP handlers and the sync engine with no Harness runtime and no database; the Word filler runs for real against the shipped templates. MIT licence.

Earlier builds were numbered 1.0.0–1.2.0 while this was a private tool; that numbering is kept below for the record, and the public line starts here at 0.1.0.

## [1.2.0] — 2026-12-02

### Added

- **Records travel between workstations through the shop's own database.** With *Shared server* mode and sync on, each save is written to this computer's `hub.sqlite` first and then exchanged with the server on the LAN — no tunnel and no cloud service, and the hub keeps working when the server is down. Conflicts settle last-writer-wins on `updated_at`; deletes travel as tombstones written by a trigger, so a delete made from any code path reaches every workstation; renaming a number retires the old one. `docs/sync.md` describes the model, the order of an exchange and what does not travel.
- **A team database can be configured.** *Shared server* mode points the hub at SQL Server or PostgreSQL on the LAN: server, port, database, user, schema and encryption, with a **Test connection** button that reports the server's version and edition and says which part failed. `lib/dbconn.js` shells out to `sqlcmd`/`psql`, so no database driver is installed and Windows authentication works. The password lives in the credential store (`/api/frommconnect.secret`), never in `settings.json` and never in a response.
- **The Setup tab is a real form now.** Fields are grouped into Documents, Model, Folders, Team database and Sync; provider and model are dropdowns fed by AryaCode's model service instead of free text; folder fields have a **Browse…** button that opens the Windows picker through the Host (`/api/frommconnect.browse`); numbers are bounded; the payment schedule and terms are text areas. The database section carries **Sync now** and a line saying what the last exchange did.
- **The database fields become choices once the server answers.** A successful **Test connection** also fetches what the server knows, and *Server*, *Database* and *Schema* switch from plain inputs to combo boxes: the SQL Server instances installed on this computer, every database the account can see, and the schemas inside the chosen one. They stay typeable, because a database that does not exist yet still has to be nameable and the shop server is usually on another machine. A wrong database name now says so and still fills the list, and **List databases** refills the choices without re-running the test. The instance list is read from the registry rather than `sqlcmd -L`, which broadcasts on the LAN and can stall.

### Changed

- **The page reads like a register, not a form.** A list row is now one line — the number in a monospace column, the customer, the facts, then the status and the actions — instead of the chip stacked above two icon buttons. Cards are white with a hairline border and a quiet shadow, the type scale is one step larger, inputs and buttons share a height, and the sidebar marks the current section with an olive rule taken from the mark.
- The top bar offers "New service call" and "New quote" only on the Overview; every list already has its own create button, so the header no longer repeats it.
- The call editor's first card is "Job details" instead of repeating "Service calls", and the service-dates hint is one short line.
- **The hub stores its records in SQLite instead of one JSON file per record**, with the same keys, newest-first lists and `updatedAt` stamps as before; the first start imports the records already in `data/` once, and the JSON files are left where they are. Lookups (service types, quote types, time categories) are stored per domain and are now shared, so two workstations can agree on them.

### Fixed

- **A SQL Server exchange carried whole records in a file, not on the command line.** `sqlcmd -Q` splits a JSON payload's quotes into separate arguments, so every push failed on Windows; statements now go through `-i <file>` with `-f 65001`, and `psql` through `-f`. `-y 0` (full width) is passed only for the single-cell JSON reads, because `sqlcmd` refuses it together with `-h` and `-W`.
- **Pulled rows were keyed the way the server spells them.** `parseRows` returned `updated_at`/`payload` while the applier read `updatedAt`, so every pulled row was rejected and a pull that "succeeded" moved no cursor. It now maps and parses the row, and normalises the `deleted` flag.
- **A sync cursor could drop its tie-breaker**, because `text(at, {max: 40})` cut the key off the end of `"<stamp>|<key>"`; cursors are stored with `max: 300` and a batch edited in the same millisecond is no longer re-sent forever.
- **The instance/key separator was a control character**, which `text()` turns into a space; lookups are keyed `domain|value` now, and a lookup key inside a statement no longer makes `sqlcmd` read it as an argument.
- The row actions were invisible until the pointer was over the row, which is why rename and delete looked missing.
- `.fc-row span{display:block}` also matched the right-hand cell, so the status chip and the two icon buttons stacked into a narrow column and every row grew to two lines.
- **Both Word templates now print in one typeface.** The service report template carried the newer Office theme (Aptos) while the quote template pins Calibri, so one pack produced two differently set documents; `scripts/brand_templates.py` sets Calibri in the theme and in `Normal` for both, without putting a font on a single run, so the text stays editable.
- **The templates carry the lockup**: the mark, the wordmark, the service lines and an olive rule in the header, `FrommConnect · Confidential` and live page numbers in the footer.

## [1.1.0] — 2026-12-02

The register grew up: one SQLite file instead of loose JSON records, and a page that answers the questions people actually ask of a job.

### Added

- **Intake section on a service call and a quote.** Who took the call, which day, priority, follow-up date and the raw intake notes from the phone call sit above the work itself, so the first conversation is not lost between a notebook and a ticket. A quote keeps who asked and what they said, apart from the polished scope, and none of it prints on the document.
- **Customers register.** Every name typed into a record links to a customer row (case-insensitive), with contacts, site history, and the records that mention it. The name typed on the record stays as printed; the link is what makes history possible. No customer is ever deleted, only archived, because a deleted customer would take the record history with it.
- **Editable lists.** Service types, quote types and time categories are rows, not constants: add, rename (existing records follow) and delete (refused while time entries still use the category). Time categories carry the SOP billable flag.
- **Documents on the record.** Every generated `.docx` and `.pdf` is listed where it belongs, opens in a viewer inside the page, and can be revealed in Explorer or forgotten from the list. Reports generated by v1.0.0 are adopted from the output folder on the first start after the upgrade, so an old record shows its files too.
- **Rename and delete from the list**, with the number kept as the stable key: `SC-2026-007` can become `SC-2026-031` without losing its notes, time or documents. Delete asks first and offers an Undo that puts the whole record back.
- **Overview page** with open calls, quotes in flight and the records touched this week.

### Changed

- **Storage moved to `<data>/hub.sqlite`** (`node:sqlite`, WAL). Money is integer cents; lists are child tables; `updated_at` is what the page sorts on. On first start a v1.0.0 `data/calls/*.json` and `data/quotes/*.json` folder is imported once and the JSON is moved to `data/legacy-json/` — the import is idempotent and never overwrites a record.
- **The page is a register, not a form.** Calls and quotes list in place with search and inline create; the editor opens over the list; saving is quiet and continuous (550 ms debounce) with a visible save state.
- `open-folder` only launches Explorer when the request asks for it (`launch: true`), so a stray POST from a stale tab cannot open windows.

### Fixed

- The timer's category dropdown was empty because the page passed the whole state object where `settings.timeCategories` was expected; categories now come from the `time_category` list and every entry carries its billable flag.
- A failed LibreOffice conversion used to lose the Word draft as well; the `.docx` is now registered before the conversion is attempted, so the draft survives a PDF failure.
- Service dates were stored comma-joined, which flattened the report header's "to" spacing; they round-trip as a list.
- Typing a note re-created every note id, which made inline editing churn; notes are appended and deleted by id now.
- The document list offered the PDF before the Word file that produced it, because the PDF is written half a second later; a group now sorts by its newest file and lists the `.docx` first.
- An empty date field could be filled in by the browser and saved as if someone had typed it; the form fields no longer accept autofill.
- Forgetting a document answered 403 because the output-folder check ran before the forget branch, and a missing `kind` reached the database as an `undefined` bind.

### Migration

Nothing to do. Start AryaCode as usual: the first open imports the old JSON records into the database and leaves them in `data/legacy-json/` as a backup, then links the report files already sitting in the output folder to their records. The database updates itself in place (schema 2 adds the quote intake columns), so no export and re-import is needed. Whether a file is picked up depends only on its name (`SC-2026-003-service-report.pdf` belongs to `SC-2026-003`), so a renamed record keeps its old files only under the old number.

## [1.0.0] — 2026-12-02

First internal release.

### Added

- **Service call workflow.** Records with customer, site, contact, service dates, service type, equipment and technician; autosaved field notes; a per-call start/stop timer whose categories and billable flags follow the ConnectOps SOP (travel, on-site labour, panel build, PLC/HMI programming and drawings billable; quoting and scope/discovery not). The timer stores only its start timestamp, so it survives a page reload and an AryaCode restart. Time exports to CSV with Date, Service call, Customer, Site, Technician, Category, Billable, Hours, Notes.
- **Note polish.** Rough notes become the five sections the report uses — Issue summary, Initial troubleshooting steps, Findings and engineering assessment, Corrective action taken, Recommendations / next steps. The result is editable before it becomes a document, and the prompt forbids inventing part numbers, addresses or dollar figures.
- **Service report generation.** `scripts/fc_docx.py` fills `templates/Service Report Template.docx` run by run so bold labels and line breaks survive; the Host's `officeToPdf` converts it to PDF. A PDF failure still returns the Word draft plus a warning rather than failing the job. Tracked time is deliberately absent — the template has no time field and none is invented.
- **Quote workflow.** Customer name plus a project summary becomes a drafted quote in the register of the house examples: title, technology, licensing, scope, solution paragraph, activities, both responsibility lists, assumptions and delivery prose. Payment schedule, terms and billing entity come from settings, never from the model, and the prompt forbids prices, rates and dollar amounts. `Project Quote Template.docx` is then filled, with bullet blocks cloned or removed to match what the reviewer wrote.
- **Setup tab with a dependency table.** `connection`, `llm`, `officeToPdf`, Python interpreter, `python-docx`, templates, folders and `git`, each with installed / missing / broken / outdated state and an install or re-detect button where the plugin can genuinely act. `python-docx` installs run pip against the probed interpreter; deleted templates are restored from the package; a folder that is not writable reports itself with no button, because only the user can fix permissions.
- **Settings form.** Technician, billing entity, report and quote prefixes, payment schedule, terms, provider/model pin, max tokens, Python path, and the template/data/output folders. Stored as plain JSON at `~/.dsh-frommconnect/settings.json`.
- **Python discovery that executes before it trusts.** Candidates are run with `-I` (and with `PYTHONHOME`/`PYTHONPATH` cleared) because a Python install can be present on `PATH` and still fail to start; presence is not health.
- Brand assets from the shared Connect branding (`branding/logo.svg`, `logo-mark.png`, `logo.png`) used for the sidebar icon, page header and README.
- Documentation: `README.md`, `docs/setup.md`, `docs/templates.md`, `docs/compatibility.md`, `docs/workflow-service-calls.md`, `docs/workflow-quotes.md`, `CONTRIBUTING.md`; internal-use `LICENSE.txt`.
- Tests (`node --test`): pure modules for ids, settings and the dependency table; the HTTP handlers driven through `createApi` with stubbed Host services and no Harness runtime; and the Word filler run for real against the shipped templates, skipping when no interpreter is available. `scripts/fc_docx.py selftest` fills both templates and reports every unresolved placeholder.
- CI: test matrix on Node 20/22/24 (windows-latest), a separate job that installs `python-docx` and runs the filler selftest, and a `npm pack --dry-run` packaging job.
