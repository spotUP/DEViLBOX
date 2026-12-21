#!/bin/bash
# Builds public/nes/nsf/player{,-pal}.nes + .json (NSF host cartridge, see player.s there). Dev-time only; run through buildq.
# The screen code is cut by label out of public/nes/famistudio/player.s. Json: addresses are CPU addresses in the host
# bank (file offset = hostOffset + address - $8000) unless named otherwise; stubAddr is the run address in expansion RAM.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/public/nes/nsf"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
python3 - ../famistudio/player.s "$W" <<'PY'
import sys
s = open(sys.argv[1]).read()
def cut(a, b):
    i = s.index('\n' + a) + 1
    return s[i:s.index('\n' + b, i) + 1]
a = cut('; Screen (drafted design', '.segment "MUSIC"')
a = a.replace('.segment "ZEROPAGE"', '.segment "HOSTRAM"').replace('.segment "BSS"', '.segment "HOSTRAM"')
a = ''.join(l + '\n' for l in a.split('\n') if not l.startswith('fs_ptr:'))
nsub = cut('fs_title:', 'fs_tacc:')
for n, t in (('a', a), ('b', cut('fs_puttext:', 'fs_level:')), ('c', cut('fs_levels:', 'fs_envidx:')), ('d', nsub)):
    open(f'{sys.argv[2]}/screen-{n}.inc', 'w').write(t)
PY
for V in "" -pal; do
DEF=""; [ "$V" = -pal ] && DEF="-D PAL=1"
ca65 -g $DEF -I "$W" --bin-include-dir "$ROOT/public/nes" player.s -o "$W/p.o"
ld65 -C nsf.cfg -Ln "$W/p.lbl" -m "$W/p.map" "$W/p.o" -o "player$V.nes"
python3 - "$W/p.lbl" "player$V.json" "$V" <<'PY'
import hashlib, json, re, sys
lab = {}
for line in open(sys.argv[1]):
    m = re.match(r'^al\s+([0-9A-Fa-f]+)\s+\.(\w+)', line)
    if m: lab[m.group(2)] = int(m.group(1), 16)
h = hashlib.sha1()
for f in ['player.s', 'nsf.cfg', '../famistudio/player.s', '../screen.chr']: h.update(open(f, 'rb').read())
meta = {'imageOffset': 16, 'hostOffset': 16 + 6 * 0x2000, 'initAddr': lab['h_init'], 'playAddr': lab['h_play'], 'firstAddr': lab['fs_first'],
        'titleAddr': lab['fs_title'], 'authorAddr': lab['fs_author'], 'textLen': 32, 'chipAddr': lab['fs_chip'], 'chipLen': 16,
        'scrollAddr': lab['fs_scroll'], 'scrollLen': 128, 'nsubAddr': lab['fs_nsub'],
        'stubAddr': lab['x_stubs'], 'stubLoadAddr': lab['__XCODE_LOAD__'] + lab['x_stubs'] - 0x5C00, 'stubCount': 24,
        'shadowAddr': lab['x_sh'], 'shadow5Addr': lab['x_sh5'], 'nmiAddr': lab['x_nmi'], 'resetAddr': lab['x_reset'], 'irqAddr': lab['x_irq'],
        'callAddr': lab['x_call'], 'targetAddr': lab['x_target'],
        'sourceHash': hashlib.sha1((h.hexdigest() + sys.argv[3]).encode()).hexdigest()}
json.dump(meta, open(sys.argv[2], 'w'), indent=1)
print(meta)
PY
grep -E "^(CODE|XCODE|HOSTRAM) " "$W/p.map" | head -3 || true
done
