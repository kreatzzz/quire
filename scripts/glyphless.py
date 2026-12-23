# /// script
# dependencies = ["fonttools"]
# ///
"""Prints the two constants behind recognised text: GLYPHLESS and TO_GLYPH_1 in src/engine/markup.ts.

One glyph, a box half an em wide. It is only ever drawn invisibly, but it has to have a shape:
MuPDF leaves empty glyphs out of display lists.
uv run scripts/glyphless.py
"""
import base64, io, zlib
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.tables._g_l_y_f import Glyph

pen = TTGlyphPen(None)
pen.moveTo((0, -207))
for corner in [(0, 718), (500, 718), (500, -207)]:
    pen.lineTo(corner)
pen.closePath()

f = FontBuilder(1000, isTTF=True)
f.setupGlyphOrder([".notdef", "box"])
f.setupCharacterMap({0x20: "box"})
f.setupGlyf({".notdef": Glyph(), "box": pen.glyph()})
f.setupHorizontalMetrics({".notdef": (500, 0), "box": (500, 0)})
f.setupHorizontalHeader(ascent=900, descent=-250)
f.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
f.setupPost(keepGlyphNames=False)
f.setupNameTable({"familyName": "Glyphless", "styleName": "Regular", "psName": "Glyphless"})
f.font["head"].created = f.font["head"].modified = 0
f.font.recalcTimestamp = False
out = io.BytesIO()
f.save(out)
print(base64.b64encode(out.getvalue()).decode())
# CIDToGIDMap: every one of the 65,536 codes draws glyph 1. Deflated.
print(base64.b64encode(zlib.compress(bytes([0, 1]) * 65536, 9)).decode())
