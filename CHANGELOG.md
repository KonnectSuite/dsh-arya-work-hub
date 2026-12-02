# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow Semantic Versioning.

The public contract of this plugin is: the package name `@aryacode/dsh-arya-frommconnect-hub`, the cordis row id `frommconnect-hub`, the sidebar and main-panel id `frommconnect`, the settings keys in `lib/settings.js`, the template placeholder labels documented in `docs/templates.md`, the JSON record shapes under `data/`, and the HTTP routes under `/api/frommconnect.*`. Changing any of those is a major version.

## [Unreleased]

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
