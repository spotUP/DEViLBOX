#!/bin/zsh
# Per-tick check: the packed .COM (run in a minimal DOS on unicorn, INT 8 driven once per poll) against the vendored
# RADPlayer compiled natively. Both log (tick, register, value) for every OPL write; any difference fails the tick.
# Needs: python3 with unicorn (pip install unicorn in a venv; VENV=<dir>), clang++, npx tsx.
# usage: verify.sh <ticks> <song.rad>...
set -e
here=${0:A:h}; root=$here/../../..; out=${OUT_DIR:-${TMPDIR:-/tmp}/dos-rad-verify}; py=${VENV:+$VENV/bin/}python3
mkdir -p $out
sed -n '/^#ifndef RAD_DETECT_REPEATS/,/^static void writeOPL/p' "$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp" | sed '$d' > $out/rad2core.inc
nice -n 19 clang++ -O1 -std=c++11 -w -I$out $here/ref.cpp -o $out/ref
n=$1; shift
for f in "$@"; do
  npx tsx $here/pack.ts "$f" $out/t.com T TEST
  $out/ref "$f" $n | awk -v n=$n '$1<=n' > $out/t.ref
  nice -n 19 $py $here/dosharness.py $out/t.com $n 2>/dev/null | awk -v n=$n '$1<=n' > $out/t.dos
  if cmp -s $out/t.ref $out/t.dos; then echo "[OK] $(wc -l < $out/t.ref | tr -d ' ') writes, $((n + 1)) ticks: $f"
  else echo "[FAIL] first differing line $(cmp $out/t.ref $out/t.dos | awk '{print $NF}'): $f"; fi
done
