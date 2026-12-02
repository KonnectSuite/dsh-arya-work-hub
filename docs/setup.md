# Setup

Target: a technician's Windows machine with AryaCode already installed. Roughly five minutes, most of it clicking.

## 1. Install the plugin

AryaCode keeps its plugins in a profile at `~/.aryacode/profiles/desktop/`. The profile is a pnpm project: `package.json` lists dependencies, and `dsh.profile.bundles` lists which of those actually load.

**From GitHub** — Plugins → Install from source, then:

```
github:KonnectSuite/dsh-arya-work-hub#v0.1.0
```

Or by hand in `~/.aryacode/profiles/desktop/package.json`:

```json
{
  "dependencies": {
    "@aryacode/dsh-arya-work-hub": "github:KonnectSuite/dsh-arya-work-hub#v0.1.0"
  },
  "dsh": {
    "profile": {
      "bundles": ["@aryacode/dsh-arya-work-hub"]
    }
  }
}
```

Then run `pnpm install` in that folder (or let AryaCode do it) and restart. **Both halves matter**: a dependency that isn't in `bundles` gets installed and never loaded, which looks exactly like the plugin being broken.

**From a checkout** — useful when developing. Clone the repo, run `npm ci && npm test`, then add the absolute folder path as the dependency value instead of a git spec.

## 2. Open the Setup section

Sidebar → **FrommConnect** → **Setup** (the last section of the page). This is the screen that answers "is this machine ready?" without opening a terminal.

> Placeholder: `assets/setup-dependencies.png` — capture on a clean profile; a real one shows that machine's Python path and folders.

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

Same tab, below the table. The fields are grouped the way the work is: **Documents**, **Model**, **Folders**, **Team database**, **Sync**.

| Setting | Default | Notes |
| --- | --- | --- |
| Technician | `Kim Phung` | Printed as the technician when a call leaves that field blank |
| Billing entity | `FrommConnect` | The sentence at the bottom of every quote |
| Report prefix | `SC` | Report numbers become `SC-2026-008` |
| Quote prefix | `FC-Q` | Quote numbers become `FC-Q-2026-014` |
| Payment schedule | 50/50 kickoff/completion | Written verbatim into the quote |
| Terms | `Net 30 days from invoice date` | Written verbatim into the quote |
| Provider / model | empty | Both are dropdowns fed by AryaCode's model service. Empty means "use whatever model this chat is using" — pin a pair only to force one. |
| Max tokens | 4096 | Bump for long quotes |
| Template / Output / Data folders | under `~/.dsh-frommconnect` | Absolute paths, `~` accepted. **Browse…** opens the Windows folder picker. |
| Python path | empty | Leave empty to auto-detect. Typed only, because a chooser cannot point at a file |

Payment terms and the billing entity come from **settings, never from the model** — a language model has no business deciding when an invoice is due.

Settings are saved to `~/.dsh-frommconnect/settings.json`. Changing folders takes effect after a page reload.

### The team database

Out of the box every machine keeps its own `hub.sqlite` under its own `~/.dsh-frommconnect/data`. That always works, and it is what you get if you never touch this section.

To share one list, set **Where records live** to *Shared server*, then:

1. **Server type** — SQL Server or PostgreSQL.
2. **Server** — for SQL Server, `SHOP-SQL` or `SHOP-SQL\SQLEXPRESS` exactly as it appears in SQL Server Management Studio. For PostgreSQL, the host name.
3. **Database** — the one database every workstation points at. Create it once, on the server.
4. **User name** — leave it blank to sign in as the Windows account (SQL Server only, and the normal case on a domain).
5. **Password** — only when a user name is set. It goes to this computer's credential store, never into `settings.json`, and it is never sent back to the page.
6. **Test connection** — proves the whole path and says what is on the other end (version and edition). **List databases** shows what that account can see.

The test runs against what is on screen, so you can try a server before saving it.

Two things worth knowing:

- **Encryption** defaults to *Yes*. Turn it off only for a server on your own LAN with a self-signed certificate; that is what the *No* option is for, and the row under the button says so when it is the problem.
- **No drivers are installed.** The plugin calls `sqlcmd` or `psql`, which are already on a machine that administers that database. If the tool is missing the test says so instead of failing quietly.

### PostgreSQL on another machine

The plugin needs `psql` on **each workstation** — it is the program that talks to the server. Windows has no package manager that reliably has it. The Setup tab can fetch it for you:

1. Switch **Where records live** to *Shared server*. If `psql` is absent, the **Database client (psql or sqlcmd)** row turns red and offers **Install psql**.
2. Press it. It downloads the official `postgresql-17.x-windows-x64-binaries.zip` from enterprisedb.com (about 370 MB, no administrator rights), unpacks `bin` and `lib` into `%USERPROFILE%\.dsh-frommconnect\tools\psql\`, and proves the new client starts before replacing anything. The row shows the percentage while it runs; a failed attempt says why and leaves the button there for a retry.
3. The row turns green when `psql --version` answers — usually without a restart, because the dependency table re-probes on every refresh.

Doing it by hand works too: download the zip, unzip it, and copy `pgsql\bin` and `pgsql\lib` into the same `…\tools\psql\` folder. Either way you end up with `…\tools\psql\bin\psql.exe`. The Setup tab looks beside the data folder first, then at **Database client** under *Folders*, then on `PATH`, and the dependency table says which of those answered.

SQL Server's `sqlcmd` is **not** fetched this way: it comes with the SQL Server command-line tools, so the row names it and stops. Only the PostgreSQL client is a plain download.

Where the server is in your Tailscale network, use its `100.x` address in **Server**; wherever it is on the shop Wi-Fi, use the `10.x` or `192.168.x` address. Port blank means 5432. The server must allow that address in `pg_hba.conf` and its firewall — the two things that produce "connection timed out" when everything else is right.

With a password-protected server (the normal case), type the password in the **Password** field before *Test connection*; nothing can be guessed. *Remember password* stores it in this computer's credential store for the sync timer, which cannot type.

**This section configures the connection; the exchange is described in [sync.md](sync.md).** In *Shared server* mode with sync on, every record is still written to this computer's `hub.sqlite` first, and the hub exchanges records with the server when it answers. Turn sync off, or leave the mode at *Local*, and nothing leaves this machine. The value of the test is that the connection is proven before any work depends on it.

**After a successful test the fields become choices.** *Server* offers the SQL Server instances installed on this computer, *Database* offers everything the account can see, and *Schema* offers the schemas inside the chosen database. They stay typeable on purpose: a database you have not created yet still has to be nameable, and the shop server is usually on another machine. If the database name is wrong, the test says so and still fills the database list, so the fix is one pick away. *List databases* re-reads the same lists without changing the test result.

## 4. First run

On the first start the plugin creates its folders and copies the two templates out of the package into `~/.dsh-frommconnect/templates`. It never overwrites a template that already exists, so your edits are safe.

Create a service call, hit *Polish notes* on something short, then *Create service report*. If both the `.docx` and the `.pdf` appear in the output folder, everything is wired.
