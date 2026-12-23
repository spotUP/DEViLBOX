#!/bin/bash
# Convolver.wasm: the reverb effect's convolution (src/engine/effects/leanReverb.ts, public/convolver/Convolver.worklet.js).
# Standalone module, no JS glue. pffft takes its SSE path through Emscripten's SSE-on-WASM-SIMD headers (_M_X64 selects it).
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PFFFT="$SCRIPT_DIR/../third-party/surge-xt/libs/pffft"
OUT_DIR="$SCRIPT_DIR/../public/convolver"
mkdir -p "$OUT_DIR"
emcc -O3 -DNDEBUG -msimd128 -msse -D_M_X64 -I"$PFFFT" \
    "$SCRIPT_DIR/src/convolver.c" "$PFFFT/pffft.c" \
    --no-entry -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=16777216 \
    -sEXPORTED_FUNCTIONS="['_conv_create','_conv_response','_conv_start','_conv_process','_conv_destroy','_conv_simd_size','_malloc','_free']" \
    -o "$OUT_DIR/Convolver.wasm"
ls -l "$OUT_DIR/Convolver.wasm"
