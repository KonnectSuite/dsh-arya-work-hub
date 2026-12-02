#!/usr/bin/env python3
"""Put the FrommConnect mark and one typeface into the Word templates.

Two problems this fixes, both reported from the page:

* The quote and the service report were set in different faces. The quote
  template pins Calibri on its Normal style - the same face every Example Fabricating
  reference quote uses - while the service report template carries the newer
  Office theme, so its body fell back to Aptos through the theme. The two
  documents therefore printed in two different families even though neither
  template sets a font on a single run.
* Neither template had a header, a footer or a page number, so a report that
  left the building looked like a plain Word document.

Both are fixed by editing the template in place: runs still carry no explicit
font, so the text stays editable, and the face is decided once in the theme and
in `Normal` instead of being scattered over the body.

    python scripts/brand_templates.py "templates/Service Report Template.docx" "templates/Project Quote Template.docx"
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

import docx
from docx.enum.text import WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MARK = ROOT / "branding" / "logo-mark.png"

# One family for both documents. Calibri is what the reference quotes use, it is
# on every Windows machine and Office install, and LibreOffice substitutes Carlito
# for it with identical metrics - so the PDF matches the Word file.
FONT = "Calibri"

GREY = RGBColor(0x6F, 0x72, 0x75)
LIGHT = RGBColor(0x8A, 0x8D, 0x8F)
OLIVE_HEX = "A1945D"

TAGLINE = "Panel building · Automation · Field service"
TAGLINE_SIZE = 7.0
MARK_HEIGHT = Inches(0.30)


def set_theme_fonts(path: Path, family: str) -> None:
    """Rewrite the major and minor latin typefaces in word/theme/theme1.xml.

    python-docx has no API for the theme part, so the package is rewritten
    entry by entry: every member is copied through untouched except the theme.
    """
    with zipfile.ZipFile(path) as source:
        entries = [(item, source.read(item.filename)) for item in source.infolist()]

    theme = "word/theme/theme1.xml"
    if not any(item.filename == theme for item, _ in entries):
        return

    patched = []
    for item, data in entries:
        if item.filename == theme:
            text = data.decode("utf-8")
            for block in ("majorFont", "minorFont"):
                text = re.sub(
                    rf"(<a:{block}>\s*<a:latin typeface=\")[^\"]*(\")",
                    rf"\g<1>{family}\g<2>",
                    text,
                )
            data = text.encode("utf-8")
        patched.append((item, data))

    with tempfile.NamedTemporaryFile(suffix=".docx", delete=False, dir=path.parent) as handle:
        staging = Path(handle.name)
    try:
        with zipfile.ZipFile(staging, "w", zipfile.ZIP_DEFLATED) as target:
            for item, data in patched:
                target.writestr(item, data)
        shutil.move(str(staging), str(path))
    finally:
        staging.unlink(missing_ok=True)


def set_normal_font(document, family: str, size: float) -> None:
    style = document.styles["Normal"]
    style.font.name = family
    style.font.size = Pt(size)
    rpr = style.element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.append(fonts)
    for attribute in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attribute), family)


def keep_with_next(paragraph, on: bool = True) -> None:
    paragraph.paragraph_format.keep_with_next = on


def bottom_rule(paragraph, color: str, size: int = 6) -> None:
    ppr = paragraph._p.get_or_add_pPr()
    borders = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "4")
    bottom.set(qn("w:color"), color)
    borders.append(bottom)
    ppr.append(borders)


def field(paragraph, instruction: str) -> None:
    """A live Word field - PAGE or NUMPAGES - so the number is never stale."""
    simple = OxmlElement("w:fldSimple")
    simple.set(qn("w:instr"), instruction)
    run = OxmlElement("w:r")
    props = OxmlElement("w:rPr")
    color = OxmlElement("w:color")
    color.set(qn("w:val"), "8A8D8F")
    size = OxmlElement("w:sz")
    size.set(qn("w:val"), "16")
    props.append(color)
    props.append(size)
    run.append(props)
    text = OxmlElement("w:t")
    text.text = "1"
    run.append(text)
    simple.append(run)
    paragraph._p.append(simple)


def build_header(document) -> None:
    section = document.sections[0]
    width = section.page_width - section.left_margin - section.right_margin

    header = section.header
    header.is_linked_to_previous = False
    paragraph = header.paragraphs[0]
    for run in list(paragraph.runs):
        run._r.getparent().remove(run._r)
    paragraph.paragraph_format.tab_stops.add_tab_stop(width, WD_TAB_ALIGNMENT.RIGHT)

    if MARK.exists():
        mark = paragraph.add_run()
        mark.add_picture(str(MARK), height=MARK_HEIGHT)

    prefix = paragraph.add_run("   ")
    prefix.font.size = Pt(2)
    name = paragraph.add_run("FROMMCONNECT")
    name.font.name = FONT
    name.font.size = Pt(9.5)
    name.font.bold = True
    name.font.color.rgb = GREY
    spacing = OxmlElement("w:spacing")
    spacing.set(qn("w:val"), "30")  # 1.5 pt of letter spacing, in twips
    name._r.get_or_add_rPr().append(spacing)

    tab = paragraph.add_run("\t")
    tab.font.size = Pt(8)
    tag = paragraph.add_run(TAGLINE)
    tag.font.name = FONT
    tag.font.size = Pt(TAGLINE_SIZE)
    tag.font.color.rgb = LIGHT
    bottom_rule(paragraph, OLIVE_HEX)

    section.header_distance = Inches(0.45)


def build_footer(document) -> None:
    section = document.sections[0]
    width = section.page_width - section.left_margin - section.right_margin

    footer = section.footer
    footer.is_linked_to_previous = False
    paragraph = footer.paragraphs[0]
    for run in list(paragraph.runs):
        run._r.getparent().remove(run._r)
    paragraph.paragraph_format.tab_stops.add_tab_stop(width, WD_TAB_ALIGNMENT.RIGHT)

    left = paragraph.add_run("FrommConnect  ·  Confidential")
    left.font.name = FONT
    left.font.size = Pt(7.5)
    left.font.color.rgb = LIGHT

    tab = paragraph.add_run("\t")
    tab.font.size = Pt(7.5)
    page = paragraph.add_run("Page ")
    page.font.name = FONT
    page.font.size = Pt(8)
    page.font.color.rgb = LIGHT
    field(paragraph, " PAGE ")
    of = paragraph.add_run(" of ")
    of.font.name = FONT
    of.font.size = Pt(8)
    of.font.color.rgb = LIGHT
    field(paragraph, " NUMPAGES ")

    section.footer_distance = Inches(0.45)


def brand(path: Path) -> None:
    document = docx.Document(str(path))
    set_normal_font(document, FONT, 11)
    build_header(document)
    build_footer(document)
    document.save(str(path))
    set_theme_fonts(path, FONT)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("templates", nargs="+", help="template .docx files to brand in place")
    args = parser.parse_args(argv[1:])

    for item in args.templates:
        path = Path(item)
        if not path.exists():
            print(f"missing: {path}", file=sys.stderr)
            return 1
        brand(path)
        print(f"branded: {path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))