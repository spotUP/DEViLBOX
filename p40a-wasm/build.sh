#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/p40a"
mkdir -p "$OUT_DIR"
# Main-thread / node module: The Player 4.0A/4.0B grid decoder and edit writer (playback stays on UADE).
em++ -O2 -std=c++17 -Wall -Wextra "$SCRIPT_DIR/src/p40a_wasm.cpp" \
    -sEXPORTED_FUNCTIONS="['_p40a_decode','_p40a_decode_len','_p40a_apply','_p40a_out','_p40a_out_size','_p40a_refused','_p40a_refused_len','_p40a_reason','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['HEAPU8','HEAP32']" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createP40aEdit -sENVIRONMENT=web,worker,node \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o "$OUT_DIR/P40aEdit.js"
ls -lh "$OUT_DIR/P40aEdit.js" "$OUT_DIR/P40aEdit.wasm"
