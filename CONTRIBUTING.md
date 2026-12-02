# Contributing

Read this before changing anything. The rules here exist because of things that broke during the first build.

## Shape of the code

```
index.js            Host half: routes, handlers, services, registration
client.js           Browser half: sidebar entry, page, forms
lib/                Pure logic — ids, settings, dependency table, AI plumbing, docx bridge, probes
scripts/fc_docx.py  The Word filler (subcommands: outline, fill, selftest)
templates/          The two shipped .docx templates
test/               node --test suites
docs/               prose documentation; docs/reference/ is git-ignored customer material
```

No build step, no TypeScript, no bundler, and **no runtime npm dependencies**. `npm ci` installs nothing. Keep it that way: a real runtime dependency of a linked or git-installed bundle resolves against the profile workspace, not the plugin, and produces failures that are miserable to diagnose. The only packages a plugin of this shape may reference are ones the Host itself provides (`@deepseek-ai/cordis` for types, `@deepseek-ai/schemastery` for a config schema), declared as optional peer dependencies — and this plugin uses neither, because settings are plain JSON on purpose.

## Rules

1. **`lib/` stays free of `ctx`, I/O and clocks.** Anything that needs the filesystem takes an `fsImpl`; anything that needs a clock takes `now`. That's what makes the handler suite possible without a Harness runtime.
2. **The Host half exports `apply` and `inject` as named exports, and never a default export.** Cordis resolves the entry from the named `apply` and reads `inject` beside it. A module that *also* has `export default apply` makes cordis take the default value as the entry, so `inject` reads as absent and activation dies with `cannot get property "connection" without inject` — a log warning, no plugin in the sidebar, and a message that does not name the offending line. This cost a full install cycle to find.
3. **Host services are fetched lazily with `ctx.get(name, false)`** and every consumer handles their absence. A missing optional service must show as a red row in Setup, never as a page that fails to load.
4. **Every route declares `requestBody`.** The carrier reads it to decide how to admit the body; a route without it gets 400 before the handler runs — including GET routes. And methods are limited to `GET`/`HEAD`/`POST`, so mutations are POSTs. Don't "fix" this to be RESTful.
5. **Never overwrite state you didn't read.** Record saves carry `expectedUpdatedAt` and answer 409 on a mismatch, because the same call is routinely open in two windows.
6. **Status codes and messages are part of the contract.** If you change one, update the troubleshooting table in `README.md` in the same commit.
7. **The model never decides money.** Payment schedule, terms and billing entity come from settings. The quote prompt forbids prices, rates, hours and dollar amounts; keep it that way even if the model offers to help.
8. **A template must degrade visibly.** Unknown labels get reported in `warnings` and left as visible brackets. Do not add fuzzy matching that guesses a field, and do not swallow warnings because they look like noise — they're the only signal a user's edited template has drifted.
9. **The filler is invoked with `-I` from the scripts directory, and payloads go through a temp file, never argv.** Quote payloads are long and full of quotes and non-ASCII characters.
10. **Client factories stay side-effect free.** Everything at load time happens inside `apply(ctx)`, registered with `ctx.effect`, and every style is scoped under `.fc-`.
11. **UI copy lives in the `EN` dictionary** in `client.js` (the reference plugins do the same; loading a locale JSON from the client factory is not something to gamble on). Keys support `{placeholder}` interpolation via `t(key, values)`.
12. **Colour comes from theme tokens** (`var(--dsw-alias-*)`, with a hex fallback), never hardcoded, so the page follows light and dark themes.

## Tests

```powershell
npm run check    # node --check on every module — catches syntax only
npm test         # node --test
python scripts/fc_docx.py selftest
```

- Tests must not call a real model. Inject a fake `llm` whose `stream` is an async generator yielding `text-delta` chunks and a `finish`.
- `test/api.test.mjs` drives `createApi` with stubbed services and real temp folders — that's the suite that catches contract drift between the two halves.
- `test/docx.test.mjs` runs Python for real and **skips** rather than fails when no interpreter is present, but uses the same discovery the product uses, so it isn't skipping on a machine that could have run it.
- A regression test naming the bug in its title is worth more than a comment. Three of the bugs in v1.0.0 were only visible through tests: `Number('')` coercing a blank `maxTokens` to 0 (which then clamped to the minimum), a route returning an identifier that no longer existed (`node --check` cannot see that), and a payload passed to `--json` (inline string) when the script expected `--payload` (file path).

## Templates

Templates are user property, not build artifacts. Never add code that assumes paragraph indices, run counts or the exact wording inside a bracket. Match on the label before the bracket and on anchor lines. If you need a new field, add it as a labelled placeholder and document it in `docs/templates.md`.

## Documentation

- Docs use `docs/assets/` for images, which is git-ignored until someone captures one on a clean profile: a screenshot of a working machine carries that user's name in the technician field and their account paths in Setup. Add the image file with the same commit that references it — `test/docs.test.mjs` fails if a markdown file points at an asset that doesn't exist.
- Until a screenshot exists, write a blockquote placeholder naming the file, the exact UI state, and the markdown to use. Never ship a broken image reference.
- Screenshots: capture from a fresh session so nothing needs redacting, at 1:1 device pixel ratio, crop rather than resize.

## Customer data

`docs/reference/` is git-ignored and holds real customer documents. Nothing from it belongs in code, tests, fixtures or docs. Test fixtures use invented customers (`Example Automation`, `Springfield`) — keep it that way. Generated records under `~/.dsh-frommconnect/data` are on the user's disk and never in the repo.

## Commits and releases

Conventional Commits (`fix:`, `feat:`, `docs:`, `test:`, `chore:`). Write the *why* in the body; a diff already shows the what.

```powershell
# edit CHANGELOG.md under [Unreleased]
npm version patch      # or minor|major — bumps package.json and tags
git push --follow-tags
```

No publish step; machines install from the tag. Pin company installs to a tag so an update is a decision.
