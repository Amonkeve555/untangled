"""Prepares the workspace font for PDF offers.

Input: static Manrope TTFs (SIL Open Font License 1.1, https://github.com/googlefonts/manrope).
Output: JSON with everything the PDF writer needs, so nothing parses a font at run time.
Usage: python3 scripts/build-pdf-fonts.py <Regular.ttf> <Bold.ttf> <output.json>   (needs fonttools)
"""
import base64, io, json, sys, zlib
from fontTools import subset
from fontTools.ttLib import TTFont

def prepare(path, tag):
    source = TTFont(path)
    options = subset.Options()
    options.layout_features = []          # no kerning or ligatures: one character, one glyph
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = [0, 13, 14]        # keep the copyright and licence lines
    options.drop_tables += ["GPOS", "GSUB", "GDEF", "STAT", "gasp", "prep"]
    tool = subset.Subsetter(options)
    tool.populate(unicodes=sorted(source.getBestCmap()))
    tool.subset(source)
    buffer = io.BytesIO()
    source.save(buffer)
    data = buffer.getvalue()
    font = TTFont(io.BytesIO(data))
    units = font["head"].unitsPerEm
    scale = lambda value: round(value * 1000 / units)
    widths = font["hmtx"].metrics
    order = {name: index for index, name in enumerate(font.getGlyphOrder())}
    glyphs = {}
    for code, name in sorted(font.getBestCmap().items()):
        glyphs[chr(code)] = [order[name], scale(widths[name][0])]
    head, os2 = font["head"], font["OS/2"]
    return {
        "name": tag,
        "ascent": scale(font["hhea"].ascent),
        "descent": scale(font["hhea"].descent),
        "capHeight": scale(getattr(os2, "sCapHeight", 0) or font["hhea"].ascent),
        "bbox": [scale(head.xMin), scale(head.yMin), scale(head.xMax), scale(head.yMax)],
        "stemV": 80 if "Regular" in tag else 140,
        "length": len(data),
        "file": base64.b64encode(zlib.compress(data, 9)).decode(),
        # Characters in glyph order runs would save little; one flat list keeps it readable.
        "characters": "".join(glyphs),
        "glyphs": [glyphs[c][0] for c in glyphs],
        "widths": [glyphs[c][1] for c in glyphs],
    }

regular, bold, output = sys.argv[1:4]
with open(output, "w", encoding="utf-8") as target:
    json.dump({"regular": prepare(regular, "UNTNGL+Manrope-Regular"), "bold": prepare(bold, "UNTNGL+Manrope-Bold")}, target, ensure_ascii=False, separators=(",", ":"))
