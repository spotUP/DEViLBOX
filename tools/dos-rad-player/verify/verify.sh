#!/bin/zsh
# Per-tick check: the packed .COM (run in a minimal DOS on unicorn, INT 8 driven once per poll) against the vendored
# RADPlayer compiled natively. Both log (tick, register, value) for every OPL write; any difference fails the tick.
# The run ends with a key: the card must be silent after it.
# Needs: python3 with unicorn (pip install unicorn in a venv; VENV=<dir>), clang++, npx tsx.
# A2M/A2T songs run against AdPlug's a2m-v2 (ref-a2m.cpp); their logs also carry the PIT divisor per tick.
# HSC, LDS, D00, CMF, LAA, EDL, ROL and small tracker songs do the same against AdPlug's players (ref-adl.cpp).
# usage: verify.sh <ticks> <song.rad|.a2m|.a2t|.hsc|.lds|.ld0|.d00|.cmf|.laa|.edl|.rol|.amd|.xms|.sa2|.sat|.dfm|.cff|.mad|.bam|.mkj|.jbm|.xsm|.mtk|.dmo|.s3m|.ksm|.xad|.sci|.imf|.wlf|.pis|.mtr|.plx|.m|.dtm|.fmk|.sdb|.agd|.sqx|.hsq|.ha2|.adl|.fmf|.ftf|.as3m|.adlib|.sig|.lem|.sng|.d01|.fmt|.vib|.cal|.mus>...
# An .adl plays the tune the app opens, or SUBSONG=<number>. A .sig, .cal or .mus plays its first song, or SUBSONG=<number>.
# A .d01 also compares the samples (the .s01 beside it): "<tick> P <start> <length> <time constant> <checksum>" as the DMA chip reads them. NOSB=1: no card.
set -e
here=${0:A:h}; root=$here/../../..; out=${OUT_DIR:-${TMPDIR:-/tmp}/dos-rad-verify}; py=${VENV:+$VENV/bin/}python3
mkdir -p $out
sed -n '/^#ifndef RAD_DETECT_REPEATS/,/^static void writeOPL/p' "$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp" | sed '$d' > $out/rad2core.inc
nice -n 19 clang++ -O1 -std=c++11 -w -I$out $here/ref.cpp -o $out/ref
src=$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src; bio=$root/wasm/chip-players/adplug-wasm/libbinio-libbinio-1.5/src
if [[ ! -x $out/ref-a2m ]]; then
  for c in unlzw unlzh unlzss depack debug; do nice -n 19 clang -O1 -w -c -I$src $src/$c.c -o $out/$c.c.o; done
  nice -n 19 clang++ -O1 -std=c++11 -w -Dstricmp=strcasecmp -I$src -I$bio $here/ref-a2m.cpp $src/a2m-v2.cpp \
    $src/sixdepack.cpp $src/player.cpp $src/fprovide.cpp $bio/binfile.cpp $bio/binio.cpp $bio/binstr.cpp $out/*.c.o -o $out/ref-a2m
fi
if [[ ! -x $out/ref-adl ]]; then
  nice -n 19 clang -O1 -w -c -I$src $src/debug.c -o $out/debug.c.o
  nice -n 19 clang -O1 -w -c $src/nukedopl.c -o $out/nukedopl.o
  bbmp=$root/wasm/chip-players/adplug-wasm/bbmp
  nice -n 19 clang -O1 -w -c $bbmp/blast/blast.c -o $out/blast.o
  # The app's own D01 player, with its log calls sent to ref-adl.cpp.
  mkdir -p $out/app/adlib; cp $bbmp/bbmp_players.cpp $out/app/
  sed -e 's/if (log_) log_->line(/refLine(/' -e 's/^#include "common.h"/&\nvoid refLine(const std::string \&);/' $bbmp/adlib/d01_cr.cpp > $out/app/adlib/d01_cr.cpp
  nice -n 19 clang++ -O1 -std=c++17 -w -Dregister= -Dstricmp=strcasecmp -I$src -I$bio -I$bbmp -I$bbmp/include -I$bbmp/blast -I$bbmp/adlib -I$root/wasm/chip-players/adplug-wasm/src $here/ref-adl.cpp $root/wasm/chip-players/adplug-wasm/src/nick_jones.cpp $out/app/bbmp_players.cpp $bbmp/bbmp_{edl,adlib_shim,fmt,cal}.cpp $bbmp/adlib/{ppf,sig,lem,vib}_cr.cpp $out/blast.o $out/nukedopl.o \
    $src/{hsc,lds,d00,cmf,cmfmcsop,mid,rol,imf,database,composer,protrack,amd,sa2,dfm,cff,mad,bam,mkj,jbm,xsm,mtk,s3m,dmo,ksm,xad,bmf,flash,hybrid,hyp,psi,rat,mtr,dtm,pis,plx,u6m,herad,fmk,fmc,adtrack,adl,nemuopl,player,fprovide}.cpp \
    $bio/binfile.cpp $bio/binio.cpp $bio/binstr.cpp $out/debug.c.o -o $out/ref-adl
fi
n=$1; shift
tune=$SUBSONG
for f in "$@"; do
  if [[ ${f:l} == *.adl ]]; then export SUBSONG=${tune:-$($out/ref-adl "$f" tune)}; fi
  npx tsx $here/pack.ts "$f" $out/t.com T TEST || { echo "[REFUSED] $f"; continue; }
  if [[ $f == *.(a2m|a2t|A2M|A2T) ]]; then $out/ref-a2m "$f" $n | awk -v n=$n '$1<=n' > $out/t.ref; pit='^$'
  elif [[ ${f:l} == *.(hsc|lds|ld0|d00|cmf|laa|edl|rol|amd|xms|sa2|sat|dfm|cff|mad|bam|mkj|jbm|xsm|mtk|dmo|s3m|ksm|xad|sci|imf|wlf|pis|mtr|plx|m|dtm|fmk|sdb|agd|sqx|hsq|ha2|adl|fmf|ftf|as3m|adlib|sig|lem|sng|d01|fmt|vib|cal|mus) ]]; then $out/ref-adl "$f" $n | awk -v n=$n '$1<=n' | grep -v '^0 P off$' > $out/t.ref; pit='^0 (105 00|P off)$'
  else $out/ref "$f" $n | awk -v n=$n '$1<=n' > $out/t.ref; pit=' pit '; fi
  nice -n 19 $py $here/dosharness.py $out/t.com $n 2>/dev/null > $out/t.raw || true
  awk -v n=$n '$1<=n' $out/t.raw | grep -vE -- "$pit" > $out/t.dos || true
  # Two silent logs are equal too: a song the reference cannot load is a failure, not a pass.
  if [[ ! -s $out/t.ref ]]; then echo "[FAIL] the reference wrote nothing: $f"
  elif ! cmp -s $out/t.ref $out/t.dos; then echo "[FAIL] first differing line $(cmp $out/t.ref $out/t.dos | awk '{print $NF}'): $f"
  elif [[ $(tail -1 $out/t.raw) != *' exit silent' ]]; then echo "[FAIL] sounds on after the key: $(tail -1 $out/t.raw): $f"
  else echo "[OK] $(wc -l < $out/t.ref | tr -d ' ') writes, $((n + 1)) ticks, silent after the key: $f"; fi
done
