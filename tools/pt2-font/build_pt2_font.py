#!/usr/bin/env python3
"""Build a ProTracker 2 pixel TTF from pt2-clone's fontBMP (stdlib only).

Glyphs from pt2-clone by Olav Sorensen (8bitbubsy), BSD 3-Clause
(third-party/pt2-clone-master/LICENSE; the notice is embedded as name ID 13).

fontBMP layout (pt2_gfx_font.c, read by charOut in pt2_textout.c):
  - one byte per pixel, 0 = clear, 1 = set
  - a single strip 127 glyphs wide by 6 rows: row stride = 127 * 8 = 1016 bytes
  - glyph for char ch starts at byte (ch & 0x7F) * 8; FONT_CHAR_W = 8 (7 px of data
    plus a 1 px spacing column), FONT_CHAR_H = 5; codes 5/6 (arrow up/down) use a
    6th row, which is why the strip has 6 rows
  - index = ASCII code; 32..126 hold printable ASCII (lowercase = uppercase shapes),
    1..31 hold PT2 UI symbols (not mapped here: they are control codes in Unicode)
  - the C array has 6095 initialisers for [6096]; the last byte is implicitly 0

Font geometry: 1 bitmap pixel = 128 units, unitsPerEm 1024 = 8 px, advance 8 px.
Baseline sits under row 4; ascent 6 px (1 px headroom), descent 2 px (row 5 + 1).
Use it at font-size 8px * n (8, 16, 24...) for crisp pixels.

Usage: python3 tools/pt2-font/build_pt2_font.py
"""
import os, re, struct, shutil

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'third-party/pt2-clone-master/src/gfx/pt2_gfx_font.c')
LIC = os.path.join(ROOT, 'third-party/pt2-clone-master/LICENSE')
OUT_DIR = os.path.join(ROOT, 'thoughts/shared/design/editor-palettes/fonts')

W, H, ROWS, NCH = 8, 5, 6, 127
STRIDE = NCH * W
PX = 128
UPM = 1024
ASC, DESC = 6 * PX, -2 * PX
FAMILY = 'PT2 Font (DEViLBOX)'
PSNAME = 'PT2Font-DEViLBOX'
CREDIT = 'Glyphs from pt2-clone by Olav Sorensen (8bitbubsy), BSD 3-Clause'


def load_bitmap():
    s = open(SRC, encoding='utf-8').read()
    body = s[s.index('fontBMP'):]
    body = body[body.index('{') + 1:body.index('}')]
    b = [int(v) for v in re.findall(r'\d+', body)]
    assert 0 < len(b) <= STRIDE * ROWS and set(b) <= {0, 1}, (len(b), set(b))
    return b + [0] * (STRIDE * ROWS - len(b))


def rects(bmp, ch):
    """Set pixels of glyph ch as (x0, y0, x1, y1) font-unit rects, one per horizontal run."""
    out = []
    for r in range(ROWS):
        row = bmp[r * STRIDE + ch * W: r * STRIDE + ch * W + W]
        x = 0
        while x < W:
            if row[x]:
                x0 = x
                while x < W and row[x]:
                    x += 1
                top = (H - r) * PX  # row 0 top edge = 5 px above baseline
                out.append((x0 * PX, top - PX, x * PX, top))
            else:
                x += 1
    return out


def glyph_data(rs):
    if not rs:
        return b'', (0, 0, 0, 0), 0, 0
    pts = []
    for x0, y0, x1, y1 in rs:  # clockwise in y-up space = filled outer contour
        pts += [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    bbox = (min(xs), min(ys), max(xs), max(ys))
    d = struct.pack('>hhhhh', len(rs), *bbox)
    d += struct.pack('>%dH' % len(rs), *[i * 4 + 3 for i in range(len(rs))])
    d += struct.pack('>H', 0)  # no instructions
    d += bytes([1]) * len(pts)  # on-curve, int16 deltas
    px = py = 0
    for x, y in pts:
        d += struct.pack('>h', x - px); px = x
    for x, y in pts:
        d += struct.pack('>h', y - py); py = y
    if len(d) % 2:
        d += b'\0'
    return d, bbox, len(pts), len(rs)


def checksum(data):
    data += b'\0' * (-len(data) % 4)
    return sum(struct.unpack('>%dI' % (len(data) // 4), data)) & 0xFFFFFFFF


def name_table(lic):
    recs = {0: 'Copyright (c) 2010-2025 Olav Sorensen. ' + CREDIT, 1: FAMILY, 2: 'Regular',
            3: FAMILY + ' Regular', 4: FAMILY, 5: 'Version 1.0', 6: PSNAME,
            10: CREDIT + '. Built by tools/pt2-font/build_pt2_font.py.', 13: lic,
            14: 'https://opensource.org/licenses/BSD-3-Clause'}
    hdr, strs = b'', b''
    for nid, txt in sorted(recs.items()):
        enc = txt.encode('utf-16-be')
        hdr += struct.pack('>6H', 3, 1, 0x409, nid, len(enc), len(strs))
        strs += enc
    return struct.pack('>3H', 0, len(recs), 6 + 12 * len(recs)) + hdr + strs


def cmap_table(cmap):  # cmap: {codepoint: glyph id}, format 4, one segment per code
    codes = sorted(cmap)
    segs = [(c, c, cmap[c] - c) for c in codes] + [(0xFFFF, 0xFFFF, 1)]
    n = len(segs)
    es = 1
    while es * 2 <= n:
        es *= 2
    sub = struct.pack('>7H', 4, 0, 0, n * 2, es * 2, es.bit_length() - 1, n * 2 - es * 2)
    sub += b''.join(struct.pack('>H', e) for _, e, _ in segs) + b'\0\0'
    sub += b''.join(struct.pack('>H', s) for s, _, _ in segs)
    sub += b''.join(struct.pack('>H', d & 0xFFFF) for _, _, d in segs)
    sub += b'\0\0' * n
    sub = sub[:2] + struct.pack('>H', len(sub)) + sub[4:]
    return struct.pack('>2H', 0, 2) + struct.pack('>2HI', 0, 3, 20) + struct.pack('>2HI', 3, 1, 20) + sub


def build(rects=rects, out_name='pt2.ttf', check=True):
    """rects/out_name/check: build_pt2_big_font.py passes its own glyph source."""
    bmp = load_bitmap()
    lic = open(LIC, encoding='utf-8').read().replace('ø', 'o').strip()
    # glyph 0 = .notdef (hollow box), then space, then every printable code with pixels
    B = UPM // 8  # box drawn in eighths of the em, whatever the pixel size
    notdef = [(B, 0, 6 * B, B), (B, 4 * B, 6 * B, 5 * B), (B, B, 2 * B, 4 * B), (5 * B, B, 6 * B, 4 * B)]
    glyphs = [notdef, []]
    cmap = {32: 1}
    for ch in range(33, 127):
        rs = rects(bmp, ch)
        if rs:
            cmap[ch] = len(glyphs)
            glyphs.append(rs)
    glyf, loca, hmtx = b'', [0], b''
    gb = [0x7FFF, 0x7FFF, -0x8000, -0x8000]; maxp_pts = maxp_ctr = 0
    for rs in glyphs:
        d, bb, npts, nctr = glyph_data(rs)
        glyf += d; loca.append(len(glyf))
        hmtx += struct.pack('>Hh', W * PX, bb[0])
        maxp_pts = max(maxp_pts, npts); maxp_ctr = max(maxp_ctr, nctr)
        if d:
            gb = [min(gb[0], bb[0]), min(gb[1], bb[1]), max(gb[2], bb[2]), max(gb[3], bb[3])]
    ng = len(glyphs)
    t = {}
    t['head'] = struct.pack('>IIIIHHqqhhhhHHhhh', 0x10000, 0x10000, 0, 0x5F0F3CF5, 0x000B, UPM,
                            0, 0, *gb, 0, 8, 2, 1, 0)
    t['hhea'] = struct.pack('>Ihhh H hhh hhh hhhh hH', 0x10000, ASC, DESC, 0, W * PX, 0, 0, gb[2], 1, 0, 0,
                            0, 0, 0, 0, 0, ng)
    t['maxp'] = struct.pack('>IH13H', 0x10000, ng, maxp_pts, maxp_ctr, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)
    first, last = min(cmap), max(cmap)
    t['OS/2'] = (struct.pack('>HhHHHhhhhhhhhhhh', 4, W * PX, 400, 5, 0, 512, 512, 0, 128, 512, 512, 0, 512, 64, 256, 0)
                 + bytes([2, 0, 5, 9, 0, 0, 0, 0, 0, 0]) + struct.pack('>4I', 1, 0, 0, 0) + b'DVBX'
                 + struct.pack('>HHHhhhHH', 0x40, first, last, ASC, DESC, 0, ASC, -DESC)
                 + struct.pack('>II', 1, 0) + struct.pack('>hhHHH', (H - 1) * PX, H * PX, 0, 32, 0))
    t['hmtx'] = hmtx
    t['cmap'] = cmap_table(cmap)
    t['loca'] = struct.pack('>%dI' % len(loca), *loca)
    t['glyf'] = glyf
    t['name'] = name_table(lic)
    t['post'] = struct.pack('>IIhhIIIII', 0x30000, 0, -PX, PX, 1, 0, 0, 0, 0)
    tags = sorted(t)
    n = len(tags)
    es = 1
    while es * 2 <= n:
        es *= 2
    hdr = struct.pack('>IHHHH', 0x10000, n, es * 16, es.bit_length() - 1, n * 16 - es * 16)
    off = 12 + 16 * n
    dirs, body = b'', b''
    for tag in tags:
        d = t[tag]
        dirs += struct.pack('>4sIII', tag.encode().ljust(4), checksum(d), off + len(body), len(d))
        body += d + b'\0' * (-len(d) % 4)
    font = bytearray(hdr + dirs + body)
    head_off = 12 + 16 * tags.index('head')
    hoff = struct.unpack('>I', font[head_off + 8:head_off + 12])[0]
    struct.pack_into('>I', font, hoff + 8, (0xB1B0AFBA - checksum(bytes(font))) & 0xFFFFFFFF)
    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, out_name)
    open(out, 'wb').write(font)
    shutil.copyfile(LIC, os.path.join(OUT_DIR, 'pt2-LICENSE.txt'))
    # self-check: 'A' (65) is 5 rows high, 6 px wide, from the bitmap
    assert not check or rects(bmp, 65)[0] == (2 * PX, 4 * PX, 6 * PX, 5 * PX), rects(bmp, 65)[0]
    print('%s: %d bytes, %d glyphs, codes %d..%d' % (out, len(font), ng, first, last))


if __name__ == '__main__':
    build()
