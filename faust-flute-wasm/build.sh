#!/bin/bash
# Builds public/faust-flute/FaustFlute.wasm from fluteMIDI.dsp with Faust 2.28.8 and its libraries of that time.
# Needs git, cmake and clang: Faust 2.28.8 counts on clang's order of evaluating arguments (LoopVariableRenamer in
# fir_to_fir.hh); built with GCC it stops at an assertion. Fetches about 100 MB into WORK.
set -euo pipefail
FAUST=363067177b606d4b6570c81cc1e907976d781d67
LIBRARIES=cde57d76dd8c4b124998a5490164e4b58ae9495f
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-/tmp/faust-flute-build}" # Faust writes the path of the libraries into the module
mkdir -p "$WORK"
fetch() { # <url> <commit> <folder>
  [ -d "$3/.git" ] || { git init -q "$3"; git -C "$3" remote add origin "$1"; }
  git -C "$3" fetch -q --depth 1 origin "$2"
  git -C "$3" checkout -q "$2"
}
fetch https://github.com/grame-cncm/faust.git "$FAUST" "$WORK/faust"
fetch https://github.com/grame-cncm/faustlibraries.git "$LIBRARIES" "$WORK/libraries"
# Only the C++ and WebAssembly back ends: no LLVM. The forced header is for compilers newer than that Faust.
cmake -S "$WORK/faust/build" -B "$WORK/out" -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=clang -DCMAKE_CXX_COMPILER=clang++ -DCMAKE_CXX_FLAGS="-include limits -include cstdint" \
  -DASMJS_BACKEND=OFF -DC_BACKEND=OFF -DDLANG_BACKEND=OFF -DCPP_BACKEND=COMPILER -DFIR_BACKEND=OFF -DINTERP_BACKEND=OFF -DJAVA_BACKEND=OFF -DJS_BACKEND=OFF -DJULIA_BACKEND=OFF \
  -DLLVM_BACKEND=OFF -DOLDCPP_BACKEND=OFF -DRUST_BACKEND=OFF -DSOUL_BACKEND=OFF -DWASM_BACKEND=COMPILER \
  -DINCLUDE_EXECUTABLE=ON -DINCLUDE_STATIC=OFF -DINCLUDE_DYNAMIC=OFF -DINCLUDE_OSC=OFF -DINCLUDE_HTTP=OFF -DINCLUDE_ITP=OFF
cmake --build "$WORK/out" -j "$(nproc)"
cd "$HERE"
"$WORK/faust/build/bin/faust" -lang wasm-eb -scal -ftz 2 -I "$WORK/libraries" fluteMIDI.dsp -o "$WORK/FaustFlute.wasm"
# The search paths of this machine have no use in the module: blanks of the same length
perl -0777 -pe 's/("include_pathnames": \[)([^\]]*)/$1 . " " x length $2/e' "$WORK/FaustFlute.wasm" > "$WORK/clean.wasm"
cp "$WORK/clean.wasm" "$HERE/../public/faust-flute/FaustFlute.wasm"
