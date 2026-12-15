#!/bin/sh
# Builds and runs the DevilSID identity harness, the Phase 1 and 2 checks (devilsid_phase1_test.c, devilsid_phase2_test.c) and the SID3 / DevilSID CPU bench with the host compiler.
# Usage: gtultra-wasm/test/run_devilsid_test.sh <output dir> [register log]
# The log comes from capture_reglog.ts; default: the SID 303 acid test song's log next to this script.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-.}
log=${2:-$here/sid303-acid-test.reglog}
fur="$here/../../third-party/furnace-master/src/engine/platform/sound"
src="$here/../src"
mkdir -p "$out"
cc -O2 -c -I"$fur" "$fur/sid3.c" -o "$out/sid3.o"
cc -O2 -c "$src/devilsid/devilsid.c" -o "$out/devilsid.o"
cc -O2 -c -I"$fur" -I"$src" "$src/sid3host.c" -o "$out/sid3host.o"
cc -O2 -I"$fur" -I"$src" "$here/devilsid_identity_test.c" "$out/sid3.o" "$out/devilsid.o" "$out/sid3host.o" -o "$out/devilsid_identity_test"
cc -O2 -I"$fur" -I"$src" "$here/devilsid_bench.c" "$out/sid3.o" "$out/devilsid.o" -o "$out/devilsid_bench"
nice -n 19 "$out/devilsid_identity_test" "$log" > "$out/devilsid_identity_test.txt" || { cat "$out/devilsid_identity_test.txt"; exit 1; }
cat "$out/devilsid_identity_test.txt"
cc -O2 -I"$fur" -I"$src" "$here/devilsid_phase1_test.c" "$out/sid3.o" "$out/devilsid.o" -o "$out/devilsid_phase1_test"
nice -n 19 "$out/devilsid_phase1_test" > "$out/devilsid_phase1_test.txt" || { cat "$out/devilsid_phase1_test.txt"; exit 1; }
cat "$out/devilsid_phase1_test.txt"
cc -O2 -I"$src" "$here/devilsid_phase2_test.c" "$out/devilsid.o" -o "$out/devilsid_phase2_test"
nice -n 19 "$out/devilsid_phase2_test" > "$out/devilsid_phase2_test.txt" || { cat "$out/devilsid_phase2_test.txt"; exit 1; }
cat "$out/devilsid_phase2_test.txt"
cc -O2 -I"$fur" -I"$src" "$here/devilsid_phase3_test.c" "$out/sid3.o" "$out/devilsid.o" -lm -o "$out/devilsid_phase3_test"
nice -n 19 "$out/devilsid_phase3_test" > "$out/devilsid_phase3_test.txt" || { cat "$out/devilsid_phase3_test.txt"; exit 1; }
cat "$out/devilsid_phase3_test.txt"
nice -n 19 "$out/devilsid_bench" | tee "$out/devilsid_bench.txt"
