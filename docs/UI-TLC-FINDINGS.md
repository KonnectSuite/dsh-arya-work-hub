# UI TLC + QoL pass — findings log (working document)

## Read this first (handoff)

**Do not test against your own hub.** `createApi` falls back to `os.homedir()`
(`index.js:173`) and `DEFAULT_ROOT` is `~/.dsh-frommconnect`
(`lib/settings.js:23`), with no env override — so a dev instance writes into the
same folder as the installed one (real records live there: `hub.sqlite`,
SC-2026-001/003, FC-Q-2026-001). Sandbox it by overriding the home for the dev
process only:

```powershell
# checkout: C:\Users\KNPhu\AryaCode\KonnectSuite\AryaCode  (launcher: AryaCode-dev.bat)
$sandbox = "$env:LOCALAPPDATA\AryaCode-dev\fc-home"
$env:USERPROFILE = $env:HOME = $sandbox          # moves ~/.dsh-frommconnect under it
$env:DSH_HOME = $env:ARYACODE_HOME = "$env:LOCALAPPDATA\AryaCode-dev\home"
Set-Location "C:\Users\KNPhu\AryaCode\KonnectSuite\AryaCode"
pnpm run start:web        # prints http://127.0.0.1:<port>/?token=...
```

The plugin is already linked into that dev home's **web** profile
(`%LOCALAPPDATA%\AryaCode-dev\home\profiles\web\package.json` →
`"@aryacode/dsh-arya-work-hub": "link:C:/Users/KNPhu/Desktop/myWorkspaces/dsh-arya-frommconnect"`),
so edits to `client.js`/`index.js` are live on reload — no build step. Set
Setup → "Python interpreter" to
`C:\Users\KNPhu\.aryacode\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`
(Python 3.12.14, python-docx 1.2.0) or the report/quote routes answer
`503 no_python`.

**Suggested fix order** (impact ÷ risk): H1 → F18 → H2/H3/H4 → H5 → F5/F6/F20 →
F1/F2/F3/F4 → F8/F10/F11/F12 → F15/F16/F17 → remaining H leads. H1, H3 and H4 are
one-to-two-line fixes with documented intent already in the repo.

Audited in the Dev AryaCode web host (`start:web`, profile `web` under
`%LOCALAPPDATA%\AryaCode-dev\home`), data root sandboxed to
`%LOCALAPPDATA%\AryaCode-dev\fc-home\.dsh-frommconnect` so no production record
was touched. Viewport 1264×625.

Status legend: **F** = confirmed in the running app, **C** = code read only,
**P** = proposed fix. Items marked ~~struck~~ were probes that turned out to be
my measurement error, not product defects — kept so nobody re-litigates them.

## Overview (home)

- **F1 — subtitle rendered twice.** `client.js:2469` puts `t('page.subtitle')`
  ("Field service and quoting, one hub") in the header and HomeView renders the
  same string again as the page lede under "Overview". P: drop the home lede.
- **F2 — first-run page has no call to action.** Zero records → four zeroed tiles
  + two empty cards; only escape is the header buttons. P: primary "New service
  call" + ghost "New quote" inside the empty "Recently touched" card.
- **F3 — empty-card widths unbalanced.** Measured 278px / 418px in a 984px page;
  ~300px dead on the right, tall blank below. P: share the row evenly.
- **F4 — stat tiles' accessible names are the number**, e.g.
  "0m Hours logged (all time)". P: `aria-label` like "Hours logged, all time".

## Service calls — list

- **F5 — header "New service call" / "New quote" only switch tabs**
  (`open('calls')` / `open('quotes')`, client.js:2472–2473); the label promises
  creation, and the list view then repeats the same label on a button that *does*
  create. P: make the header button open the create form.
- **F6 — rows are `role="button"` divs, not `<button>`s.** A
  `querySelectorAll('button')` scan misses them; Rename/Delete are real buttons
  nested inside the role=button row (invalid nesting, and a click on the row
  fires when you meant the nested action).

## Service call editor

- ~~F7 — no save affordance~~ **PROBE ERROR, works as designed.** Verified:
  typing into Site shows `.fc-title .fc-status` = "Unsaved changes" then "Saved"
  within 400ms (`SaveState`, client.js:898–906). A freshly opened record shows
  nothing because status is idle. Real (small) gap: an *idle* record gives no
  hint that editing autosaves. P: show "Saved" once a record has been persisted,
  or a one-line hint in the save area.
- **C8 — field-note composer textarea has no width.** Measured 144×57 with
  `resize:both` and **no class** (parent classless), inside a 680px card, while
  every other textarea in the view is `.fc-field.wide` at 680px. P: same wide
  treatment.
- **F10 — placeholder convention differs between selects in one row:** Priority
  shows "—" while Status shows "Open". P: one convention.
- **F11 — time table shows the raw category slug**: entry renders `travel` where
  the dropdown label is `Travel`. P: render the label.
- **F12 — time table START column shows date only** ("Dec 03, 2026") for a 3m
  entry, so several same-day entries are indistinguishable. P: date + time.
- **C13 — disabled buttons give no reason** ("Polish with AI" until notes exist).
  P: tooltip/hint.
- **F14 — report needs no extra feedback gap**: verified busy state *does* exist
  ("Building the PDF…") and success toast lists both files; failure 503 does toast.
  Remaining nit: template labels left unfilled ([Insert Date(s)],
  [Insert Contact Name], the three unused polished sections) are **not** reported
  as warnings, so the user only discovers them by opening the Word file. The API
  returns `warnings` (index.js:882) and the client renders them
  (client.js:1353) — the filler just never counts an empty known field as a
  warning. P: have the filler warn on known-but-empty fields, or show a
  "needs filling" hint listing them.

## Timer / notes

- Timer verified end to end: Start → live clock, Stop → entry persisted
  (`travel / Billable / Dec 03, 2026 / 3m`), Total updates.
- Note add verified: row appears with "just now", Delete note present, Add note
  disabled while empty, Polish enabled once a note exists.

## Report generation

- Works end to end once Python is pointed correctly: DOCX 31.3 KB + PDF 88.9 KB
  in the output folder; `Technician: Kim Phung` correctly falls back to
  `settings.technician` (index.js:849) — so the blank record field is by design.
- Failure path verified: with no interpreter the route returns
  `503 {"error":"No working Python interpreter was found. Open Setup to see what
  was tried.","code":"no_python"}` and the UI toasts it.

## Setup

- **F15 — save bar shows "Save" enabled on a pristine form** (no dirty state, no
  state text), then reads "Unsaved changes  Save" once edited. P: disable Save
  while clean.
- **F16 — group order does not follow `SETTING_GROUPS`.** lib/settings.js:230
  declares [documents, ai, paths, database, sync]; the page renders database,
  sync, documents, ai, paths — so the most advanced section (shared team
  database) is the first thing a fresh install sees. P: honour the declared order.
- **F17 — saving settings is silent** (no toast; only the bar losing "dirty"
  signals success). P: success toast, matching the report flow.
- Diagnostics themselves are excellent and actionable ("No interpreter could be
  started. Tried: python (broken). Install Python 3.10+ or point "Python
  interpreter" at a working one."), and they refresh automatically after save.

## Quotes

- **F18 — "Draft with AI" never works from the New quote form.** With Customer and
  Project summary filled, the click produced exactly one toast and no record:
  title `The model did not answer`, description `A quote id is required.`
  (`hasQuote: false` after 30s). The create-with-draft path reaches
  `api/frommconnect.quote.generate` without an id, so the AI draft is dead on the
  only screen that offers it. **This is the worst functional defect found.**
- **F19 — quote create form layout is ad-hoc:** Customer input is ~220px in a
  full-width card (not in the `.fc-fields` grid used elsewhere), no placeholder,
  while the summary textarea is 680px. Customer does use the `fc-cust2` datalist
  (client.js:1477,1480) so autocomplete works.
- **F20 — rows activate on Enter only.** `role="button" tabIndex={0}` with
  `onKeyDown: event => { if (event.key === 'Enter') ... }` (client.js:1493–1495) —
  Space is the documented activation key for `role="button"` and does nothing.

## Host half — audit findings I verified with my own eyes

Baseline: `npm run check` clean; `node --test` → **166 tests, 166 pass, 0 fail** —
so every defect below survives a green suite.

- **H1 (data loss) `lib/db.js:302` and `:306` write the lookup tombstone key with
  `char(31)` while `lookupKey`/`splitLookupKey` use a pipe.** Trigger reads
  `VALUES ('lookups', OLD.domain || char(31) || OLD.value, ...)`; `splitLookupKey`
  does `indexOf('|')` → `{domain:''}` → `DOMAINS.includes('')` false →
  `syncApply` returns false → **a deleted list entry resurrects on every other
  workstation forever**, and `lib/sync.js:228` moves the pull cursor past it. The
  file's own comment at `lib/db.js:46-52` states the separator must be a pipe.
  Fix: `OLD.domain || '|' || OLD.value` in both triggers.
- **H2 `index.js:1544` registers `fetch: entry.fetch`** — the raw handler — so the
  only top-level try/catch (`index.js:1457-1461`, test façade) never runs in the
  Host; any throw escapes to the carrier as a bare 500. Fix:
  `fetch: (request) => api.invoke(pathName, request)`.
- **H3 `lib/docx.js:50` omits `-I`** (`run(python, [SCRIPT, ...args], …)`) while
  the module header at `lib/docx.js:6-8` promises isolated mode and only deletes
  PYTHONHOME/PYTHONPATH (`:28-29`). `lib/probe.js` gets it right. Fix:
  `[ '-I', SCRIPT, ...args ]`.
- **H4 README troubleshooting table lies twice** (`README.md:136`, `:138`):
  `:138` quotes **"No model configured"** — never emitted; the code says
  `'No model selected. Pick a chat model, or set provider and model in Setup.'`
  at `index.js:778`, `:940`, `:1283` (409, `code:'no_model'`). `:136` tells the
  user "Settings → Python path"; the field is labelled **"Python interpreter"**.
  `docs/workflow-service-calls.md:63` repeats the stale string.
- **H5 `expectedUpdatedAt` is sent nowhere.** grep in `client.js` for `expected`
  → zero matches, so the one guarded route (`index.js:275-276`) is unguarded in
  practice and `README.md:140` documents behaviour that cannot occur. Worst
  unguarded writers: `index.js:761` (timer stop = full-column `saveCall` upsert, so
  a running timer on window A silently erases window B's edits) and `index.js:975`
  (quote save after a multi-second model call).
- **H6 `kindDir` throws `TypeError: unknown record kind: …`** (`lib/db.js:91-95`)
  uncaught at `index.js:236,246,258,295,721` and `:305` (outside its try) → raw 500
  for `?kind=bogus`.
- **H7 Postgres server counts are invalid SQL:** `lib/sync.js:255` emits
  `WHERE deleted = 0` against a `BOOLEAN` column (`:66`) → the whole UNION fails →
  `catch { return null }` at `:267` hides it, so the "On the server:" report is
  silently blank on Postgres.
- **H8 Changing `dataDir` in Setup does not reopen the database** — `dbCache`
  (`index.js:207-232`) is never cleared by `handleSettings` (`:603-614`, clears
  only `pythonCache`), so every route keeps reading the old `hub.sqlite`.
- Also from the audit (not yet personally verified, treat as leads): pull
  watermark advances past refused rows (`lib/sync.js:220-228`); duplicate
  customers never reconciled (`lib/db.js:1504-1506`); lookups lack the
  newest-wins guard customers/contacts have (`lib/db.js:1487-1493`);
  `index.js:273-283` re-throws non-conflict errors; `index.js:1231` leaks raw
  Python/psql messages into Setup; `problems: []` is hardcoded yet pinned by
  `test/api.test.mjs:161`; `TIME_CATEGORIES`/`runScript` are unused.
