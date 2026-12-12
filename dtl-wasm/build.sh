#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/dtl"
mkdir -p "$OUT_DIR"
emcc -O2 -std=c11 -Wall -Wextra "$SCRIPT_DIR/src/dtl_wasm.c" \
    -sEXPORTED_FUNCTIONS="['_dtl_patterns','_dtl_decode','_dtl_encode','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['HEAPU8','HEAP8','HEAP32']" \
    -sMODULARIZE=1 -sENVIRONMENT=web,worker -sEXPORT_NAME=createDtl -sINCOMING_MODULE_JS_API="['wasmBinary','print','printErr']" \
    -sALLOW_MEMORY_GROWTH=1 -o "$OUT_DIR/Dtl.js"
ls -lh "$OUT_DIR/Dtl.js" "$OUT_DIR/Dtl.wasm"
