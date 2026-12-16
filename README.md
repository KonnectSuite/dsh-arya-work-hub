# FrommConnect Hub

[![Version](https://img.shields.io/badge/version-0.4.2-informational.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.txt)
![DSH 0.3.0-rc.2](https://img.shields.io/badge/DSH-0.3.0--rc.2-6b4fbb.svg)

A DeepSeek Harness / AryaCode plugin that adds one left-sidebar entry - **FrommConnect** - opening
an internal work hub for a systems integrator. It is `@aryacode/dsh-arya-work-hub`; the name
"FrommConnect Hub" is the product name shown on its card.

## What it does

Two workflows in one sidebar page:

1. **Service calls.** Log a call, track time against it, write rough field notes, polish them
   with AI into report prose, and produce a Word + PDF **service report** from
   `templates/Service Report Template.docx`.
2. **Quotes.** Give a customer name and a project summary, let AI draft the wording in the house
   register, review every field, and produce a Word **quote draft** from
   `templates/Project Quote Template.docx`.

Also included:

- **Setup tab.** Shows dependency diagnostics (route carrier, model access, PDF converter,
  Python, `python-docx`, templates, folders, optional `psql` and git) and fixes what it can:
  installs `python-docx`, restores bundled templates, and downloads the PostgreSQL client.
- **Local first, shareable.** Records are written to the local store first; a shop PostgreSQL
  database can be configured to share them between workstations.
- **Deliberately no ERP integration.** It does not talk to Salesforce or Infor M3 and produces
  documents, not invoices.

## Screenshots

> **Screenshot needed.** No real capture of this plugin inside AryaCode is tracked in this
> repository yet, so none is shown here. Before the next release, add actual captures of: the
> **FrommConnect** entry in the left sidebar with the hub open; a **service call** record showing
> the polished notes and the report controls; and the **quote draft** form. Do not reference a
> file that does not exist.

![FrommConnect brand mark](branding/logo.svg)

## Requirements

| Component | Requirement |
| --- | --- |
| Host | DSH / AryaCode `>=0.2.1 <0.4.0 \|\| ^0.3.0-rc.2` (verified on AryaCode 0.3.0-rc.2 and 0.2.2.0) |
| Node.js | `>=22.5` |
| Python | 3.10 or newer (the bundled AryaCode runtime provides 3.12) |
| `python-docx` | `>=1.2,<2` - the Setup tab can install it with pip |
| PDF conversion | the Host's LibreOffice Kit: `officeKit` on AryaCode 0.3.0+, or `officeToPdf` on earlier hosts |
| Shared database (optional) | PostgreSQL and its `psql` client; the Setup tab can download the client |

## Install into DSH / AryaCode

### From the Arya plugin index (Discover)

1. Open **Plugins -> Discover**.
2. Choose **Add index source** (or the index menu -> **Manage index sources...**) and add:

   ```text
   https://cdn.jsdelivr.net/gh/KonnectSuite/arya-plugin-index@main/index.json
   ```

3. Find **FrommConnect Hub**, open its page and press **Install**.

### From Plugin Manager (Git)

1. Open **Plugins -> Installed** and install a plugin from a Git spec.
2. Enter `github:KonnectSuite/dsh-arya-work-hub` (default branch) or pin a release tag:
   `github:KonnectSuite/dsh-arya-work-hub#v0.4.2`.
3. Confirm the install and restart AryaCode if the Plugins page asks.

### Not from npm

AryaCode plugins are distributed from GitHub and the plugin index above. This plugin is **no
longer installed from npm**; the registry copy may be missing or older.

## Usage

Open **FrommConnect** in the left sidebar.

- **Service call:** create the call, start/stop the timer or enter hours by hand, type rough
  notes, run **AI polish** to turn them into report prose, then generate the report. The Word
  draft is always written; a PDF is added when the Host converter succeeds.
- **Quote:** enter the customer and project summary, let AI draft the wording, review every
  field, then generate the Word quote draft from the template.
- **Setup:** the last section of the page. It lists every dependency as ok / missing / broken
  and offers the one-press fixes.

Detailed guides: [docs/using-the-hub.md](docs/using-the-hub.md),
[docs/workflow-service-calls.md](docs/workflow-service-calls.md),
[docs/workflow-quotes.md](docs/workflow-quotes.md),

## Configuration

- Plugin settings are edited in the **Setup** tab and stored by the plugin.
- Local data lives under `%USERPROFILE%\.dsh-frommconnect`: `data` (records and `hub.sqlite`),
  `templates` (the two Word templates), `output` (generated documents) and `tools` (downloaded
  `psql`).
- The shared PostgreSQL database, sync and multi-workstation setup are described in
  [docs/setup.md](docs/setup.md) and [docs/sync.md](docs/sync.md).
- Host compatibility notes: [docs/compatibility.md](docs/compatibility.md).
- No environment variable is required.

## Development

```powershell
npm test           # node --test: 232 tests (231 pass, 1 skipped)
npm run check      # syntax checks + data guard
npm run guard:live # optional live-data guard
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md). The Unreleased entry on this branch adds AryaCode 0.3.0-rc.2
support: `engines.dsh` widens to `>=0.2.1 <0.4.0 || ^0.3.0-rc.2`, and PDF conversion now uses
the 0.3.0 `officeKit` service (falling back to `officeToPdf` on older hosts).

## License

[MIT](LICENSE.txt).

## Credits

FrommConnect. Plugin by KonnectSuite.
