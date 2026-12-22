# /// script
# dependencies = ["fonttools"]
# ///
"""Prints the two constants behind recognised text: GLYPHLESS and TO_GLYPH_1 in src/engine/markup.ts.

One empty glyph, half an em wide. Text recognition only needs widths and a character map.
uv run scripts/glyphless.py
"""
import base64, io, zlib
from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib.tables._g_l_y_f import Glyph

f = FontBuilder(1000, isTTF=True)
f.setupGlyphOrder([".notdef", "blank"])
f.setupCharacterMap({0x20: "blank"})
f.setupGlyf({".notdef": Glyph(), "blank": Glyph()})
f.setupHorizontalMetrics({".notdef": (500, 0), "blank": (500, 0)})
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
