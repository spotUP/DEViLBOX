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
# -Oz here and for adlplay: with -Os a2mplay and adlplay3 reach the 4 KB stack. Floats stay on (x87); the frame pointer stays so EBP never addresses heap data through SS (64 KB limit).
src=$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src
for f in a2m-v2.cpp a2m-v2.h depack.c depack.h sixdepack.cpp sixdepack.h unlzh.c unlzh.h unlzss.c unlzss.h unlzw.c unlzw.h; do
  cp "$src/$f" "$out/$f"
done
nice -n 19 clang++ -target i386-unknown-none-elf -m16 -march=i386 -Oz -std=c++11 -ffreestanding -fno-exceptions -fno-rtti \
  -fno-pic -fno-stack-protector -fno-asynchronous-unwind-tables -fno-threadsafe-statics -mno-sse -mno-mmx \
  -fno-omit-frame-pointer -fdata-sections -w -nostdinc -isystem "$(clang -print-resource-dir)/include" -I"$here/shim" -I"$out" -I"$here" \
  -c "$here/a2mplay.cpp" -o "$out/a2mplay.o"
node "$here/link-flat.mjs" "$out/a2mplay.o" "$root/public/dos/a2mplay.exe" --exe

# HSC, LDS, D00, CMF, LAA and SCI (adlplay), ROL, EDL and IMF (adlplay2), the small tracker formats (adlplay3), KSM, XAD and S3M (adlplay4), PIS, MTR, PLX, Ultima 6, DTM, FMK and Herad (adlplay5), Westwood ADL (adlplay6), FMF, FTF, SIG, LEM Faust Music Creator (adlplay7) and EdLib with samples (adlplay8), each a segment of its own: AdPlug's players over the same libc, heap and glue (a2mplay.cpp with ADL set).
for f in hsc.cpp hsc.h lds.cpp lds.h d00.cpp d00.h cmf.cpp cmf.h cmfmcsop.cpp cmfmcsop.h mid.cpp mid.h mididata.h load_helper.h strnlen.h rol.cpp rol.h imf.cpp imf.h composer.cpp composer.h \
  protrack.cpp protrack.h amd.cpp amd.h sa2.cpp sa2.h dfm.cpp dfm.h cff.cpp cff.h mad.cpp mad.h bam.cpp bam.h mkj.cpp mkj.h xsm.cpp xsm.h \
  mtk.cpp mtk.h jbm.cpp jbm.h s3m.cpp s3m.h dmo.cpp dmo.h \
  mtr.cpp mtr.h dtm.cpp dtm.h pis.cpp pis.h plx.cpp plx.h u6m.cpp u6m.h herad.cpp herad.h fmk.cpp fmk.h adl.cpp adl.h \
  fmc.cpp fmc.h ksm.cpp ksm.h xad.cpp xad.h bmf.cpp bmf.h flash.cpp flash.h hybrid.cpp hybrid.h hyp.cpp hyp.h psi.cpp psi.h rat.cpp rat.h; do cp "$src/$f" "$out/$f"; done
# EDL: the converter and the guarded D00 player of bbmp's edl_cr.cpp, without its file provider and its command line
# program, and blast.c with its state off the 4 KB stack and running out of input reported as a damaged song.
bbmp=$root/wasm/chip-players/adplug-wasm/bbmp
{ echo '#include "d00.h"'; sed -e '/^#include/d' -e '/^extern "C" {$/,/^}$/d' -e '/^\/\/ AdPlug reads the D00 from memory/,/^\/\/ AdPlug.s D00 player, with a look/d' \
  -e '/^struct Output {/,$d' "$bbmp/misc/edl_cr.cpp"; echo '} }'; } > "$out/edl.inc"
cp "$bbmp/blast/blast.h" "$out/blast.h"
sed -e '/^#include <setjmp.h>/d' -e 's/longjmp(s->env, 1)/badSong()/' -e 's/setjmp(s.env) != 0/0/' -e '/jmp_buf env;/d' \
  -e 's/^    struct state s; /    static struct state s; /' "$bbmp/blast/blast.c" > "$out/blast.inc"
# FMF and FTF: bbmp's ppf_cr.cpp without its command line program; a2mplay.cpp stands in for its common.h.
{ sed -e '/^#include "common.h"/d' -e '/^int playPpfCr/,$d' "$bbmp/adlib/ppf_cr.cpp"; echo '}'; } > "$out/ppf.inc"
# SIG: bbmp's sig_cr.cpp up to its command line program. The 32-bit product fits (r is below 3009), and there is no 64-bit division here. Two tables share a name with ppf.inc.
sed "s/<cstdint>/<stdint.h>/" "$bbmp/adlib/sig_cr_tables.h" > "$out/sig_cr_tables.h"
{ sed -e '/^#include "common.h"/d' -e 's/static_cast<uint64_t>(r)/static_cast<uint32_t>(r)/' -e 's/kModOp/kSigModOp/g; s/kCarOp/kSigCarOp/g' -e '/^\/\/ The ticks a song lasts/,$d' "$bbmp/adlib/sig_cr.cpp"; echo '} }'; } > "$out/sig.inc"
# LEM: bbmp's lem_cr.cpp without its command line program.
{ sed -e '/^#include "common.h"/d' -e 's/kModOp/kLemModOp/g; s/kCarOp/kLemCarOp/g' -e '/^int playLemCr/,$d' "$bbmp/adlib/lem_cr.cpp"; echo '}'; } > "$out/lem.inc"
# D01: bbmp's d01_cr.cpp without its command line program, its mixer (the Sound Blaster plays the samples, sbdsp.h) and the pattern grid's
# event callback. All numbers fit 32 bits. sounding(): a chip voice is still in its order list.
{ sed -e '/^#include/d' -e 's/long long/int/g; s/\([0-9]\)LL/\1/g' -e '/^  std::function<void/d' -e '/^    if (onEvent) {$/,/^    }$/d' \
  -e '/^  \/\/ The sample voice, added/,/^  }$/d' -e 's/if (log_) log_->line("P off");/sbOff();/' -e 's/if (log_) log_->line("P " .*$/sbStart(start_, length_, tc);/' \
  -e 's/for (int op : {kCarOp\[c\], kModOp\[c\]}) {/for (int op : (const uint8_t[2]){kCarOp[c], kModOp[c]}) {/' \
  -e 's/^  double hz() const override.*/&\n  bool sounding() const { for (int t = 0; t < 9; t++) if (tr_[t].active) return true; return false; }/' \
  -e '/^\/\/ The path with its last extension/,$d' "$bbmp/adlib/d01_cr.cpp"; echo '} }'; } > "$out/d01.inc"
for f in adlplay adlplay2 adlplay3 adlplay4 adlplay5 adlplay6 adlplay7 adlplay8; do
  case $f in adlplay) def= ;; adlplay2) def=-DROL_EDL ;; adlplay3) def=-DTRACKERS ;; adlplay4) def=-DKSM_XAD ;; adlplay5) def=-DMORE ;; adlplay7) def=-DPIXEL ;; adlplay8) def=-DD01SB ;; *) def="-DMORE -DWESTWOOD" ;; esac
  nice -n 19 clang++ -DADL $def -target i386-unknown-none-elf -m16 -march=i386 -Oz -std=c++11 -ffreestanding -fno-exceptions -fno-rtti \
  -fno-pic -fno-stack-protector -fno-asynchronous-unwind-tables -fno-threadsafe-statics -mno-sse -mno-mmx \
  -fno-omit-frame-pointer -fdata-sections -w -nostdinc -isystem "$(clang -print-resource-dir)/include" -I"$here/shim" -I"$out" -I"$here" \
  -c "$here/a2mplay.cpp" -o "$out/$f.o"
  node "$here/link-flat.mjs" "$out/$f.o" "$root/public/dos/$f.exe" --exe
done
