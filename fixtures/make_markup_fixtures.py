# /// script
# dependencies = ["pymupdf"]
# ///
"""Fixtures for markup checks: a scanned (image-only) page and two versions of a document to compare.

uv run make_markup_fixtures.py   (after make_fixtures.py, which builds out/sample.pdf)
"""
import os
import pymupdf

out = "out"
os.makedirs(out, exist_ok=True)

# Scanned: page 1 of the sample rendered to a 200 dpi greyscale image, no text layer.
src = pymupdf.open(f"{out}/sample.pdf")
scan = pymupdf.open()
for i in range(2):
    page = src[i]
    pix = page.get_pixmap(dpi=200, colorspace=pymupdf.csGRAY)
    p = scan.new_page(width=page.rect.width, height=page.rect.height)
    p.insert_image(p.rect, stream=pix.tobytes("png"))
scan.save(f"{out}/scanned.pdf", garbage=3, deflate=True)

# Compare: v2 rewords a sentence on page 1, deletes words on page 2, adds a line on page 3.
PAGES = [
    "The quire was the working unit of the medieval scriptorium. A few sheets were folded together and sewn as one.",
    "Binders gathered quires into books, and readers rarely noticed the seams between them.",
    "A good viewer should feel the same way: quiet, fast and out of the way.",
]
V2 = [
    "The quire was the basic unit of the medieval scriptorium. A few sheets were folded together and sewn as one.",
    "Binders gathered quires into books, and readers noticed the seams.",
    "A good viewer should feel the same way: quiet, fast and out of the way.\nIt should never lose your place.",
]
for name, pages in (("compare-a.pdf", PAGES), ("compare-b.pdf", V2)):
    d = pymupdf.open()
    for text in pages:
        p = d.new_page(width=595, height=842)
        p.insert_textbox(pymupdf.Rect(72, 72, 523, 400), text, fontsize=13, fontname="helv")
    d.save(f"{out}/{name}")
print("wrote scanned.pdf, compare-a.pdf, compare-b.pdf")
