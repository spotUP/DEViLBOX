#!/usr/bin/env python3
"""DEViLBOX icon proposals: writes every SVG in this directory plus index.html.

Run: python3 build.py   (no dependencies)

All cube geometry is a real perspective projection of a rotated unit cube;
shapes on a face (eyes, the D, level bars) are projected with the face.
The wordmark is drawn here as geometry, it uses no font.
"""
import os
from math import sin, cos, radians, hypot

OUT = os.path.dirname(os.path.abspath(__file__))

PAL_DARK = dict(hi='#ff5547', mid='#e01b2d', lo='#a50f20', deep='#5e0812', glass='#ffe6e0')
PAL_LIGHT = dict(hi='#f43d32', mid='#c81426', lo='#860b1a', deep='#4d050e', glass='#f5a096')
INK, PAPER, RED = '#141216', '#f4f4f5', '#e01b2d'
TEXT_ON_DARK, TEXT_ON_LIGHT = '#ededee', '#18181b'

# face: centre, u (right as seen from outside), v (down as seen from outside)
FACES = {
    'front': ((0, 0, 1), (1, 0, 0), (0, -1, 0)),
    'back': ((0, 0, -1), (-1, 0, 0), (0, -1, 0)),
    'right': ((1, 0, 0), (0, 0, -1), (0, -1, 0)),
    'left': ((-1, 0, 0), (0, 0, 1), (0, -1, 0)),
    'top': ((0, 1, 0), (1, 0, 0), (0, 0, 1)),
    'bottom': ((0, -1, 0), (1, 0, 0), (0, 0, -1)),
}
CORNERS = ((-1, -1), (1, -1), (1, 1), (-1, 1))


class View:
    def __init__(self, yaw, pitch, roll=0, d=7):
        self.a = [radians(v) for v in (yaw, pitch, roll)]
        self.d = d

    def R(self, p):
        x, y, z = p
        ya, pi, ro = self.a
        x, z = x * cos(ya) + z * sin(ya), -x * sin(ya) + z * cos(ya)
        y, z = y * cos(pi) - z * sin(pi), y * sin(pi) + z * cos(pi)
        x, y = x * cos(ro) - y * sin(ro), x * sin(ro) + y * cos(ro)
        return x, y, z

    def P(self, p):
        x, y, z = self.R(p)
        k = self.d / (self.d - z)
        return x * k, -y * k

    def f3(self, name, a, b):
        c, u, v = FACES[name]
        return tuple(c[i] + a * u[i] + b * v[i] for i in range(3))

    def fp(self, name, a, b):
        return self.P(self.f3(name, a, b))

    def quad(self, name):
        return [self.fp(name, a, b) for a, b in CORNERS]

    def facing(self, n, c):
        n, c = self.R(n), self.R(c)
        return -n[0] * c[0] - n[1] * c[1] + n[2] * (self.d - c[2]) > 0

    def vis(self, name):
        c = FACES[name][0]
        return self.facing(c, c)


def add(p, q, k=1):
    return tuple(a + k * b for a, b in zip(p, q))


def ring(pts):
    return [('M', pts[0])] + [('L', p) for p in pts[1:]] + [('Z',)]


def S(role, *rings, op=1, inset=False):
    return dict(role=role, rings=rings, op=op, inset=inset)


def inset(pts, g):
    """Shrink a convex polygon by g on every side (single-colour version: gaps instead of tones)."""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    s = 1 if area > 0 else -1
    lines = []
    for i in range(n):
        (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        ln = hypot(dx, dy)
        lines.append((x1 - dy / ln * s * g, y1 + dx / ln * s * g, dx, dy))
    out = []
    for i in range(n):
        x1, y1, dx1, dy1 = lines[i - 1]
        x2, y2, dx2, dy2 = lines[i]
        t = ((x2 - x1) * dy2 - (y2 - y1) * dx2) / (dx1 * dy2 - dy1 * dx2)
        out.append((x1 + t * dx1, y1 + t * dy1))
    return out


def fmt(v, nd=1):
    s = f'{v:.{nd}f}'
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def render(shapes, pal, size=400, cx=256, cy=256, mono=None, gap=0.07, snap=0, nd=1):
    prep = []
    for sh in shapes:
        d = sh.get('d')
        if d is None:
            rings = list(sh['rings'])
            if mono and sh.get('inset'):
                rings[0] = inset(rings[0], gap)
            d = [c for r in rings for c in ring(r)]
        prep.append((sh, d))
    xs, ys = [], []
    for sh, d in prep:
        pad = sh.get('sw', 0) / 2
        for c in d:
            for p in c[1:]:
                xs += [p[0] - pad, p[0] + pad]
                ys += [p[1] - pad, p[1] + pad]
    k = size / max(max(xs) - min(xs), max(ys) - min(ys))
    ox, oy = cx - k * (max(xs) + min(xs)) / 2, cy - k * (max(ys) + min(ys)) / 2

    def T(p):
        x, y = ox + k * p[0], oy + k * p[1]
        if snap:
            x, y = round(x / snap) * snap, round(y / snap) * snap
        return fmt(x, nd) + ' ' + fmt(y, nd)

    out = []
    for sh, d in prep:
        ds = ''.join(c[0] + ' '.join(T(p) for p in c[1:]) for c in d)
        col = mono or pal[sh['role']]
        if 'sw' in sh:
            out.append(f'<path d="{ds}" fill="none" stroke="{col}" stroke-width="{fmt(k * sh["sw"], 2)}" '
                       f'stroke-linecap="round" stroke-linejoin="round"/>')
        else:
            op = f' opacity="{sh["op"]}"' if sh.get('op', 1) != 1 and not mono else ''
            rule = ' fill-rule="evenodd"' if ds.count('M') > 1 else ''
            out.append(f'<path d="{ds}" fill="{col}"{rule}{op}/>')
    return '\n'.join(out)


def faces(V, tones, holes=None):
    holes = holes or {}
    return [S(tones[f], V.quad(f), *holes.get(f, ()), inset=True) for f in tones if V.vis(f)]


TONES = dict(top='hi', front='mid', left='lo', right='lo')


# ---- directions (lv: 0 = full drawing, 1 = 32 px drawing, 2 = 16 px drawing) ----

def dir_a(lv=0):
    """Solid three-tone cube caught mid-tumble."""
    return faces(View(35, 28, -14, 7), TONES)


def dir_b(lv=0):
    """Pure wireframe, hidden edges thinner."""
    V = View(30, 22, 16, 5)
    names = (('left', 'right'), ('bottom', 'top'), ('back', 'front'))
    pts = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
    front, back = [], []
    for i, p in enumerate(pts):
        for q in pts[i + 1:]:
            same = [a for a in range(3) if p[a] == q[a]]
            if len(same) != 2:
                continue
            seen = any(V.vis(names[a][p[a] > 0]) for a in same)
            (front if seen else back).extend([('M', V.P(p)), ('L', V.P(q))])
    w = (0.1, 0.15, 0.2)[lv]
    return [dict(role='lo', d=back, sw=w * 0.5), dict(role='mid', d=front, sw=w)]


def dir_c(lv=0):
    """Glenz: every face a low pyramid of four glass triangles, back side showing through."""
    V = View(38, 30, 10, 6)
    tris = []
    for name, (c, u, v) in FACES.items():
        apex = tuple(1.42 * x for x in c)
        q = [V.f3(name, a, b) for a, b in CORNERS]
        for i in range(4):
            p1, p2 = q[i], q[(i + 1) % 4]
            cen = tuple((apex[j] + p1[j] + p2[j]) / 3 for j in range(3))
            e1, e2 = add(p2, p1, -1), add(apex, p1, -1)
            n = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
            if sum(a * b for a, b in zip(n, cen)) < 0:
                n = tuple(-a for a in n)
            tris.append((V.R(cen)[2], V.facing(n, cen), 'mid' if i % 2 == 0 else 'glass',
                         [V.P(apex), V.P(p1), V.P(p2)]))
    tris.sort(key=lambda t: t[0])
    return [S(role, pts, op=0.72 if fr else 0.38) for _, fr, role, pts in tris]


def dir_d(lv=0):
    """Box seen from the front with two horns: the plainest devil."""
    V = View(0, 30, 0, 5)
    sh = faces(V, dict(top='hi', front='mid'))
    for s in (-1, 1):
        c = V.P((s, 1, -1))
        b1, b2 = V.fp('top', s, 0.1), V.fp('top', s * 0.45, -1)
        tip = (c[0] + s * 0.04, c[1] - 0.85)
        sh.append(dict(role='lo', d=[('M', b1), ('Q', (c[0] + s * 0.5, c[1] - 0.15), tip),
                                     ('Q', (c[0] + s * 0.0, c[1] - 0.25), b2), ('Z',)]))
    return sh


def dir_e(lv=0):
    """Corner view: the two lower faces carry one eye each, the projection makes the frown."""
    V = View(45, 35.264, 0, 9)
    eye = ([(-0.62, -0.42), (0.6, -0.42), (0.6, 0.04), (-0.05, 0.04)],
           [(-0.68, -0.48), (0.64, -0.48), (0.64, 0.1), (-0.1, 0.1)],
           [(-0.72, -0.55), (0.66, -0.55), (0.66, 0.2), (-0.15, 0.2)])[lv]
    r, hh = ((0.3, 1.0), (0.34, 1.1), (0.4, 1.2))[lv]
    le = [V.fp('left', a, b) for a, b in eye]
    re = [V.fp('front', -a, b) for a, b in eye]
    sh = faces(V, dict(top='hi', left='mid', front='lo'), dict(left=(le,), front=(re,)))
    # horns: slim pyramids standing on the top face, lit like the cube (left side mid, front side lo)
    for s in (-1, 1):
        q = lambda dx, dz: V.P((s * 0.52 + dx * r, 1, s * 0.52 + dz * r))
        tip = V.P((s * 0.68, 1 + hh, s * 0.68))
        if lv == 2:
            sh.append(S('mid', [tip, q(-1, -1), q(-1, 1), q(1, 1)]))
        else:
            sh += [S('mid', [tip, q(-1, -1), q(-1, 1)], inset=True), S('lo', [tip, q(-1, 1), q(1, 1)], inset=True)]
    return sh


def dir_f(lv=0):
    """The D of DEViLBOX cut through the big face."""
    V = View((-24, -20, -16)[lv], 20, 0, 6)
    t = (0.28, 0.3, 0.36)[lv]
    k = (1, 1.05, 1.15)[lv]
    o = [(-0.55, -0.68), (0.12, -0.68), (0.6, -0.2), (0.6, 0.2), (0.12, 0.68), (-0.55, 0.68)]
    i = [(-0.55 + t, -0.68 + t), (0.12 - 0.414 * t, -0.68 + t), (0.6 - t, -0.2 + 0.414 * t),
         (0.6 - t, 0.2 - 0.414 * t), (0.12 - 0.414 * t, 0.68 - t), (-0.55 + t, 0.68 - t)]
    P = lambda r: [V.fp('front', a * k, b * k) for a, b in r]
    return faces(V, TONES, dict(front=(P(o), P(i))))


def dir_g(lv=0):
    """Flat cube with a devil's tail coming round from behind."""
    V = View(40, 26, 0, 7)
    s = V.fp('front', 1, 0.55)
    p = lambda x, y: (s[0] + x, s[1] + y)
    e = p(0.5, -1.75)
    tail = dict(role='hi', sw=0.17, d=[('M', p(-0.2, 0.05)), ('Q', p(0.75, 0.45), p(0.7, -0.5)),
                                       ('Q', p(0.67, -1.2), e)])
    dx, dy = e[0] - p(0.67, -1.2)[0], e[1] + 1.2 - s[1]
    ln = hypot(dx, dy)
    dx, dy = dx / ln, dy / ln
    q = lambda f, w: (e[0] + dx * f - dy * w, e[1] + dy * f + dx * w)
    return [tail, S('hi', [q(0.5, 0), q(-0.08, 0.3), q(0.05, 0), q(-0.08, -0.3)])] + faces(V, TONES)


def dir_h(lv=0):
    """Level bars cut through the front face: the music box."""
    V = View(28, 24, 0, 6)
    bars = [[V.fp('front', x + a, b) for a, b in ((-0.14, top), (0.14, top), (0.14, 0.7), (-0.14, 0.7))]
            for x, top in ((-0.57, 0.1), (-0.19, -0.5), (0.19, -0.15), (0.57, -0.7))]
    return faces(V, TONES, dict(front=bars))


DIRS = [
    ('A', 'tumble', 'Tumble', dir_a, 'Solid cube in three flat reds, frozen mid-rotation. The plain classic vector cube.'),
    ('B', 'wire', 'Wire', dir_b, 'Pure line vectors, all twelve edges, the hidden ones thinner.'),
    ('C', 'glenz', 'Glenz', dir_c, 'Glass vector: each face a low pyramid of four triangles in red and pale glass, the back showing through.'),
    ('D', 'horned', 'Horned', dir_d, 'The box from the front with two horns. Reads as a devil at once, less as a demo cube.'),
    ('E', 'face', 'Face', dir_e, 'Corner view. One eye cut through each lower face; the perspective alone gives the frown. Two faceted horns on the top corners.'),
    ('F', 'letter', 'Letter', dir_f, 'The D of DEViLBOX cut through the large face, projected with the cube.'),
    ('G', 'tail', 'Tail', dir_g, 'Flat cube with a pointed tail coming round from behind.'),
    ('H', 'levels', 'Levels', dir_h, 'Four level bars cut through the front face: the music box.'),
]
BEST = ['E', 'A', 'F']
REC = 'E'
REC_WHY = 'it is the only one that says both devil and vector cube, and its two eyes still read at 16 px.'
BY = {d[0]: d for d in DIRS}


# ---- wordmark, drawn: cap height 100, stroke 20, chamfered corners ----

def wordmark(col, dot=RED):
    out, x = [], 0

    def stroke(pts, closed=False):
        d = 'M' + 'L'.join(f'{fmt(x + px)} {fmt(py)}' for px, py in pts) + ('Z' if closed else '')
        out.append(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="20" stroke-linejoin="miter" stroke-miterlimit="8"/>')

    def fill(pts, c=None):
        d = 'M' + 'L'.join(f'{fmt(x + px)} {fmt(py)}' for px, py in pts) + 'Z'
        out.append(f'<path d="{d}" fill="{c or col}"/>')

    def vee(w, h):
        m = w / 2
        yin = (m - h) * 100 / (m - h / 2)
        fill([(0, 0), (h, 0), (m, yin), (w - h, 0), (w, 0), (m + h / 2, 100), (m - h / 2, 100)])

    letters = [
        (74, lambda: stroke([(10, 10), (44, 10), (64, 30), (64, 70), (44, 90), (10, 90)], True)),
        (60, lambda: (stroke([(60, 10), (10, 10), (10, 90), (60, 90)]), stroke([(10, 50), (52, 50)]))),
        (84, lambda: vee(84, 23)),
        (20, lambda: (fill([(0, 38), (20, 38), (20, 100), (0, 100)]), fill([(0, 6), (20, 6), (20, 26), (0, 26)], dot))),
        (56, lambda: stroke([(10, 0), (10, 90), (56, 90)])),
        (72, lambda: (stroke([(10, 10), (46, 10), (60, 24), (60, 38), (48, 50), (62, 62), (62, 78), (50, 90), (10, 90)], True),
                      stroke([(10, 50), (48, 50)]))),
        (78, lambda: stroke([(30, 10), (48, 10), (68, 30), (68, 70), (48, 90), (30, 90), (10, 70), (10, 30)], True)),
        (82, lambda: (fill([(0, 0), (24, 0), (82, 100), (58, 100)]), fill([(58, 0), (82, 0), (24, 100), (0, 100)]))),
    ]
    for w, draw in letters:
        draw()
        x += w + 18
    return '\n'.join(out), x - 18


def lockup(key, kind, pal, col):
    wm, ww = wordmark(col)
    fn = BY[key][3]
    if kind == 'horizontal':
        k = 1.1
        vb = f'0 0 {fmt(270 + ww * k + 24)} 240'
        body = render(fn(), pal, size=204, cx=126, cy=120) + f'\n<g transform="translate(270 65) scale({k})">\n{wm}\n</g>'
    else:
        k = 0.8
        w = ww * k + 60
        vb = f'0 0 {fmt(w)} 500'
        body = render(fn(), pal, size=300, cx=w / 2, cy=176) + f'\n<g transform="translate(30 380) scale({k})">\n{wm}\n</g>'
    return vb, body


def svg(body, vb='0 0 512 512'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">\n{body}\n</svg>\n'


def write(name, text):
    with open(os.path.join(OUT, name), 'w') as f:
        f.write(text)


def small(key, px, pal, mono=None):
    return render(BY[key][3]({16: 2, 32: 1}[px]), pal, size=px - 1, cx=px / 2, cy=px / 2, snap=0.5, nd=1, mono=mono)


def tile(key, pal, bg, rx):
    r = f' rx="{rx}"' if rx else ''
    size = 290 if not rx else 340
    return f'<rect width="512" height="512"{r} fill="{bg}"/>\n' + render(BY[key][3](), pal, size=size)


def build_files():
    for key, slug, _, fn, _ in DIRS:
        write(f'{key.lower()}-{slug}.svg', svg(render(fn(), PAL_DARK)))
    for key in BEST:
        slug = f'{key.lower()}-{BY[key][1]}'
        for px in (16, 32):
            write(f'{slug}-{px}.svg', svg(small(key, px, PAL_DARK), f'0 0 {px} {px}'))
        write(f'{slug}-maskable.svg', svg(tile(key, PAL_DARK, INK, 0)))
        write(f'{slug}-on-dark.svg', svg(tile(key, PAL_DARK, INK, 112)))
        write(f'{slug}-on-light.svg', svg(tile(key, PAL_LIGHT, PAPER, 112)))
        write(f'{slug}-mono.svg', svg(render(BY[key][3](), None, mono='currentColor')))
        for kind in ('horizontal', 'stacked'):
            for tone, pal, col in (('dark', PAL_DARK, TEXT_ON_DARK), ('light', PAL_LIGHT, TEXT_ON_LIGHT)):
                vb, body = lockup(key, kind, pal, col)
                write(f'{slug}-lockup-{kind}-on-{tone}.svg', svg(body, vb))


# ---- comparison page ----

CSS = '''
*{box-sizing:border-box}
body{margin:0;background:#121214;color:#d4d4d8;font:14px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1100px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:22px;font-weight:600;margin:0 0 10px;color:#f4f4f5}
h2{font-size:17px;font-weight:600;margin:0 0 4px;color:#f4f4f5}
h3{font-size:13px;font-weight:500;color:#a1a1aa;margin:20px 0 8px}
p{margin:0 0 10px;max-width:72ch}
svg{display:block;max-width:100%}
.card{background:#1a1a1d;border:1px solid #2b2b30;border-radius:8px;padding:16px;margin:20px 0}
.rec{color:#ff8a7d}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.pan{border-radius:6px;padding:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;min-width:0}
.dark{background:#0b0b0d;color:#ededee}
.light{background:#f4f4f5;color:#18181b}
.big{width:100%;max-width:256px;height:auto;aspect-ratio:1}
.wide{width:100%;height:auto}
.sizes{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;justify-content:center}
figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:4px}
figcaption{font-size:11px;opacity:.65}
.phone{background:#2a2d35;border-radius:22px;padding:18px 14px 12px;display:grid;grid-template-columns:repeat(4,56px);gap:8px 12px;justify-content:center}
.tile{width:56px;height:56px;border-radius:13px;background:#141216;display:grid;place-items:center;overflow:hidden}
.ph{background:#4a4e59}
.lab{font-size:10px;text-align:center;color:#e4e4e7;margin-top:4px}
.tabs{display:flex;align-items:flex-end;padding:8px 8px 0;border-radius:6px;width:100%;max-width:300px}
.tab{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:8px 8px 0 0;font-size:12px;flex:1}
.tabs.d{background:#1f2023}.d .tab{background:#35363a;color:#e8eaed}
.tabs.l{background:#dee1e6}.l .tab{background:#fff;color:#202124}
.x{margin-left:auto;opacity:.55}
.round{border-radius:50%;overflow:hidden}.squircle{border-radius:22%;overflow:hidden}
'''


def build_page():
    syms = {}

    def sym(sid, vb, body):
        syms[sid] = f'<symbol id="{sid}" viewBox="{vb}">\n{body}\n</symbol>'
        return sid

    def use(sid, px=None, cls=''):
        size = f' width="{px}" height="{px}"' if px else ''
        c = f' class="{cls}"' if cls else ''
        return f'<svg{size}{c} viewBox="{syms[sid].split(chr(34))[3]}" role="img"><use href="#{sid}"/></svg>'

    pals = dict(d=PAL_DARK, l=PAL_LIGHT)
    for key, _, _, fn, _ in DIRS:
        for t, pal in pals.items():
            sym(f'{t}-{key}', '0 0 512 512', render(fn(), pal))
            if key in BEST:
                for px in (16, 32):
                    sym(f'{t}{px}-{key}', f'0 0 {px} {px}', small(key, px, pal))
    for key in BEST:
        sym(f'mono-{key}', '0 0 512 512', render(BY[key][3](), None, mono='currentColor'))
        sym(f'mask-{key}', '0 0 512 512', tile(key, PAL_DARK, INK, 0))
        for kind in ('horizontal', 'stacked'):
            for t, pal in pals.items():
                vb, body = lockup(key, kind, pal, 'currentColor')
                sym(f'{kind[0]}{t}-{key}', vb, body)

    def at(key, t, px):
        sid = f'{t}{px}-{key}' if key in BEST and px in (16, 32) else f'{t}-{key}'
        return use(sid, px)

    def sizes(key, t):
        return '<div class="sizes">' + ''.join(
            f'<figure>{at(key, t, px)}<figcaption>{px}</figcaption></figure>' for px in (180, 64, 32, 16)) + '</div>'

    def tabs(key, t, cls):
        return f'<div class="tabs {cls}"><div class="tab">{at(key, t, 16)}<span>DEViLBOX</span><span class="x">&#215;</span></div></div>'

    parts = []
    for key, slug, name, fn, desc in DIRS:
        best = key in BEST
        h = [f'<section class="card" id="{key}"><h2>{key} &middot; {name}</h2><p>{desc}</p>']
        if key == REC:
            h.append(f'<p class="rec">Recommended: {REC_WHY}</p>')
        h.append('<div class="grid">')
        for t, cls in (('d', 'dark'), ('l', 'light')):
            h.append(f'<div class="pan {cls}">{use(f"{t}-{key}", None, "big")}{sizes(key, t)}</div>')
        h.append('</div><h3>Phone home screen and browser tab</h3><div class="grid">')
        ph = '<div><div class="tile ph"></div><div class="lab">&nbsp;</div></div>'
        h.append(f'<div class="pan" style="background:none;padding:0"><div class="phone">{ph}'
                 f'<div><div class="tile">{use(f"d-{key}", 44)}</div><div class="lab">DEViLBOX</div></div>{ph}{ph}</div></div>')
        h.append(f'<div class="pan" style="background:none;padding:0">{tabs(key, "d", "d")}{tabs(key, "l", "l")}</div></div>')
        if best:
            h.append('<h3>Small-size drawings, enlarged (16 px and 32 px have their own simplified geometry)</h3><div class="grid">')
            for t, cls in (('d', 'dark'), ('l', 'light')):
                h.append(f'<div class="pan {cls}"><div class="sizes">'
                         f'<figure>{use(f"{t}16-{key}", 112)}<figcaption>16 px drawing</figcaption></figure>'
                         f'<figure>{use(f"{t}32-{key}", 112)}<figcaption>32 px drawing</figcaption></figure></div></div>')
            h.append('</div><h3>Maskable (ring = safe zone, then cropped round and rounded square) and single colour</h3><div class="grid">')
            ring_ = ('<svg width="120" height="120" viewBox="0 0 512 512"><use href="#mask-%s"/>'
                     '<circle cx="256" cy="256" r="204.8" fill="none" stroke="#9ca3af" stroke-width="4" stroke-dasharray="14 12"/></svg>' % key)
            h.append(f'<div class="pan dark"><div class="sizes">{ring_}'
                     f'<div class="round">{use(f"mask-{key}", 80)}</div><div class="squircle">{use(f"mask-{key}", 80)}</div></div></div>')
            h.append(f'<div class="pan dark"><div class="sizes">{use(f"mono-{key}", 120)}{use(f"mono-{key}", 32)}</div></div>')
            h.append(f'<div class="pan light"><div class="sizes">{use(f"mono-{key}", 120)}{use(f"mono-{key}", 32)}</div></div>')
            h.append('</div><h3>Logo lockups: horizontal and stacked</h3><div class="grid">')
            for t, cls in (('d', 'dark'), ('l', 'light')):
                h.append(f'<div class="pan {cls}">{use(f"h{t}-{key}", None, "wide")}'
                         f'<div style="width:60%">{use(f"s{t}-{key}", None, "wide")}</div></div>')
            h.append('</div>')
        h.append('</section>')
        parts.append('\n'.join(h))

    names = ', '.join(f'{k} {BY[k][2]}' for k in BEST)
    intro = f'''<h1>DEViLBOX icon proposals</h1>
<p>Eight directions for a red classic vector cube. Proposals only: nothing the app ships is changed. Today the favicon and the
manifest icon are both the stock Vite mark (public/vite.svg), and the name is plain text in the navigation bar.</p>
<p>How the request was read: &ldquo;classic vector cube&rdquo; is the flat-shaded or line-drawn rotating cube of Amiga demos.
&ldquo;With a logo&rdquo; is covered both ways: the cube beside or above a DEViLBOX wordmark (the lockups), and a mark on the cube
itself (E carries a face, F the letter D, H level bars).</p>
<p>Every cube is a real perspective projection; marks on a face are projected with it. The wordmark is drawn as geometry and
uses no font, so there is nothing to licence. The best three ({names}) also get 16 px and 32 px drawings, a maskable version,
a single-colour version and lockups. For the other directions the 16 and 32 px views are the full drawing scaled down.</p>'''
    page = ('<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width,initial-scale=1">\n'
            '<title>DEViLBOX icon proposals</title>\n<style>' + CSS + '</style></head><body>\n'
            '<svg width="0" height="0" style="position:absolute" aria-hidden="true">\n' + '\n'.join(syms.values()) + '\n</svg>\n'
            '<main>\n' + intro + '\n' + '\n'.join(parts) + '\n</main></body></html>\n')
    write('index.html', page)


if __name__ == '__main__':
    build_files()
    build_page()
    print('ok')
