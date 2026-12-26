#!/bin/sh
# Build the native 68k call runner (musashi-host/tools/hy_cli.c) into
# musashi-host/tools/build/hy_cli. Needs a host C compiler only.
set -e
H="$(cd "$(dirname "$0")/.." && pwd)"
R="$H/.."
B="$H/tools/build"
mkdir -p "$B/gen"
[ -f "$B/gen/m68kops.c" ] || { cc -O2 -o "$B/gen/m68kmake" "$R/third-party/musashi/m68kmake.c" && "$B/gen/m68kmake" "$B/gen" "$R/third-party/musashi/m68k_in.c" >/dev/null; }
cc -O2 -DMUSASHI_CNF='"m68kconf_host.h"' -I"$B/gen" -I"$R/third-party/musashi" -I"$H/src" -I"$R/tools/asm68k-to-c/runtime" \
  -o "$B/hy_cli" "$H/tools/hy_cli.c" "$H/src/amiga_host.c" \
  "$R/tools/asm68k-to-c/runtime/paula_soft.c" "$R/third-party/musashi/m68kcpu.c" "$B/gen/m68kops.c" \
  "$R/third-party/musashi/softfloat/softfloat.c" -lm
echo "$B/hy_cli"
