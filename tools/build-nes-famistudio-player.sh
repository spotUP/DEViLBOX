#!/bin/bash
# Builds public/nes/famistudio/player.nes (NROM-256, FamiStudio sound engine) + player.json
# from public/nes/famistudio/player.s. Dev-time only; run through buildq.
# player.json: musicAddr/musicCap (song data area), dpcmAddr/dpcmCap, tickAddr (after famistudio_update),
# titleAddr/authorAddr/textLen: 32-byte uppercase ASCII slots shown on screen (see player.s); chipAddr/chipLen (16),
# scrollAddr/scrollLen (128), nsubAddr (1 byte subsong count), nmiAddr (NMI entry).
# Font and logo: public/nes/screen.chr, shared with public/nes/player.s.
# sourceHash (sha1 of player.s + fs.cfg + engine) for the staleness test.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/public/nes/famistudio"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
ENG="$ROOT/third-party/famistudio"
# Variants: player.nes (NROM), player-vrc6.nes (mapper 24, -D VRC6=1: 2A03 + 3 VRC6 channels) and
# player-fme7.nes (mapper 69, -D FME7=1, fs-fme7.cfg: 24 KB music at $6000 for 2A03 songs past the 16 KB NROM area),
# player-vrc6w.nes (mapper 24, -D VRC6W=1, same fs-fme7.cfg layout: 24 KB music at $6000 for VRC6 songs past 16 KB; the
# $6000-$7FFF part is copied from ROM bank 3 to PRG RAM at reset, see player.s).
# player-mmc5.nes (mapper 5, -D MMC5=1, fs.cfg NROM layout banked by MMC5 mode 3: 2A03 + 2 MMC5 pulses; no MMC5 PCM).
# player-s5b.nes (mapper 69, -D FME7=1 -D S5B=1, fs-fme7.cfg: the fme7 board + 3 Sunsoft 5B squares, 24 KB music at $6000).
# player-vrc7.nes (mapper 85 submapper 2, -D VRC7=1, fs.cfg layout as 8 KB banks 0-2 + fixed last: 2A03 + 6 VRC7 FM channels).
# player-n163-{1,2,4,8}.nes (mapper 19, -D N163=n = FAMISTUDIO_EXP_N163_CHN_CNT, fs.cfg layout: 2A03 + n N163 channels).
# player-n163-{1,2,4,8}w.nes (-D N163=n -D N163W=1, fs-n163w.cfg, 128 KB PRG: N163 songs past 16 KB; 8 KB common data at
# $8000 + channel streams in banks 0-11 mapped at $A000 per channel; bankAddr = fs_chn_bank, prgOffset = 16 + $18000).
# player-mmc5w.nes / player-vrc7w.nes (-D MMC5W=1 / -D VRC7W=1, fs-n163w.cfg): the same banked layout on the MMC5 and VRC7 boards.
# player-fds.bin (-D FDS=1, fs-fds.cfg: raw $6000-$DFFF disk program image, no iNES header, CHR not included; code $6000,
# music after it (musicAddr = fs_music, musicCap = up to the vectors at $DFF6), DPCM $C000; prgOffset = file offset of $8000). src/lib/export/nes/fdsDisk.ts packs it with screen.chr into a .fds side.
# player-pal.nes / player-fme7-pal.nes / player-vrc6-pal.nes / player-vrc6w-pal.nes /
# player-mmc5-pal.nes / player-mmc5w-pal.nes / player-vrc7-pal.nes / player-vrc7w-pal.nes (-D PAL=1): PAL-only engine (PAL note table, PAL tempo word), NES 2.0 header with
# byte 12 = 1 (PAL), 50-frame clock second: for PAL 2A03, VRC6, MMC5 and VRC7 songs (Furnace clockSel=1), whose periods 1906..2047 do not fit NTSC.
for V in "" pal fme7-pal vrc6-pal vrc6w-pal mmc5-pal mmc5w-pal vrc7-pal vrc7w-pal vrc6 fme7 vrc6w mmc5 mmc5w s5b vrc7 vrc7w n163-1 n163-2 n163-4 n163-8 n163-1w n163-2w n163-4w n163-8w fds; do
CFG=fs.cfg; DEF=""; OUT="player"; EXT=nes; LDEF=""
if [ "$V" = pal ]; then DEF="-D PAL=1"; OUT="player-$V"; fi
if [ "$V" = fme7-pal ]; then DEF="-D FME7=1 -D PAL=1"; OUT="player-$V"; CFG=fs-fme7.cfg; LDEF="-D __FILL__=0x16000"; fi
if [ "$V" = vrc6-pal ]; then DEF="-D VRC6=1 -D PAL=1"; OUT="player-$V"; fi
if [ "$V" = vrc6w-pal ]; then DEF="-D VRC6=1 -D VRC6W=1 -D PAL=1"; OUT="player-$V"; CFG=fs-fme7.cfg; fi
if [ "$V" = mmc5-pal ]; then DEF="-D MMC5=1 -D PAL=1"; OUT="player-$V"; fi
if [ "$V" = mmc5w-pal ]; then DEF="-D MMC5=1 -D MMC5W=1 -D PAL=1"; OUT="player-$V"; CFG=fs-n163w.cfg; fi
if [ "$V" = vrc7-pal ]; then DEF="-D VRC7=1 -D PAL=1"; OUT="player-$V"; fi
if [ "$V" = vrc7w-pal ]; then DEF="-D VRC7=1 -D VRC7W=1 -D PAL=1"; OUT="player-$V"; CFG=fs-n163w.cfg; fi
if [ "$V" = vrc6 ]; then DEF="-D VRC6=1"; OUT="player-$V"; fi
if [ "$V" = fme7 ]; then DEF="-D FME7=1"; OUT="player-$V"; CFG=fs-fme7.cfg; LDEF="-D __FILL__=0x16000"; fi
if [ "$V" = mmc5 ]; then DEF="-D MMC5=1"; OUT="player-$V"; fi
if [ "$V" = mmc5w ]; then DEF="-D MMC5=1 -D MMC5W=1"; OUT="player-$V"; CFG=fs-n163w.cfg; fi
if [ "$V" = vrc7w ]; then DEF="-D VRC7=1 -D VRC7W=1"; OUT="player-$V"; CFG=fs-n163w.cfg; fi
if [ "$V" = vrc6w ]; then DEF="-D VRC6=1 -D VRC6W=1"; OUT="player-$V"; CFG=fs-fme7.cfg; fi
if [ "$V" = s5b ]; then DEF="-D FME7=1 -D S5B=1"; OUT="player-$V"; CFG=fs-fme7.cfg; LDEF="-D __FILL__=0x16000"; fi
if [ "$V" = vrc7 ]; then DEF="-D VRC7=1"; OUT="player-$V"; fi
case "$V" in n163-*w) N=${V#n163-}; DEF="-D N163=${N%w} -D N163W=1"; OUT="player-$V"; CFG=fs-n163w.cfg;; n163-*) DEF="-D N163=${V#n163-}"; OUT="player-$V";; esac
if [ "$V" = fds ]; then DEF="-D FDS=1"; OUT="player-$V"; CFG=fs-fds.cfg; EXT=bin; fi
ca65 -g $DEF -I "$ENG" --bin-include-dir "$ENG" --bin-include-dir "$ROOT/public/nes" player.s -o "$W/p.o"
ld65 -C $CFG $LDEF -Ln "$W/p.lbl" -m "$W/p.map" "$W/p.o" -o $OUT.$EXT
grep -A3 "^CODE " "$W/p.map" | head -2 || true
python3 - "$W/p.lbl" "$ENG/famistudio_ca65.s" "$OUT.json" "$V" "$CFG" <<'PY'
import hashlib, json, re, sys
lab = {}
for line in open(sys.argv[1]):
    m = re.match(r'^al\s+([0-9A-Fa-f]+)\s+\.(\w+)', line)
    if m: lab[m.group(2)] = int(m.group(1), 16)
fme7 = sys.argv[4] in ('fme7', 'fme7-pal', 'vrc6w', 'vrc6w-pal', 's5b')  # music at $6000, fs-fme7.cfg layout
fds = sys.argv[4] == 'fds'  # fs-fds.cfg: raw $6000 image, no header
music = lab['fs_music'] if fds else 0x6000 if fme7 else 0x8000  # fds: music follows the code
assert lab['fs_music'] == music and lab['fs_dpcm'] == 0xC000, lab
h = hashlib.sha1()
for f in ['player.s', sys.argv[5], sys.argv[2], '../screen.chr']: h.update(open(f, 'rb').read())
# prgOffset = file offset of CPU $8000 (fs-fme7.cfg: file offset = 16 + __FILL__ - $6000 + CPU address; fs-fds.cfg: CPU address - $6000)
n163w = sys.argv[5] == 'fs-n163w.cfg'  # banked N163: 8 KB fixed music window, stream banks before the fs.cfg area
meta = {'musicAddr': music, 'musicCap': 0xDFF6 - music if fds else 0x6000 if fme7 else 0x2000 if n163w else 0x4000, 'dpcmAddr': 0xC000, 'dpcmCap': 0x1FF6 if fds else 0x2000,
        'prgOffset': 0x2000 if fds else 16 + 0x8000 if fme7 else 16 + 0x18000 if n163w else 16, 'tickAddr': lab['fs_tick'], 'titleAddr': lab['fs_title'], 'authorAddr': lab['fs_author'], 'textLen': 32,
        'chipAddr': lab['fs_chip'], 'chipLen': 16, 'scrollAddr': lab['fs_scroll'], 'scrollLen': 128, 'nsubAddr': lab['fs_nsub'], 'nmiAddr': lab['fs_nmi'], 'taccAddr': lab['fs_tacc'], 'sourceHash': h.hexdigest()}
meta['sourceHash'] = hashlib.sha1((meta['sourceHash'] + sys.argv[4]).encode()).hexdigest() if sys.argv[4] else meta['sourceHash']
if sys.argv[4] in ('fme7', 'fme7-pal', 's5b'):  # -D FME7=1 DPCM bank switching, ld65 -D __FILL__=0x16000: 128 KB PRG, banks 11-15 at $6000-$FFFF
    meta['prgOffset'] = 16 + 0x18000  # CPU $8000 = bank 12
    meta['dpcmBanks'] = [14] + list(range(11))  # PRG bank per 8 KB DPCM bank: 14 = $C000 at reset, then filler banks 0-10 (96 KB)
if sys.argv[4] in ('mmc5w', 'vrc7w', 'mmc5w-pal', 'vrc7w-pal'): meta['dpcmBanks'] = [14, 13]  # 16 KB of DPCM; banks 0-11 hold the channel streams
if 'fs_chn_bank' in lab: meta['bankAddr'] = lab['fs_chn_bank']  # n163w: 32 bytes, PRG bank per channel stream ($ff = fixed window)
if 'fs_nsfinit' in lab: meta['nsfInitAddr'], meta['nsfPlayAddr'] = lab['fs_nsfinit'], lab['fs_nsfplay']
json.dump(meta, open(sys.argv[3], 'w'), indent=1)
print(meta)
PY
done
