#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/a2m"
ADPLUG="$SCRIPT_DIR/../wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src"
mkdir -p "$OUT_DIR"
# Main-thread / node module: Adlib Tracker II .a2m writer. Reuses AdPlug's sixpack decoder.
em++ -O2 -std=c++17 -Wall -Wextra -I"$ADPLUG" \
    "$SCRIPT_DIR/src/a2m_wasm.cpp" "$ADPLUG/sixdepack.cpp" \
    -sEXPORTED_FUNCTIONS="['_a2m_apply','_a2m_out','_a2m_out_size','_a2m_lossy','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['HEAPU8','HEAP32']" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createA2mEdit -sENVIRONMENT=web,worker,node \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o "$OUT_DIR/A2mEdit.js"
ls -lh "$OUT_DIR/A2mEdit.js" "$OUT_DIR/A2mEdit.wasm"
