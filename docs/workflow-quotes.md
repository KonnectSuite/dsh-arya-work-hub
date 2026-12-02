# Quotes, end to end

Who it's for: whoever writes scope text before anyone writes a number. This produces the **document** — scope, activities, responsibilities, assumptions, delivery, terms. It does not produce a price.

## The workflow

1. Sidebar → **FrommConnect** → **Quotes** → *New quote*.
2. **Intake** first, while the request is still fresh: who asked, the day it came in, and what they actually said — "the operator screens on the packaging line are failing one at a time and the spare supply is gone; wants numbers before the January budget review". This stays separate from the polished scope on purpose; it is the evidence for what was asked, and it never prints on the quote.
3. Customer, site, and **project summary** — one or two sentences in an engineer's words: what's there now, what it should do, how many units or nodes. "Six legacy HMI dashboards on line 3, the screens are end-of-life and the spare supply is gone; want View SE with the same faceplate structure."
4. **Draft with AI.** The plugin reads the template's own structure first, so the draft matches whatever template is installed, then fills:
   - title, technology, licensing, one-line scope
   - the solution description paragraph
   - the scope-of-work prose sentence in the template's exact form
   - activities, FrommConnect responsibilities, customer responsibilities, assumptions
   - remote and on-site delivery prose
5. **Edit everything.** Each field is a text box; each list is one item per line. Add or remove activity lines freely — the bullet block in Word resizes to match.
6. **Create quote document** → `FC-Q-2026-014-<customer>-quote.docx` in your output folder, listed under **Documents** on the quote and openable in the page.

## What the draft is written to sound like

The prompt encodes the register from the example quotes in the house:

- one sentence per bullet, verb-first, no marketing
- counts spelled out the way the examples do it: "three (3)", "seven (7) 1794-ASB FlexIO serial adapters to 1794-AENTR EtherNet/IP adapters"
- the scope-of-work sentence keeps the template's shape: *"<Customer> has requested FrommConnect provide a proposal for a <platform> <system> to <goal>. This <application> will provide <benefit>."*
- past-tense-neutral engineering voice; no "we're excited to"

It also has hard prohibitions, and they are not style preferences:

- **No prices, rates, hourly figures or dollar amounts.** The model is told never to write one, and payment schedule and terms come from **your settings**, not from the model.
- No invented part numbers, quantities, addresses or controller models. If a detail matters and wasn't in the summary, it's left vague rather than fabricated — and you'll see the vagueness, which is the point.

## Why the number isn't here

Quoting lives in Salesforce; pricing lives in Infor M3. Neither integration is in place, and neither should be improvised by a plugin guessing at rates. What those systems are bad at is the paragraph nobody wants to write at 4pm on a Friday — so that's what this does, and the quote document goes in alongside the number rather than replacing it.

## Pricing is internal, and optional

The quote document never carries a price. If you want a number to compare options while you write — the customer's ballpark against three panel-build variants — the **Pricing** table on the quote does the arithmetic for you, and nothing in it is printed. It is labelled internal for that reason. Keep real quotes in Salesforce once the integration exists; this table is a scratchpad, not a quoting engine.

## Numbering and terms

- Quote numbers: `<prefix>-<year>-<sequence>`, default `FC-Q-2026-014`. Rename from the list if the number turns out to be wrong; the documents and the edited text move with it.
- Payment schedule and terms: from Setup, written verbatim. Defaults are `50% upon project kickoff; 50% upon project completion and acceptance` and `Net 30 days from invoice date`, matching the house examples.
- The final line — *All purchase orders should be made out to …* — uses the billing entity from Setup.

## Reusing a quote

Open an existing quote, change the customer and summary, and draft again. Activities and responsibilities carry over as a starting point, which is usually what you want: the previous job's scope was probably close.

## If something goes wrong

| What you see | What it means |
| --- | --- |
| "Generate the quote text first" | You clicked *Create quote document* before drafting. Draft, or type the fields yourself. |
| `[Square Brackets]` in the output | A template label was changed. See [docs/templates.md](templates.md). |
| A bullet you wrote isn't in the document | It's probably in a list the filler doesn't manage, or the template's bullet style was changed. |
| Draft has a number in it | Delete it and file an issue — that's a prompt bug, not a feature. |
| Pricing row changed but the document didn't | Expected: pricing is never printed. Regenerating the document will not pick it up. |
