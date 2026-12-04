# FrommConnect Hub

**Current release: v0.4.1** (2026-12-04). A data-hygiene release with no behaviour change. [Release notes](https://github.com/KonnectSuite/dsh-arya-work-hub/releases/tag/v0.4.1) | [CHANGELOG](CHANGELOG.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) / AryaCode plugin that adds one left-sidebar entry — **FrommConnect** — opening an internal work hub with two workflows:

1. **Service calls** — log a call, track time against it, write rough field notes, polish them with AI into report prose, and produce a Word + PDF **service report** from `templates/Service Report Template.docx`.
2. **Quotes** — give a customer name and a project summary, let AI draft the wording in the house register, review every field, and produce a Word **quote draft** from `templates/Project Quote Template.docx`.

![FrommConnect mark](branding/logo.svg)

It deliberately does **not** talk to Salesforce or Infor M3. Pricing stays where it belongs; this plugin produces documents, not invoices.

## Why

Field notes get written on a ladder and typed up twice — once into the report, once into the timesheet. Quote wording gets retyped from the last job because the good phrasing lives in someone's Word file. Both are text problems, and both have the same fix: capture the raw thing once, let the model shape it, keep a human in the loop on every word before it leaves the building.

## Features

| Area | Behaviour |
| --- | --- |
| Sidebar | One entry (`FrommConnect`), one page with six sections: Overview · Service calls · Quotes · Customers · Lists · Setup. |
| Intake | On every call and every quote: who took it, the day, priority, follow-up date and the raw notes from the phone call — captured before the work, not after it. |
| Time | Start/stop timer per call; categories and billable flags follow the ConnectOps SOP (travel, on-site labour, panel build, PLC/HMI programming, drawings billable; quoting and scope/discovery not). A running timer survives a page reload or an AryaCode restart. |
| Notes | Free-form field notes, autosaved and appended as a log. **Polish notes** turns them into the five report sections (Issue summary, Initial troubleshooting steps, Findings and engineering assessment, Corrective action taken, Recommendations / next steps). |
| Service report | Writes `<id>-service-report.docx` and the matching PDF into the output folder, both listed on the record and openable in the page. Tracked time is internal — the template has no time or cost fields, and none are invented. |
| Quote draft | AI drafts title, technology, licensing, scope, activities, both responsibility lists, assumptions and delivery prose; you edit; then it fills the template, cloning or removing bullet paragraphs to match what you wrote. **No prices, rates or dollar amounts** — the optional pricing table is internal and never printed. |
| Customers | Every customer name typed on a record links to a register row with its CSD number, payment terms, a structured address (line 1, line 2, city, state, ZIP, country) and its contacts. Rename a customer and the printed names on its records follow; delete one and it is refused while a record still names it, with the record numbers, so nothing is orphaned. |
| Lists | Service types, quote types and time categories are editable rows, not constants. Renaming a category rewrites the records that use it; it is refused while time entries still point at it. |
| Setup | A dependency table with installed / missing / broken / outdated status and install buttons where the plugin can actually do the thing. Settings form for technician name, billing entity, prefixes, terms, folders, and the model to use. |
| Templates | Shipped in `templates/`, editable and replaceable by anyone with Word. The filler matches on labels and anchors, not on paragraph numbers. |

## Install

### From GitHub (the normal route for company machines)

1. AryaCode → **Plugins** → **Install from source** (or edit the profile manifest at `~/.aryacode/profiles/desktop/package.json`).
2. Use either spec form:

```
github:KonnectSuite/dsh-arya-work-hub
github:KonnectSuite/dsh-arya-work-hub#v0.4.1
```

The bare form follows `main` and needs a reinstall to change; the tagged form is what a shop floor should run, because "the version that worked yesterday" stays installable.

3. Make sure the package name is also listed in `dsh.profile.bundles` in that manifest — a dependency that is not in the bundle list is installed but never loaded. The plugin's id is `@aryacode/dsh-arya-work-hub`.
4. Restart AryaCode. The `FrommConnect` entry appears in the left sidebar.

A git install is a normal `pnpm` dependency of the profile: it needs `git` on the machine and access to GitHub. The Setup section reports git as a row so you can tell a git problem from a plugin problem.

### From a local checkout (development)

```powershell
git clone https://github.com/KonnectSuite/dsh-arya-work-hub.git
cd dsh-arya-work-hub
npm run check && npm test
```

Then point a profile row at the folder containing `package.json`.

## Requirements

| Need | Why | Provided by |
| --- | --- | --- |
| AryaCode / DeepSeek Harness 0.2.x | The Host this plugin runs inside | Company install |
| A configured model provider | Note polish and quote drafting | AryaCode settings |
| Python 3.10+ with `python-docx` | Filling the Word templates | AryaCode ships a runtime; Setup can install `python-docx` into it |
| LibreOffice Kit | DOCX → PDF | Bundled inside AryaCode — nothing to install |
| `git` | Only for installing from GitHub | Company install |

The Setup section lists all of these with what it found. If a row is red, the plugin can usually fix it from there.

## Using it

### Service call

1. **Service calls** → *New service call*. Fill customer, site, contact, date(s), service type, equipment.
2. Hit **Start timer** and pick the category. Stop it when you're done; add another if the day split across machines.
3. Write field notes the way you'd say them on the phone. They autosave.
4. **Polish notes**. The five sections appear below, editable — change any word.
5. **Create service report**. The output links appear; the file is also in your output folder (default `~/.dsh-frommconnect/output`).

> Placeholder: `docs/assets/service-call-editor.png` — captured on a clean profile, because a screenshot from a working machine carries that user's name in the technician field.

> Placeholder: `docs/assets/service-report-output.png` — the report draft and the two output files.

### Quote

1. **Quotes** → *New quote*. Customer, site, and the project summary in plain sentences: what's there now, what it should do, how many units.
2. **Draft with AI**. Every field becomes editable text.
3. Fix anything the model guessed, add or remove activity lines.
4. **Create quote document** → Word draft in the output folder.

> Placeholder: `docs/assets/quote-editor.png` — a drafted quote with its editable fields.

### Setup

The Setup section is the first thing to look at on a new machine. It shows each dependency, what it found, and the exact command an install would run.

> Placeholder: `docs/assets/setup-dependencies.png` — captured on a clean profile; the real one shows that machine's paths.

If you set **Python interpreter** deliberately and that interpreter cannot start, the row says `broken` and names both the path you set and the one being used instead. The plugin keeps working on a detected interpreter; it just refuses to hide the misconfiguration.

## Where things live

Default root is `~/.dsh-frommconnect` (Windows: `C:\Users\<you>\.dsh-frommconnect`):

```
settings.json      plugin settings
templates/         the two .docx templates, copied here on first run
data/hub.sqlite    customers, contacts, lists, calls, time, notes, quotes, documents
data/legacy-json/  v1.0.0 records, imported on first run and kept as a backup
output/            every generated .docx, .pdf and time CSV
```

Records live in one SQLite database (`node:sqlite`, WAL) so a record and its notes, time entries and documents commit together — the thing loose JSON files could not promise. The file opens with any SQLite client, and `data/legacy-json/` still holds the original JSON if you ever want to diff. Money in the pricing table is stored as integer cents; the database never holds a formatted price.

Nothing in `output/` is ever deleted by the plugin: a report or quote stays where it was written, and the record only holds a pointer to it. On the first start after an upgrade, files already in `output/` are matched to records by their names, so a v1.0.0 report shows up under its call again.

### Several workstations

Local mode is the default: one machine, one database, no server. Point Setup at a SQL Server or PostgreSQL on the LAN and each workstation keeps writing to its own `hub.sqlite` first, then exchanges records with that server when it answers — the shop keeps working when the server does not, and no tunnel or cloud service is involved. Conflicts resolve last-writer-wins, deletes travel as tombstones, and documents stay on the machine that generated them. [docs/sync.md](docs/sync.md) has the details.

## Documentation

- [docs/using-the-hub.md](docs/using-the-hub.md) - the day-to-day path: a service call end to end, a quote end to end, where the files go
- [docs/setup.md](docs/setup.md) — installing, dependencies, the install buttons, folders, model choice, the team database
- [docs/sync.md](docs/sync.md) — how records travel between workstations, conflicts, deletes, what does not travel
- [docs/templates.md](docs/templates.md) — editing or replacing the Word templates, what the filler matches on
- [docs/compatibility.md](docs/compatibility.md) — AryaCode / DSH versions, Node, Python, Windows notes
- [docs/workflow-service-calls.md](docs/workflow-service-calls.md) — the field process from arrival to signed report
- [docs/workflow-quotes.md](docs/workflow-quotes.md) — the quote process and what stays out of it

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| "No working Python interpreter" | Nothing runnable found, or the one found is older than 3.10 | Setup → Re-detect; or set a path in Settings → Python path |
| PDF missing, Word created | The Host's converter wasn't available | AryaCode update; the Word file is still valid — convert it by hand if you must ship now |
| "No model configured" | No provider, or the pinned provider was removed | AryaCode model settings, or clear the pinned provider/model in Setup |
| Report or quote has `[Square Brackets]` left | Someone changed a template label the filler looks for | [docs/templates.md](docs/templates.md); or Setup → Restore bundled templates |
| "This record changed in another tab" | Two windows open on the same record | Reload that record; nothing was overwritten |
| Sidebar entry missing | Package installed but not in the bundle list, or AryaCode not restarted | Add `@aryacode/dsh-arya-work-hub` to `dsh.profile.bundles`, restart |

## Development

```powershell
npm ci          # dev only; the plugin itself has no runtime dependencies
npm run check   # node --check on every module
npm test        # node --test; Python-backed tests skip when no interpreter is present
npm pack --dry-run
```

No build step, no TypeScript, no bundler. `index.js` is the Host half, `client.js` is the browser half, `lib/` is pure logic, `scripts/fc_docx.py` is the Word filler. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Distribution

No publish step is required — machines install from the git tag. To release: edit `CHANGELOG.md`, run `npm version patch|minor|major`, then `git push --follow-tags`. Pin company machines to a tag (`#v0.4.1`) so an update is a decision, not a surprise. `npm pack` also produces a `.tgz` for a machine that cannot reach the repository by git.

## Versioning

Semantic versioning. The public contract is: the plugin package name, the cordis row id (`frommconnect-hub`), the sidebar id (`frommconnect`), the settings keys, the template placeholder labels, and the record shapes served by the API. Breaking any of those is a major.

The repository is named for where this is going — a general work hub — while the package keeps its original name so installs already on a machine keep working. The FrommConnect wording in the interface is this instance's branding, not a requirement of the code: the customer, service-type and quote-type lists are data, and the document templates are files you can replace.

## Licence

MIT — see [LICENSE.txt](LICENSE.txt). Use it, change it, rebrand it. `docs/reference/` holds real customer documents and is git-ignored; only blank templates ship.
