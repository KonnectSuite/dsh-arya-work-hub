# Setup

Target: a technician's Windows machine with AryaCode already installed. Roughly five minutes, most of it clicking.

## 1. Install the plugin

AryaCode keeps its plugins in a profile at `~/.aryacode/profiles/desktop/`. The profile is a pnpm project: `package.json` lists dependencies, and `dsh.profile.bundles` lists which of those actually load.

**From GitHub** — Plugins → Install from source, then:

```
github:KonnectSuite/dsh-arya-frommconnect-hub#v1.0.0
```

Or by hand in `~/.aryacode/profiles/desktop/package.json`:

```json
{
  "dependencies": {
    "@aryacode/dsh-arya-frommconnect-hub": "github:KonnectSuite/dsh-arya-frommconnect-hub#v1.0.0"
  },
  "dsh": {
    "profile": {
      "bundles": ["@aryacode/dsh-arya-frommconnect-hub"]
    }
  }
}
```

Then run `pnpm install` in that folder (or let AryaCode do it) and restart. **Both halves matter**: a dependency that isn't in `bundles` gets installed and never loaded, which looks exactly like the plugin being broken.

**From a checkout** — useful when developing. Clone the repo, run `npm ci && npm test`, then add the absolute folder path as the dependency value instead of a git spec.

## 2. Open the Setup section

Sidebar → **FrommConnect** → **Setup** (the last section of the page). This is the screen that answers "is this machine ready?" without opening a terminal.

![Setup dependencies](assets/setup-dependencies.png)

| Row | What it means when it's not green | Can the plugin fix it? |
| --- | --- | --- |
| Route carrier (`connection`) | AryaCode is too old to expose plugin HTTP routes | No — update AryaCode |
| Model access (`llm`) | No provider configured, or the pinned provider was removed | Partly: *Test model* tells you which |
| PDF conversion (`officeToPdf`) | The bundled LibreOffice Kit isn't responding | No — update/restart AryaCode |
| Python interpreter | Nothing runnable found, or the found one is older than 3.10 | No — but *Re-detect* re-runs discovery |
| `python-docx` | The library that writes Word files | **Yes** — *Install* runs pip for you |
| Word templates | A template was deleted or moved | **Yes** — *Restore bundled templates* |
| Folders | Output folder read-only, or on a disconnected drive | No — permissions are yours |
| `git` | Only needed to install from GitHub | No |

A button appears only where the plugin can genuinely do the work. That's deliberate: a red row with no button is telling you the fix is outside the plugin, and a red row with a button is telling you it isn't.

### Installing python-docx from the GUI

Click **Install** on the `python-docx` row. The plugin runs, against the interpreter it just probed:

```
<interpreter> -I -m pip install --disable-pip-version-check --no-input --upgrade python-docx>=1.2,<2
```

The exact command is printed under the row before you click, so nobody is surprised about what was installed. It takes up to a few minutes. When it finishes the table re-probes itself.

### About the interpreter

Discovery order:

1. **Settings → Python path**, if set
2. `DSH_PYTHON`, if set in the environment
3. Every AryaCode runtime: `~/.aryacode/dsh-runtimes/*/dependencies/python/`
4. Bare `python` / `python3` on `PATH`

Each candidate is **actually executed** (`python -I -c "import sys; print(sys.version)"`) before it counts. That's not paranoia: a Python install can exist on `PATH` and still be unusable, because Windows resolves its standard library relative to the current working directory and a half-installed interpreter then dies with `ModuleNotFoundError: No module named 'encodings'`. Presence is not health. AryaCode's bundled runtime is normally the winner and already has what's needed.

## 3. Settings

Same tab, below the table. Everything here is a text field or a number — no YAML to hand-edit.

| Setting | Default | Notes |
| --- | --- | --- |
| Technician | `Kim Phung` | Printed as the technician when a call leaves that field blank |
| Billing entity | `FrommConnect` | The sentence at the bottom of every quote |
| Report prefix | `SC` | Report numbers become `SC-2026-008` |
| Quote prefix | `FC-Q` | Quote numbers become `FC-Q-2026-014` |
| Payment schedule | 50/50 kickoff/completion | Written verbatim into the quote |
| Terms | `Net 30 days from invoice date` | Written verbatim into the quote |
| Provider / model | empty | Empty means "use whatever model this chat is using". Pin a pair only if you want to force one. |
| Max tokens | 4096 | Bump for long quotes |
| Python path | empty | Leave empty to auto-detect |
| Template / Output / Data folders | under `~/.dsh-frommconnect` | Absolute paths, `~` accepted |

Payment terms and the billing entity come from **settings, never from the model** — a language model has no business deciding when an invoice is due.

Settings are saved to `~/.dsh-frommconnect/settings.json`. Changing folders takes effect after a page reload.

## 4. First run

On the first start the plugin creates its folders and copies the two templates out of the package into `~/.dsh-frommconnect/templates`. It never overwrites a template that already exists, so your edits are safe.

Create a service call, hit *Polish notes* on something short, then *Create service report*. If both the `.docx` and the `.pdf` appear in the output folder, everything is wired.
