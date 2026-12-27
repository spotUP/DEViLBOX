# Builds the Up Rough Ting logo drafts: static Up Rough logo (state at 7.2 s of its own animation) + "ting" outlines.
import re, json, subprocess, sys, os, math
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
S = os.path.dirname(os.path.abspath(__file__))
OUT = S + '/work'
src = open('/Users/spot/Code/DEViLBOX/public/assets/up-rough-logo.svg').read()
st = src[src.find('<style>') + 7:src.find('</style>')]
body = src[src.find('</style>') + 8:src.rfind('</svg>')]
T = 60.0  # 7.2 s of 12 s: the complete, still logo (UpRoughLogo.tsx COMPLETE_MS)
kf = {}
for m in re.finditer(r'@keyframes (\w+) \{((?:[^{}]*\{[^{}]*\})*)\s*\}', st):
    ks = [(float(p), b.split('animation-timing-function')[0].strip()) for p, b in re.findall(r'([\d.]+)% \{([^}]*)\}', m.group(2))]
    lo = [k for k in ks if k[0] <= T][-1]; hi = [k for k in ks if k[0] >= T][0]
    assert lo[1] == hi[1] or 'visibility' in lo[1], m.group(1)  # nothing is mid-move at 7.2 s
    kf[m.group(1)] = lo[1]
def static_tag(m):
    tag = m.group(0)
    sm = re.search(r' style="animation: ([^"]*)"', tag)
    if not sm: return tag
    tag = tag.replace(sm.group(0), '')
    for name in re.findall(r'\ba\d+_\w+', sm.group(1)):
        prop, val = kf[name].rstrip(';').split(':', 1); val = val.strip()
        if prop == 'd': val = re.match(r"path\('(.*)'\)", val).group(1)
        if prop in ('transform', 'stroke-dashoffset'): val = val.replace('px', '')
        tag = re.sub(r' %s="[^"]*"' % prop, '', tag)
        tag = tag[:-2] + ' %s="%s"/>' % (prop, val) if tag.endswith('/>') else tag[:-1] + ' %s="%s">' % (prop, val)
    return tag
logo = re.sub(r'<(?:g|path)\b[^>]*>', static_tag, body)
assert 'animation' not in logo
# drop the three start dots, hidden in the complete logo
logo = re.sub(r'<g visibility="hidden"[^>]*>(?:<g[^>]*>)?<path d="M0-14.1[^>]*/>(?:</g>)?</g>', '', logo)
open(OUT + '/uprough-static.svg', 'w').write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="46 174 546 129">' + logo + '</svg>')

def ting(fontfile, feats=''):
    f = TTFont(fontfile); gs = f.getGlyphSet()
    sh = json.loads(subprocess.check_output(['hb-shape', '--output-format=json', '--features=' + feats, fontfile, 'ting']))
    pen = SVGPathPen(gs, lambda v: ('%.1f' % v).rstrip('0').rstrip('.')); bp = BoundsPen(gs); x = 0
    for g in sh:
        t = (1, 0, 0, -1, x + g.get('dx', 0), -g.get('dy', 0))
        gs[g['g']].draw(TransformPen(pen, t)); gs[g['g']].draw(TransformPen(bp, t)); x += g['ax']
    return pen.getCommands(), bp.bounds  # y down, baseline at 0

VB = (0, 100, 760, 400)  # mask area; each file's viewBox is its own ink box + 14
def compose(key, d, bounds, width, angle, right, bottom, logo_col, ting_col, gap=7, skew=0, vb='0 100 760 400'):
    x0, y0, x1, y1 = bounds; s = width / (x1 - x0)
    # anchor: the right end of the baseline lands on (right, bottom)
    tf = 'translate(%g %g) rotate(%g) skewX(%g) scale(%.5f) translate(%g %g)' % (right, bottom, angle, skew, s, -x1, 0)
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s">' % vb +
        '<title>Up Rough Ting</title>'
        '<defs><path id="t" d="%s"/><mask id="cut" maskUnits="userSpaceOnUse" x="%d" y="%d" width="%d" height="%d">' % ((d,) + VB) +
        '<rect x="%d" y="%d" width="%d" height="%d" fill="#fff"/>' % VB +
        '<use href="#t" transform="%s" fill="#000" stroke="#000" stroke-width="%.1f" stroke-linejoin="round"/></mask></defs>' % (tf, 2 * gap / s) +
        '<g mask="url(#cut)">' + logo.replace('#fff', logo_col) + '</g>'
        '<use href="#t" transform="%s" fill="%s"/></svg>' % (tf, ting_col))

PALE, WELL, ACCENT = '#f8f6f0', '#2b2a26', '#f4511e'  # UpRoughTingFront.tsx
V = json.load(open(S + '/variants.json'))
for key, v in V.items():
    d, b = ting(S + '/fonts/' + v['font'], v.get('feats', ''))
    a = (d, b, v['width'], v['angle'], v['right'], v['bottom'])
    kw = dict(gap=v.get('gap', 7), skew=v.get('skew', 0))
    # measure the ink box from a 1:1 render of the whole mask area, then crop every file of this version to it
    open(OUT + '/probe.svg', 'w').write(compose(key, *a, '#fff', '#fff', **kw))
    geo = subprocess.check_output('rsvg-convert -w 760 -b black %s/probe.svg | magick png:- -format %%@ info:' % OUT, shell=True).decode()
    w, h, x, y = map(int, re.match(r'(\d+)x(\d+)\+(\d+)\+(\d+)', geo).groups())
    kw['vb'] = '%d %d %d %d' % (x - 14, y + 100 - 14, w + 28, h + 28); print(key, 'viewBox', kw['vb'])
    open(OUT + '/up-rough-ting-%s-colour-on-dark.svg' % key, 'w').write(compose(key, *a, PALE, ACCENT, **kw))
    open(OUT + '/up-rough-ting-%s-colour-on-light.svg' % key, 'w').write(compose(key, *a, WELL, ACCENT, **kw))
    open(OUT + '/up-rough-ting-%s-single-colour-pale.svg' % key, 'w').write(compose(key, *a, PALE, PALE, **kw))
    open(OUT + '/up-rough-ting-%s-single-colour-dark.svg' % key, 'w').write(compose(key, *a, WELL, WELL, **kw))
    print(key, b)
