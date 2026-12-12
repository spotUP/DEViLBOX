#!/bin/sh
# Build public/msx/radplay.bin: Reality's RADPlayer (from the vendored AdPlug rad2.cpp, ported to C by to-c.mjs) + MSX glue,
# compiled with SDCC for Z80. QUICK BUILD (one small translation unit, seconds): no queue.
# Output: the 0000-40FF part of a 48 KB plain ROM (code in page 0, "AB" header at 4000h); the exporter appends the tail.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
out=${OUT_DIR:-$(mktemp -d)}
mkdir -p "$out"
# Same cut as tools/dos-rad-player/build.sh (instrument names dropped: they never reach the OPL).
sed -n '/^#ifndef RAD_DETECT_REPEATS/,/^static void writeOPL/p' \
  "$root/wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/rad2.cpp" | sed '$d' |
  sed -e 's/char                Name\[256\];/char                Name[1];/' \
      -e 's/inst\.Name\[i\] = \*s++;/s++;/' \
      -e 's/inst\.Name\[inst_namelen\] = .\\0.;/inst.Name[0] = 0;/' > "$out/rad2core.inc"
node "$here/to-c.mjs" "$out/rad2core.inc" "$here/radfast.c" > "$out/rad2core.c"
cd "$out"
nice -n 19 sdasz80 -o crt0.rel "$here/crt0.s"
nice -n 19 sdcc -mz80 -I"$here" -I"$out" -c "$here/radplay.c" -o radplay.rel 2>&1 |
  grep -v "warning 283\|warning 110\|warning 126\|warning 85\|^$" || true
nice -n 19 sdcc -mz80 --no-std-crt0 --code-loc 0x0100 --data-loc 0xC000 -o radplay.ihx crt0.rel radplay.rel
node -e '
const fs=require("fs");const [ihx,dst]=process.argv.slice(1);
const img=Buffer.alloc(0x4100,0xff);let hi=0;
for(const l of fs.readFileSync(ihx,"utf8").split(/\r?\n/)){if(!l.startsWith(":"))continue;
 const n=parseInt(l.substr(1,2),16),a=parseInt(l.substr(3,4),16),t=parseInt(l.substr(7,2),16);if(t!==0)continue;
 for(let i=0;i<n;i++){const p=a+i;if(p>=0x4100||(p>=0x3FF0&&p<0x4000))throw new Error("code overflows page 0 at "+p.toString(16));
  img[p]=parseInt(l.substr(9+2*i,2),16);if(p<0x4000)hi=Math.max(hi,p);}}
fs.writeFileSync(dst,img);console.log("page 0 used: 0x"+(hi+1).toString(16)+" of 0x4000");
' radplay.ihx "$root/public/msx/radplay.bin"
