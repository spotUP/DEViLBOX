#!/bin/sh
# Build public/dos/radplay.com: Reality's RADPlayer (from the vendored AdPlug rad2.cpp; names stripped, see below) + DOS glue.
# QUICK BUILD (one small translation unit, seconds): no queue.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
out=${OUT_DIR:-$here/build}
mkdir -p "$out"
# The RADPlayer class: from its repeat-detection switch up to AdPlug's wrapper (writeOPL), exclusive.
sed -n '/^#ifndef RAD_DETECT_REPEATS/,/^static void writeOPL/p' \
  "$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp" | sed '$d' |
  # Only change: drop the 127 x 256-byte instrument name copies (32 KB) so driver + tune fit one 64 KB segment.
  # Names never reach the OPL; every register write is the vendored code's.
  sed -e 's/char                Name\[256\];/char                Name[1];/' \
      -e 's/inst\.Name\[i\] = \*s++;/s++;/' \
      -e 's/inst\.Name\[inst_namelen\] = .\\0.;/inst.Name[0] = 0;/' > "$out/rad2core.inc"
nice -n 19 clang++ -target i386-unknown-none-elf -m16 -march=i386 -Os -std=c++11 -ffreestanding -fno-exceptions -fno-rtti \
  -fno-pic -fno-stack-protector -fno-asynchronous-unwind-tables -fno-threadsafe-statics -mno-sse -mno-mmx -mno-80387 \
  -Wno-literal-conversion -I"$out" -c "$here/radplay.cpp" -o "$out/radplay.o"
node "$here/link-flat.mjs" "$out/radplay.o" "$root/public/dos/radplay.com"

# A2M / A2T: the vendored a2m-v2 player and its depackers, beside the shim headers (player.h, debug.h, libc).
# Floats stay on (x87); the frame pointer stays so EBP never addresses heap data through SS (64 KB limit).
src=$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src
for f in a2m-v2.cpp a2m-v2.h depack.c depack.h sixdepack.cpp sixdepack.h unlzh.c unlzh.h unlzss.c unlzss.h unlzw.c unlzw.h; do
  cp "$src/$f" "$out/$f"
done
nice -n 19 clang++ -target i386-unknown-none-elf -m16 -march=i386 -Os -std=c++11 -ffreestanding -fno-exceptions -fno-rtti \
  -fno-pic -fno-stack-protector -fno-asynchronous-unwind-tables -fno-threadsafe-statics -mno-sse -mno-mmx \
  -fno-omit-frame-pointer -fdata-sections -w -nostdinc -isystem "$(clang -print-resource-dir)/include" -I"$here/shim" -I"$out" -I"$here" \
  -c "$here/a2mplay.cpp" -o "$out/a2mplay.o"
node "$here/link-flat.mjs" "$out/a2mplay.o" "$root/public/dos/a2mplay.exe" --exe

# HSC, LDS, D00, CMF and LAA: AdPlug's players over the same libc, heap and glue (a2mplay.cpp with ADL set).
for f in hsc.cpp hsc.h lds.cpp lds.h d00.cpp d00.h cmf.cpp cmf.h cmfmcsop.cpp cmfmcsop.h mid.cpp mid.h mididata.h load_helper.h strnlen.h; do cp "$src/$f" "$out/$f"; done
nice -n 19 clang++ -DADL -target i386-unknown-none-elf -m16 -march=i386 -Os -std=c++11 -ffreestanding -fno-exceptions -fno-rtti \
  -fno-pic -fno-stack-protector -fno-asynchronous-unwind-tables -fno-threadsafe-statics -mno-sse -mno-mmx \
  -fno-omit-frame-pointer -fdata-sections -w -nostdinc -isystem "$(clang -print-resource-dir)/include" -I"$here/shim" -I"$out" -I"$here" \
  -c "$here/a2mplay.cpp" -o "$out/adlplay.o"
node "$here/link-flat.mjs" "$out/adlplay.o" "$root/public/dos/adlplay.exe" --exe
