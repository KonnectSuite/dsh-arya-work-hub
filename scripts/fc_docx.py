#!/usr/bin/env python3
"""FrommConnect Hub template tool.

Subcommands
-----------
  outline   --template T                       print the paragraph outline as JSON
  fill      --template T --mode report|quote   fill a template from a JSON payload
              (--payload FILE | --json STRING) --out FILE
  selftest                                     fill both shipped templates with
                                               fixtures and assert the result

Design notes (why this file is not a five-line script)
-----------------------------------------------------
* The filler edits a *copy of the template*, never builds a document from
  scratch, so fonts, spacing, styles and any company header survive.
* Replacement happens **run by run**. In these templates the bold label
  ``Client Site:`` and the placeholder after it are separate runs, so writing
  into the placeholder run keeps the label bold. When a token spans runs (Word
  splits text arbitrarily), the code falls back to rewriting the paragraph.
* Paragraphs are anchored by **text**, not by index, so a user who inserts or
  deletes a section does not silently break generation. Anything that cannot be
  matched is reported as a warning in the JSON reply rather than failing.
* Variable-length lists (activities, responsibilities, assumptions) are written
  by cloning the first bullet's XML, which carries the list numbering/format.

Output contract: one JSON object on stdout. On failure: ``{"error": ...}`` and
exit code 1. Diagnostics go to stderr and never to stdout.
"""

from __future__ import annotations

import argparse
import copy
import json
import os
import re
import sys
import tempfile

if hasattr(sys.stdout, "reconfigure"):  # Windows default codepage would mangle é/—
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")

try:
    from docx import Document
    from docx.text.paragraph import Paragraph
except ImportError:  # pragma: no cover - surfaced through the JSON contract
    sys.stderr.write("python-docx is not installed in this interpreter\n")
    print(json.dumps({"error": "python-docx is not installed in this interpreter", "code": "no_docx"}))
    sys.exit(2)


TOKEN = re.compile(r"\[[^\[\]\n]{3,200}\]")
LABEL_ONLY = re.compile(r"^\s*([^{}\[\]\n]{2,60}?)\s*[:：]\s*$")


def norm(value):
    """Lower-case and collapse whitespace: the key every matcher uses."""
    return re.sub(r"\s+", " ", str(value or "")).strip().lower()


def ok(payload):
    print(json.dumps(payload, ensure_ascii=False))
    return 0


def fail(message, code="error"):
    print(json.dumps({"error": message, "code": code}, ensure_ascii=False))
    return 1


# --------------------------------------------------------------------------
# primitives
# --------------------------------------------------------------------------

def set_paragraph_text(paragraph, text):
    """Replace a paragraph's text, keeping the first run's formatting."""
    text = "" if text is None else str(text)
    runs = paragraph.runs
    if not runs:
        paragraph.add_run(text)
        return
    runs[0].text = text
    for run in runs[1:]:
        element = run._element
        parent = element.getparent()
        if parent is not None:
            parent.remove(element)


def replace_first_token(paragraph, value):
    """Replace the first bracketed token, preferring the run that holds it."""
    for run in paragraph.runs:
        match = TOKEN.search(run.text or "")
        if match:
            run.text = run.text[: match.start()] + str(value) + run.text[match.end():]
            return True
    text = paragraph.text
    match = TOKEN.search(text)
    if match:  # token spans runs, or the paragraph is a single flattened run
        set_paragraph_text(paragraph, text[: match.start()] + str(value) + text[match.end():])
        return True
    return False


LABEL_BEFORE = re.compile(r"([^\[\]\n:]{2,60})\s*[:：]\s*$")


def label_before(text, position):
    """The ``Label:`` immediately in front of ``text[position:]``, same line."""
    match = LABEL_BEFORE.search(text[:position])
    return norm(match.group(1)) if match else None


def fill_labeled_paragraph(paragraph, lookup, used):
    """Fill ``Label: [Prompt]`` pairs, including several lines in one paragraph.

    The label and the placeholder may be adjacent runs (the report header, where
    the label is bold and the value is not) or share a run (the quote's
    ``Customer: [Customer Name]`` line); both are handled. Returns the number of
    replacements made.
    """
    filled = 0
    current_label = None
    for run in paragraph.runs:
        text = run.text or ""
        label_only = LABEL_ONLY.match(text)
        if label_only:
            current_label = norm(label_only.group(1))
            continue

        if not TOKEN.search(text):
            # A value with no placeholder (e.g. a template that already carries
            # a literal technician name) is replaced wholesale for known labels.
            if current_label and current_label in lookup and "\n" not in text.strip():
                value = lookup[current_label]
                if value and run.text.strip() and run.text.strip() != str(value):
                    run.text = re.sub(r"^(\s*)\S.*$", r"\g<1>" + re.escape(str(value)), run.text, count=1)
                    filled += 1
                if value:
                    # Counted even when the template already carried the exact
                    # value, so the caller does not report a field as unwritten.
                    used.add(current_label)
                current_label = None
            continue

        def substitute(match, carried=current_label):
            key = label_before(text, match.start()) or carried or norm(match.group(0)[1:-1])
            value = lookup.get(key)
            if value is None:
                return match.group(0)
            used.add(key)
            return str(value)

        new_text = TOKEN.sub(substitute, text)
        if new_text != text:
            run.text = new_text
            filled += 1
    return filled


def is_bullet(paragraph):
    name = getattr(paragraph.style, "name", "") or ""
    return name.lower().startswith("list bullet") or name.lower().startswith("bullet")


def bullet_run_after(paragraphs, start):
    """[first, last) of the contiguous bullet block at or after ``start``."""
    index = start
    while index < len(paragraphs) and not paragraphs[index].text.strip():
        index += 1
    if index >= len(paragraphs) or not is_bullet(paragraphs[index]):
        return None
    last = index
    while last < len(paragraphs) and is_bullet(paragraphs[last]):
        last += 1
    return index, last


def set_bullet_block(paragraphs, start, end, texts):
    """Rewrite the bullet block ``[start, end)`` to exactly ``len(texts)`` bullets."""
    if not texts:
        return 0
    anchor = paragraphs[start]
    for extra in paragraphs[start + 1:end]:
        element = extra._element
        parent = element.getparent()
        if parent is not None:
            parent.remove(element)

    previous = anchor._element
    created = []
    for _ in range(len(texts) - 1):
        clone = copy.deepcopy(anchor._element)
        previous.addnext(clone)
        previous = clone
        created.append(clone)

    targets = [anchor] + [Paragraph(element, anchor._parent) for element in created]
    for target, text in zip(targets, texts):
        set_paragraph_text(target, text)
    return len(texts)


def find_paragraph(paragraphs, needle, start=0):
    """Index of the first paragraph whose normalised text contains ``needle``."""
    target = norm(needle)
    for index in range(start, len(paragraphs)):
        if target in norm(paragraphs[index].text):
            return index
    return -1


# --------------------------------------------------------------------------
# service report
# --------------------------------------------------------------------------

REPORT_HEADER_KEYS = {
    "client site": "client",
    "client": "client",
    "service date": "serviceDates",
    "contacted by": "contactedBy",
    "contact": "contactedBy",
    "technician": "technician",
    "service type": "serviceType",
}

REPORT_SECTIONS = [
    ("issue summary", "issueSummary"),
    ("initial troubleshooting", "troubleshootingSteps"),
    ("troubleshooting steps", "troubleshootingSteps"),
    ("findings", "findings"),
    ("corrective action", "correctiveAction"),
    ("recommendations", "recommendations"),
    ("next steps", "recommendations"),
]


def fill_report(document, payload, warnings):
    paragraphs = list(document.paragraphs)
    used_labels = set()
    used_fields = set()

    header = payload.get("header") or {}
    sections = payload.get("sections") or {}

    lookup = {}
    for label, field in REPORT_HEADER_KEYS.items():
        value = header.get(field)
        if value:
            lookup[label] = value

    # Title line: the shipped template is titled "... Template", which must not
    # survive into a document that goes to the customer.
    title = payload.get("title") or "Service Report"
    for paragraph in paragraphs[:3]:
        if "service report template" in norm(paragraph.text):
            set_paragraph_text(paragraph, title)
            break

    # The header block is one paragraph holding five ``Label: [Prompt]`` lines.
    for paragraph in paragraphs[:4]:
        if "client site" in norm(paragraph.text):
            fill_labeled_paragraph(paragraph, lookup, used_labels)
            break
    else:
        warnings.append("header block not found in the template; header fields were not written")

    # Section bodies: the prompt paragraph right after each heading. Several
    # spellings can name one section ("Recommendations / Next Steps"), so the
    # key is written once and later patterns for it are skipped.
    patterns = {}
    for heading, key in REPORT_SECTIONS:
        patterns.setdefault(key, []).append(heading)

    for key, headings in patterns.items():
        value = sections.get(key)
        if not value:
            continue
        index = -1
        for heading in headings:
            index = find_paragraph(paragraphs, heading)
            if index >= 0:
                break
        if index < 0:
            warnings.append(f"no section heading matching {'/'.join(headings)}; '{key}' was not written")
            continue
        target = index + 1
        while target < len(paragraphs) and not paragraphs[target].text.strip():
            target += 1
        if target >= len(paragraphs):
            warnings.append(f"no body paragraph after section heading '{heading}'")
            continue
        if TOKEN.search(paragraphs[target].text):
            set_paragraph_text(paragraphs[target], value)
        else:
            # The user replaced the prompt with real prose: append rather than
            # destroy what they typed.
            paragraphs[target].add_run("\n" + str(value))
            warnings.append(f"section '{key}': heading body already had text; the generated text was appended")
        used_fields.add(key)

    for label, field in REPORT_HEADER_KEYS.items():
        if field in header and label in used_labels:
            used_fields.add(field)

    missing = sorted(field for field in ("client", "serviceDates", "contactedBy", "technician", "serviceType")
                     if header.get(field) and field not in used_fields)
    if missing:
        warnings.append("header fields with no matching label in the template: " + ", ".join(missing))
    unwritten = sorted(key for key in ("issueSummary", "troubleshootingSteps", "findings", "correctiveAction",
                                       "recommendations") if sections.get(key) and key not in used_fields)
    if unwritten:
        warnings.append("sections with no heading in the template (left unwritten): " + ", ".join(unwritten))
    return used_fields


# --------------------------------------------------------------------------
# project quote
# --------------------------------------------------------------------------

QUOTE_LABELED = {
    "customer": "customer",
    "project": "projectName",
    "technology": "technology",
    "licensing": "licensing",
    "scope": "scopeShort",
}

QUOTE_FIELDS = (
    "title", "customer", "projectName", "technology", "licensing", "scopeShort", "summary",
    "scopeProse", "activities", "deliveryRemote", "deliveryOnSite", "providerResponsibilities",
    "customerResponsibilities", "assumptions", "paymentSchedule", "terms", "billingEntity",
)


def fill_quote(document, payload, warnings):
    fields = payload.get("fields") or payload
    used_labels = set()   # template label keys consumed
    used_fields = set()   # payload field names actually written

    provider = fields.get("billingEntity") or "FrommConnect"
    customer = fields.get("customer") or ""

    lookup = {}
    for label, key in QUOTE_LABELED.items():
        value = fields.get(key)
        if value:
            lookup[label] = value
    # Party names appear as free-standing tokens throughout the template.
    lookup["service provider name"] = provider
    lookup["billing entity name"] = provider
    lookup["billing entity"] = provider
    lookup["frommconnect"] = provider
    if customer:
        lookup["customer name"] = customer
        lookup["customer facility"] = fields.get("customerFacility") or customer

    # Every step re-reads the paragraph list. Rewriting a bullet block adds or
    # removes paragraphs, so an index held across steps would point at the wrong
    # paragraph — which is exactly how one pass used to skip the Assumptions list.
    def rows():
        return list(document.paragraphs)

    # 1. Title: "QUOTE FOR [SYSTEM/PLATFORM] [DASHBOARD/PROJECT NAME]".
    if fields.get("title"):
        current = rows()
        index = find_paragraph(current, "quote for")
        if index >= 0:
            set_paragraph_text(current[index], fields["title"])
            used_fields.add("title")
        else:
            warnings.append("title paragraph starting with 'QUOTE FOR' not found")

    # 2. Narrative paragraphs, matched on the text surrounding the token.
    narratives = [
        ("[full description of the solution", "summary"),
        ("has requested", "scopeProse"),
        ("engineering will be performed remotely", "deliveryRemote"),
        ("on-site commissioning support", "deliveryOnSite"),
    ]
    for needle, key in narratives:
        value = fields.get(key)
        if not value:
            continue
        index = find_paragraph(rows(), needle)
        if index < 0:
            warnings.append(f"narrative paragraph for '{key}' (looked for '{needle}') not found")
            continue
        set_paragraph_text(rows()[index], value)
        used_fields.add(key)

    # 3. Activity list, owned by the "will perform the following activities:" line.
    activities = fields.get("activities") or []
    current = rows()
    anchor = find_paragraph(current, "will perform the following activities")
    if anchor >= 0:
        fill_labeled_paragraph(current[anchor], lookup, used_labels)
        block = bullet_run_after(current, anchor + 1)
        if block and activities:
            set_bullet_block(current, block[0], block[1], activities)
            used_fields.add("activities")
        elif block:
            warnings.append("no activities supplied; the template's placeholder bullets were left untouched")
    elif activities:
        warnings.append("anchor line 'will perform the following activities' not found; activities were not written")

    # 4. Responsibilities: sub-headings (provider, then customer) each owning a
    #    bullet block. Applied in reverse so earlier indices stay valid.
    current = rows()
    responsibilities = find_paragraph(current, "responsibilities")
    if responsibilities >= 0:
        blocks = []
        index = responsibilities + 1
        while index < len(current):
            paragraph = current[index]
            text = norm(paragraph.text)
            if re.match(r"^(assumptions|invoicing)\b", text):
                break
            if text and not is_bullet(paragraph):
                block = bullet_run_after(current, index + 1)
                if block:
                    blocks.append((index, block))
                    index = block[1]
                    continue
            index += 1

        for heading_index, block in reversed(blocks):
            text = norm(current[heading_index].text)
            is_customer = "customer" in text or text == norm(customer)
            key = "customerResponsibilities" if is_customer else "providerResponsibilities"
            name = customer if is_customer else provider
            texts = fields.get(key) or []
            if not texts:
                continue
            set_bullet_block(current, block[0], block[1], texts)
            if name:
                set_paragraph_text(current[heading_index], name)
            used_fields.add(key)
            current = rows()
        if not blocks:
            warnings.append("no responsibility sub-blocks found under the 'Responsibilities' heading")

    # 5. Assumptions.
    assumptions = fields.get("assumptions") or []
    if assumptions:
        current = rows()
        index = find_paragraph(current, "assumptions")
        block = bullet_run_after(current, index + 1) if index >= 0 else None
        if block:
            set_bullet_block(current, block[0], block[1], assumptions)
            used_fields.add("assumptions")
        else:
            warnings.append("no bullet block under the 'Assumptions' heading")

    # 6. Invoicing: exactly one bullet under Payment Schedule and under Terms.
    for label, key in (("payment schedule", "paymentSchedule"), ("terms", "terms")):
        value = fields.get(key)
        if not value:
            continue
        current = rows()
        index = find_paragraph(current, label)
        if index < 0:
            warnings.append(f"'{label}' paragraph not found")
            continue
        block = bullet_run_after(current, index + 1)
        if not block:
            warnings.append(f"no bullet under '{label}'")
            continue
        set_bullet_block(current, block[0], block[1], [value])
        used_fields.add(key)

    # 7. Everything else: any remaining token that names a party or a labeled field.
    for paragraph in rows():
        if TOKEN.search(paragraph.text):
            fill_labeled_paragraph(paragraph, lookup, used_labels)

    for label, key in QUOTE_LABELED.items():
        if key in fields and label in used_labels:
            used_fields.add(key)
    if provider and ("billing entity name" in used_labels or "service provider name" in used_labels):
        used_fields.add("billingEntity")

    leftover = sorted({match.group(0) for paragraph in rows()
                       for match in TOKEN.finditer(paragraph.text)})
    leftover = [item for item in leftover if not norm(item).startswith("[figure")]
    if leftover:
        warnings.append(f"{len(leftover)} placeholder(s) could not be matched: " + "; ".join(leftover[:8]))

    unwritten = [key for key in QUOTE_FIELDS if fields.get(key) and key not in used_fields]
    if unwritten:
        warnings.append("fields with no anchor in the template (left unwritten): " + ", ".join(unwritten))
    return used_fields


# --------------------------------------------------------------------------
# subcommands
# --------------------------------------------------------------------------

def command_outline(args):
    if not os.path.isfile(args.template):
        return fail(f"template not found: {args.template}", "no_template")
    document = Document(args.template)
    rows = [{"index": index, "style": getattr(row.style, "name", ""), "text": row.text}
            for index, row in enumerate(document.paragraphs)]
    return ok({"paragraphs": rows})


def command_fill(args):
    if not os.path.isfile(args.template):
        return fail(f"template not found: {args.template}", "no_template")
    if args.payload:
        if not os.path.isfile(args.payload):
            return fail(f"payload file not found: {args.payload}", "no_payload")
        with open(args.payload, encoding="utf-8") as handle:
            raw = handle.read()
    else:
        raw = args.json
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as error:
        return fail(f"payload is not valid JSON: {error}", "bad_payload")

    warnings = []
    document = Document(args.template)
    if args.mode == "report":
        fill_report(document, payload, warnings)
    elif args.mode == "quote":
        fill_quote(document, payload, warnings)
    else:
        return fail(f"unknown mode: {args.mode}", "bad_mode")

    target = args.out
    parent = os.path.dirname(os.path.abspath(target))
    if parent and not os.path.isdir(parent):
        os.makedirs(parent, exist_ok=True)
    try:
        document.save(target)
    except PermissionError:
        return fail(f"cannot write {target} — the file is open in Word or the folder is read-only", "locked")
    except OSError as error:
        return fail(f"cannot write {target}: {error}", "write_failed")

    unresolved = sorted({match.group(0) for paragraph in document.paragraphs
                         for match in TOKEN.finditer(paragraph.text)})
    unresolved = [item for item in unresolved if not norm(item).startswith("[figure")]
    return ok({"out": target, "warnings": warnings, "unresolved": unresolved})


# --------------------------------------------------------------------------
# selftest
# --------------------------------------------------------------------------

REPORT_FIXTURE = {
    "header": {
        "client": "Example Automation — Springfield, OH",
        "serviceDates": "2026-03-04 to 2026-03-05",
        "contactedBy": "R. Smith (Maintenance Supervisor)",
        "technician": "Kim Phung",
        "serviceType": "Electrical Troubleshooting",
    },
    "sections": {
        "issueSummary": "The Line 3 reported a loss of communication on the DH/RIO network; "
                        "the HMI showed stale values and operators could not start the sequence.",
        "troubleshootingSteps": "Backed up the PLC-5 application, traced the DH/RIO trunk from the "
                                "1771-ASB adapter, and measured terminating resistance and bias at each drop.",
        "findings": "The trunk terminator was missing at the far drop, and one branch had a nicked "
                    "conductor that intermittently shorted when the cable flexed at the tray.",
        "correctiveAction": "Installed the missing terminator, re-poured the damaged segment, re-torqued "
                            "the RS-485 terminations, and verified traffic with a scope on the 1771-ASB.",
        "recommendations": "Convert the DH/RIO trunk to EtherNet/IP when the line is next down, and record "
                           "as-built drop locations in the panel drawings.",
    },
}

QUOTE_FIXTURE = {
    "fields": {
        "title": "QUOTE FOR Line 3 Controls Upgrade",
        "customer": "Example Automation",
        "projectName": "Line 3 Controls Upgrade",
        "technology": "Allen-Bradley ControlLogix / PointIO",
        "licensing": "Not applicable (migration project)",
        "scopeShort": "Turnkey migration of the legacy PLC-5 / DH-RIO system to ControlLogix and PointIO.",
        "summary": "The upgraded system gives operators a single view of the line, with motor status, "
                   "current trend, and alarm history available from the existing HMI station.",
        "scopeProse": "Example Automation has engaged FrommConnect to deliver a turnkey migration of "
                      "the Line 3 controls system from an obsolete PLC-5 platform to 1756 "
                      "ControlLogix with PointIO.",
        "activities": [
            "Migrate the main PLC-5 chassis to a 1756 ControlLogix platform using the Migration Conversion Kit",
            "Migrate three (3) Remote I/O chassis to ControlLogix and one to PointIO for IO-Link devices",
            "Replace seven (7) 1794-ASB serial adapters with 1794-AENTR EtherNet/IP adapters",
            "Port the PLC-5 application to ControlLogix with a documented cross-reference of all addresses",
            "Perform system validation and functional testing of all migrated I/O and communications",
        ],
        "deliveryRemote": "Engineering will be performed remotely by FrommConnect engineers. All application "
                          "files, configuration data, and documentation will be delivered electronically.",
        "deliveryOnSite": "Startup and commissioning support and operator training are provided on site at the "
                          "Springfield facility.",
        "providerResponsibilities": [
            "Review the existing PLC-5 program files and system documentation",
            "Define the migration strategy, including data mapping and address conversion",
            "Develop the ControlLogix application and configure PointIO for IO-Link devices",
            "Provide updated electrical drawings reflecting the as-built system",
        ],
        "customerResponsibilities": [
            "Replace the existing DH/RIO Blue Hose cabling with EtherNet/IP-rated cabling",
            "Provide current PLC-5 programs, system prints, and I/O documentation",
            "Provide access to existing hardware, network infrastructure, and on-site coordination",
            "Review and approve the recommended migration strategy before implementation",
        ],
        "assumptions": [
            "Existing field devices, sensors, and actuators are operational and are re-used as-is",
            "The proposed ControlLogix and PointIO architecture supports all existing I/O points",
        ],
        "paymentSchedule": "50% upon project kickoff; 50% upon project completion and acceptance",
        "terms": "Net 30 days from invoice date",
        "billingEntity": "FrommConnect",
    }
}


def command_selftest(_args):
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    templates = {
        "report": os.path.join(root, "templates", "Service Report Template.docx"),
        "quote": os.path.join(root, "templates", "Project Quote Template.docx"),
    }
    fixtures = {"report": REPORT_FIXTURE, "quote": QUOTE_FIXTURE}
    results = {}
    problems = []

    with tempfile.TemporaryDirectory() as folder:
        for mode, template in templates.items():
            if not os.path.isfile(template):
                problems.append(f"{mode}: template missing at {template}")
                continue
            warnings = []
            document = Document(template)
            if mode == "report":
                fill_report(document, fixtures[mode], warnings)
            else:
                fill_quote(document, fixtures[mode], warnings)
            out_path = os.path.join(folder, f"selftest-{mode}.docx")
            document.save(out_path)

            reopened = Document(out_path)
            text = "\n".join(row.text for row in reopened.paragraphs)
            leftover = sorted({match.group(0) for row in reopened.paragraphs
                               for match in TOKEN.finditer(row.text)})
            leftover = [item for item in leftover if not norm(item).startswith("[figure")]

            results[mode] = {
                "warnings": warnings,
                "unresolved": leftover,
                "bullets": sum(1 for row in reopened.paragraphs if is_bullet(row)),
            }
            if leftover:
                problems.append(f"{mode}: unresolved placeholders remain: {leftover[:6]}")

            needles = (
                [REPORT_FIXTURE["header"]["client"], "Electrical Troubleshooting",
                 "Convert the DH/RIO trunk"]
                if mode == "report" else
                ["Example Automation", "FrommConnect", "Net 30 days from invoice date",
                 "Migration Conversion Kit"]
            )
            for needle in needles:
                if needle not in text:
                    problems.append(f"{mode}: expected text missing from output: {needle!r}")

    return ok({"ok": not problems, "results": results, "problems": problems})


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def build_parser():
    parser = argparse.ArgumentParser(description="FrommConnect Hub template tool")
    subcommands = parser.add_subparsers(dest="command", required=True)

    outline = subcommands.add_parser("outline", help="print the paragraph outline of a template")
    outline.add_argument("--template", required=True)
    outline.set_defaults(func=command_outline)

    fill = subcommands.add_parser("fill", help="fill a template from a JSON payload")
    fill.add_argument("--template", required=True)
    fill.add_argument("--mode", required=True, choices=["report", "quote"])
    fill.add_argument("--payload", help="path to a JSON file (preferred for long payloads)")
    fill.add_argument("--json", help="inline JSON string")
    fill.add_argument("--out", required=True)
    fill.set_defaults(func=command_fill)

    selftest = subcommands.add_parser("selftest", help="fill both shipped templates and assert the result")
    selftest.set_defaults(func=command_selftest)
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        sys.exit(args.func(args))
    except SystemExit:
        raise
    except Exception as error:  # keep stdout machine-readable, always
        sys.stderr.write(f"{type(error).__name__}: {error}\n")
        sys.exit(fail(f"{type(error).__name__}: {error}", "unhandled"))


if __name__ == "__main__":
    main()
