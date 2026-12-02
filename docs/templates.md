# Templates

Two Word files do all the document formatting:

```
templates/Service Report Template.docx
templates/Project Quote Template.docx
```

They ship inside the plugin, get copied to `~/.dsh-frommconnect/templates` on first run, and are yours to edit from there. Nothing about them is compiled, hashed or version-pinned.

## How to edit

Open the copy in `~/.dsh-frommconnect/templates` in Word and change it: company letterhead, logo, fonts, spacing, extra sections, whatever. Save. The next document uses it. **Do not** edit the ones inside the installed package — an update replaces those.

If you break a template beyond repair, Setup → **Restore bundled templates** puts the originals back. It only creates files that are missing; it will not overwrite the one you're working on.

## What the filler matches on

The filler (`scripts/fc_docx.py`) does not know paragraph numbers and does not care about them. It finds things by the text you can read:

| Pattern in the template | How it is found | Example |
| --- | --- | --- |
| `Customer: [Customer Name]` | The **label** before the bracket, lowercased with punctuation stripped → field `customer` | Works whether the bracketed hint says `[Customer Name]`, `[client]` or nothing at all |
| A bracket with no label | The bracket text itself | `[DASHBOARD/PROJECT NAME]` → field `title` |
| A section heading followed by a prompt paragraph | The heading, matched on several spellings | `Findings and Engineering Assessment` → `findings` |
| A run of bullet placeholders under an anchor | The anchor line, then every `List Bullet` after it | `…will perform the following activities:` + 8 bullets |
| Line breaks inside one paragraph | Preserved | The report header is one paragraph with five lines |

Practical consequences:

- **Keep the label, change the hint.** `Customer: [whoever we're billing]` still fills. Deleting the word `Customer:` breaks it.
- **Bullet blocks resize.** The quote template ships eight activity bullets. If you write eleven activities, three bullets are cloned from the first one (formatting and all). If you write four, the rest are removed. Same for both responsibility lists and assumptions.
- **A bullet must use the `List Bullet` style.** Pasting in a different style means the filler won't see it as part of the block.
- **Rewriting a prompt paragraph into real prose is fine.** The filler appends to text it can't find rather than destroying it, so a hand-written section survives.
- **Bold runs survive.** In the report header the labels are bold and the values aren't; replacement happens run by run so that formatting is kept.

## When something doesn't fill

Generated documents are checked for leftover `[Square Brackets]`. If a document comes out with one, the Setup tab and the document list show a warning naming what wasn't matched. That is the intended failure mode: **a visible gap beats a silent guess.**

Typical causes:

- the label was deleted, not just the bracketed text
- the bullet style changed
- the section heading was renamed to something the filler doesn't recognise — in which case rename it back, or add your wording as a new paragraph under a heading it does know

One bracket is expected to survive on purpose: **`[Figure: Insert relevant screenshot or diagram here]`** in the quote template. Only an engineer can pick that picture, so the plugin leaves it in place and the warning names it.

## What is deliberately not in the templates

- **No time, hours or rates on the service report.** The template has no such field and the plugin will not add one. Tracked time stays internal and goes to the CSV export.
- **No pricing table on the quote.** Neither the template nor any of the example quotes has one; prices come from Salesforce / Infor M3 and stay there. The quote document is the scope and responsibilities text, which is exactly what those systems don't produce well.

## Testing a template change

From the repo root:

```powershell
python scripts/fc_docx.py selftest
```

It fills both templates with fixture payloads into a temp folder and reports, as JSON, every placeholder left unresolved and every field it couldn't place. Empty lists mean your template is compatible. This is also what CI runs.

To see how the filler reads any template, including one you replaced:

```powershell
python scripts/fc_docx.py outline --template "C:\path\to\Any Template.docx"
```

That's the same outline the model is shown when drafting a quote, which is why the plugin keeps working across different template files.
