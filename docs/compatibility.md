# Compatibility

## Tested configuration

| Component | Version this was built and verified against | Range declared |
| --- | --- | --- |
| AryaCode | 0.3.0-rc.2 (and 0.2.2.0, `0.2.2-alpha.3.AryaCode.0.1.6`) | `engines.dsh: ">=0.2.1 <0.4.0 || ^0.3.0-rc.2"` |
| Node.js (Host runtime + CI) | 20, 22, 24 in CI on `windows-latest` | `engines.node: ">=20"` |
| Python (bundled AryaCode runtime) | 3.12.14, pip 26.2.1 | 3.10 or newer required by the filler |
| `python-docx` | 1.2.0 | `>=1.2,<2` |
| Git | 2.54 (only for installing from GitHub) | any recent |
| OS | Windows 11 x64 | Windows primary; the code is not Windows-specific except paths and `windowsHide` |

The version ranges are declared in `package.json` under `engines`. AryaCode reads `engines.dsh`; Node warns on `engines.node`.

## What the plugin needs from the Host, and where it comes from

| Capability | Host service | Ships with AryaCode? |
| --- | --- | --- |
| HTTP routes for the UI (`connection.fetch.register`) | `connection` | Yes, since 0.2.x |
| Model calls (`llm.stream`, `llm.listProviders`, `llm.prepareCall`) | `llm` | Yes — but a *provider* must be configured by you |
| Model currently used in chat (`agentDefaultModel.currentSelection`) | `agentDefaultModel` | Yes |
| DOCX → PDF (`officeKit.convert`) | `officeKit` since AryaCode 0.3.0 (earlier hosts exposed it as `officeToPdf`), backed by `@deepseek-ai/libreoffice-kit` + `libreoffice-kit-win32-x64` | **Yes, bundled.** Nothing to install |
| Sidebar entry (`sidebar.panellist`), full page (`main`), locale | client slots | Yes |

The plugin declares **zero runtime npm dependencies**. `@deepseek-ai/cordis` types and `@deepseek-ai/schemastery` are the only packages a plugin of this shape might reference, and this one references neither: settings are plain JSON rather than a schemastery schema, deliberately — see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Host API details that shaped the design

Two constraints worth knowing if you're reading the source or filing an issue:

- **Route methods are `GET`, `HEAD`, `POST` only.** There is no `PUT`/`DELETE`/`PATCH`, so every mutation in this plugin is a `POST` — including deletes. Don't file a bug about non-idiomatic verbs; the carrier doesn't offer idiomatic verbs.
- **Every route must declare `requestBody`.** The carrier reads it to decide how to admit the body; a route without it is rejected with 400 before the handler runs. `GET` routes included. `index.js` sets `'buffered'` on all of them for that reason.

## Known limitations

- **Windows-first.** Paths use `path.join` and `~`/`%USERPROFILE%` expansion, and process launches set `windowsHide`, so Linux/macOS should work, but nothing has been tested there. The Python discovery list looks under `~/.aryacode/dsh-runtimes/*/dependencies/python/`, which is where AryaCode puts its runtime on every platform.
- **A broken interpreter on `PATH` is survivable but noisy.** Discovery runs each candidate; a candidate that exists but cannot start is reported as `broken` with the first line of its failure, and discovery moves on. This is what happens with a Python install whose standard library resolves to the wrong directory.
- **PDF conversion depends on AryaCode's LibreOffice Kit.** If it's unavailable the plugin still writes the `.docx` and reports the PDF step as a warning rather than failing the job. A draft you can open beats an error.
- **Tracked time never reaches a customer document.** Not a limitation to work around — the service report template has no time field and the plugin will not invent one. Time goes to the CSV export for internal use.
- **No Salesforce or Infor M3 integration**, by design. Quote documents carry scope, responsibilities, assumptions and payment terms; prices come from wherever you price things.

## Upgrading AryaCode

Nothing to do. On the next start the plugin re-probes Python, re-checks folders and templates, and the Setup section reflects the new state. If a future AryaCode removes or renames one of the services above, the affected row goes red with a clear message instead of the page failing to load — every Host service is fetched lazily with `ctx.get(name, false)`.

## Reporting an issue

Include, in this order: AryaCode version, the Setup section's dependency table (screenshot or copy), the exact action you took, and the message shown. If a document came out wrong, attach the generated `.docx` — it contains the warnings the filler produced. Customer records live in `~/.dsh-frommconnect/data/hub.sqlite`; copy the file and redact it before attaching. Nothing is transmitted automatically.
