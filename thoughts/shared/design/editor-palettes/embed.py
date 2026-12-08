# Re-embed palettes.json into index.html's <script id="data"> block. Run: python3 embed.py
import json, re
h = open('index.html').read()
j = json.dumps(json.load(open('palettes.json')), separators=(',', ':')).replace('</', '<\\/')
h, n = re.subn(r'(?s)(<script type="application/json" id="data">).*?(</script>)', lambda m: m.group(1) + j + m.group(2), h, count=1)
assert n == 1, 'data block not found'
open('index.html', 'w').write(h)
# chrome block (optional, per editor): bevelled-panel look. Keys read by index.html (chromeKeys + renderCard).
for e in json.load(open('palettes.json'))['editors']:
    c = e.get('chrome')
    assert c is None or ({'panel', 'bevelLight', 'bevelDark'} <= set(c) and c.get('frame', 'sunken') in ('sunken', 'raised')), 'bad chrome block: ' + e['editor']
# SHOT_FILES: every image in shots/ (cards may only show files listed here); rebuilt so new captures are never dropped.
import os
h = open('index.html').read()
files = sorted(f for f in os.listdir('shots') if f.lower().endswith(('.png', '.jpg', '.jpeg', '.gif', '.webp')))
h, n = re.subn(r'var SHOT_FILES = new Set\(\[.*?\]\);', lambda m: 'var SHOT_FILES = new Set(' + json.dumps(files) + ');', h, count=1)
assert n == 1, 'SHOT_FILES line not found'
open('index.html', 'w').write(h)
