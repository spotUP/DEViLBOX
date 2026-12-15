#!/bin/sh
# Builds and runs the native sid3host harness with the host compiler.
# Usage: gtultra-wasm/test/run_sid3host_test.sh <output dir>
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-.}
fur="$here/../../third-party/furnace-master/src/engine/platform/sound"
src="$here/../src"
mkdir -p "$out"
cc -O2 -c -I"$fur" "$fur/sid3.c" -o "$out/sid3.o"
cc -O2 -c -I"$fur" -I"$src" "$src/sid3host.c" -o "$out/sid3host.o"
c++ -O2 -I"$fur" -I"$src" "$here/sid3host_test.cpp" "$src/resid/envelope.cpp" "$out/sid3.o" "$out/sid3host.o" -o "$out/sid3host_test"
"$out/sid3host_test" | tee "$out/sid3host_test.txt"
