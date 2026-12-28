#!/bin/sh
# Builds public/zx/furplayer.bin + furplayer.json (player for Furnace AY songs, ZX Spectrum 128) from furplayer.asm.
# Needs sjasmplus. Takes under a second.
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
trap 'rm -rf "$W"' EXIT
cd "$ROOT/public/zx"
sjasmplus --nologo --msg=err --raw="$W/p.bin" --sym="$W/p.sym" furplayer.asm
cp "$W/p.bin" furplayer.bin
python3 - "$W/p.sym" furplayer.bin furplayer.json <<'PY'
import json, os, re, sys
sym = {}
for line in open(sys.argv[1]):
    m = re.match(r'^(\w+):\s+EQU\s+0x([0-9A-Fa-f]+)', line)
    if m: sym[m.group(1)] = int(m.group(2), 16)
load = 0x8000
json.dump({'loadAddress': load, 'entry': load, 'size': os.path.getsize(sys.argv[2]), 'songAddress': sym['SONG'],
           'pitchTable': sym['PTAB'], 'dataAddress': 0xC000, 'bankSize': 16384, 'usableBanks': [0, 1, 3, 4, 6, 7],
           'macroSlots': sym['NSLOT'], 'rateOffset': sym['RATE'] - load, 'tickAddress': sym['TICKN'], 'playAddress': sym['PLAY'], 'varsEnd': sym['VARSEND']},
          open(sys.argv[3], 'w'), indent=1)
PY
