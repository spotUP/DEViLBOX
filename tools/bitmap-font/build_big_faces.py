#!/usr/bin/env python3
"""Build the large faces of the bitmap looks: each look font redrawn on a grid twice as fine.

Large text in a bitmap look is drawn at 2x the cell size (src/index.css, --ft-font-large-scale).
Showing the cell face there turns every font pixel into a 2x2 block. Like PT2Big
(tools/pt2-font/build_pt2_big_font.py) the big face keeps the source's em metrics and draws
each glyph with twice the pixels, so at 2x size one font pixel is one screen pixel, as in body
text. PT2Big is drawn by hand; here the finer drawing is made by Scale2x (AdvMAME2x): stems and
bars keep their weight, diagonals and round corners get 1 px steps instead of 2 px stairs.

Source pixels are read from the outlines, sampled at pixel centres; a glyph whose outline is
not on the font's pixel grid is not redrawn (printed). Covered: U+0020-00FF and box drawing / blocks; other characters fall back
to the cell face in the CSS family list.

  /opt/homebrew/opt/python@3.14/bin/python3.14 tools/bitmap-font/build_big_faces.py [key ...] [--show TEXT]
  (needs fontTools + brotli; writes public/fonts/<key>-big.ttf; each file has its source's licence,
  the *-LICENSE.txt beside the source)
"""
import os
import sys

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.pointInsidePen import PointInsidePen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

FONTS_DIR = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'fonts')

# key (src/stores/cardLooks.ts FONTS, deviceLooks.ts) -> source file, cell px (one font pixel = 1 px), big family
SOURCES = {
    'ps2p': ('pressstart2p.ttf', 8, 'PS2PBig'),  # not the OFL Reserved Font Name
    'pet': ('x16-petscii.ttf', 8, 'X16PetsciiBig'),
    'atari8': ('atari8.ttf', 8, 'Atari8Big'),
    'atarist': ('atarist.ttf', 16, 'AtariSTBig'),
    'zx': ('zxspectrum.ttf', 16, 'ZXSpectrumBig'),
    'msx': ('msx.woff2', 8, 'MSX1Big'),
    'nec': ('nec-apc3.ttf', 8, 'NecApc3Big'),
    'vga': ('ibm-vga-8x16.ttf', 16, 'IbmVga8x16Big'),
    'topaz': ('topaz-unicode-ks13.ttf', 16, 'TopazUnicodeBig'),
    'unscii': ('unscii-8.ttf', 8, 'Unscii8Big'),
}

RANGES = [(0x20, 0x7E), (0xA0, 0xFF), (0x2500, 0x259F)]


def scale2x(px):
    """px: set of (col, row) lit pixels, row going up. Returns the Scale2x image on the 2x grid."""
    out = set()
    if not px:
        return out
    cs = [c for c, _ in px]; rs = [r for _, r in px]
    for c in range(min(cs) - 1, max(cs) + 2):
        for r in range(min(rs) - 1, max(rs) + 2):
            p = (c, r) in px
            a = (c, r + 1) in px; d = (c, r - 1) in px  # above, below
            l = (c - 1, r) in px; rt = (c + 1, r) in px
            if a != d and l != rt:
                tl, tr, bl, br = (a if l == a else p), (a if a == rt else p), (d if l == d else p), (d if d == rt else p)
            else:
                tl = tr = bl = br = p
            # 2x grid, row up: top-left = (2c, 2r+1)
            for on, q in ((tl, (2 * c, 2 * r + 1)), (tr, (2 * c + 1, 2 * r + 1)), (bl, (2 * c, 2 * r)), (br, (2 * c + 1, 2 * r))):
                if on:
                    out.add(q)
    return out


def _self_test():
    # a lone pixel stays a 2x2 block; a diagonal gets its inner corners filled: 1 px steps, not 2 px stairs
    assert scale2x({(0, 0)}) == {(0, 0), (1, 0), (0, 1), (1, 1)}
    diag = scale2x({(0, 0), (1, 1)})
    assert len(diag) == 10 and {(2, 1), (1, 2)} <= diag and (0, 3) not in diag, sorted(diag)
    # an upright stem and a filled block are plain doubles (no finer shape to draw)
    assert scale2x({(0, 0), (0, 1)}) == {(x, y) for x in (0, 1) for y in range(4)}


def read_pixels(font, gname, u):
    gs = font.getGlyphSet()
    bp = BoundsPen(gs); gs[gname].draw(bp)
    if not bp.bounds:
        return set(), 0
    rec = DecomposingRecordingPen(gs); gs[gname].draw(rec)
    off = 0
    for _, pts in rec.value:
        for x, y in pts:
            # a unit or two of overlap against seams is fine (atari8, msx Q); centre sampling reads through it
            off += min(x % u, -x % u) > u / 50 or min(y % u, -y % u) > u / 50
    x0, y0, x1, y1 = bp.bounds
    px = set()
    for c in range(int(x0 // u), int(-(-x1 // u))):
        for r in range(int(y0 // u), int(-(-y1 // u))):
            pen = PointInsidePen(gs, ((c + 0.5) * u, (r + 0.5) * u))
            gs[gname].draw(pen)
            if pen.getResult():
                px.add((c, r))
    return px, off


def build(key, show=None):
    src, cell, family = SOURCES[key]
    font = TTFont(os.path.join(FONTS_DIR, src))
    upm = font['head'].unitsPerEm
    u = upm / cell
    cmap = font.getBestCmap()
    hmtx = font['hmtx']
    half = u / 2
    order, glyphs, metrics, newcmap, offgrid = ['.notdef'], {}, {}, {}, []
    glyphs['.notdef'] = TTGlyphPen(None).glyph(); metrics['.notdef'] = (round(cell / 2 * u), 0)
    for lo, hi in RANGES:
        for cp in range(lo, hi + 1):
            g = cmap.get(cp)
            if g is None:
                continue
            name = 'u%04X' % cp
            px, off = read_pixels(font, g, u)
            if off:  # not pixel art on this grid (atari8 heavy box drawing): left to the cell face
                offgrid.append(cp)
                continue
            big = scale2x(px)
            pen = TTGlyphPen(None)
            runs = {}  # lit pixels merged into horizontal runs, one rectangle each
            for c, r in big:
                runs.setdefault(r, []).append(c)
            for r, cs in runs.items():
                cs.sort(); s = cs[0]
                for i, c in enumerate(cs):
                    if i + 1 == len(cs) or cs[i + 1] != c + 1:
                        xa, xb, ya, yb = round(s * half), round((c + 1) * half), round(r * half), round((r + 1) * half)
                        pen.moveTo((xa, ya)); pen.lineTo((xa, yb)); pen.lineTo((xb, yb)); pen.lineTo((xb, ya)); pen.closePath()
                        if i + 1 < len(cs):
                            s = cs[i + 1]
            glyphs[name] = pen.glyph()
            adv = hmtx[g][0]
            metrics[name] = (adv, min((round(c * half) for c, _ in big), default=0))
            order.append(name); newcmap[cp] = name
            if show and chr(cp) in show:
                rows = sorted({r for _, r in big}, reverse=True)
                cols = range(min(c for c, _ in big), max(c for c, _ in big) + 1) if big else []
                print(chr(cp)); print('\n'.join(''.join('#' if (c, r) in big else '.' for c in cols) for r in rows))
    hh, os2 = font['hhea'], font['OS/2']
    fb = FontBuilder(upm, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(newcmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=hh.ascent, descent=hh.descent, lineGap=hh.lineGap)
    fb.setupOS2(sTypoAscender=os2.sTypoAscender, sTypoDescender=os2.sTypoDescender, sTypoLineGap=os2.sTypoLineGap,
                usWinAscent=os2.usWinAscent, usWinDescent=os2.usWinDescent, fsType=0)
    copyright_ = font['name'].getDebugName(0) or ''
    fb.setupNameTable({'familyName': family, 'styleName': 'Regular', 'psName': family + '-DEViLBOX',
                       'copyright': (copyright_ + ' ' if copyright_ else '') + 'Redrawn at 2x (Scale2x) for DEViLBOX from ' + src})
    fb.setupPost(isFixedPitch=1)
    out = os.path.join(FONTS_DIR, key + '-big.ttf')
    fb.save(out)
    print('%s: %d glyphs -> %s%s' % (key, len(order) - 1, os.path.relpath(out),
                                     ' (off the %g-unit grid, not redrawn: %s)' % (u, ' '.join('%04X' % c for c in offgrid)) if offgrid else ''))


if __name__ == '__main__':
    _self_test()
    args = sys.argv[1:]
    show = None
    if '--show' in args:
        i = args.index('--show'); show = args[i + 1]; del args[i:i + 2]
    for k in args or SOURCES:
        build(k, show)
