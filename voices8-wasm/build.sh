#!/bin/bash
# 8 Voices (Shining 1989) replayer: worklet build + editor/node build (grid + player).
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/voices8"
mkdir -p "$OUT_DIR"
FLAGS="-O2 -std=c++17 -Wall -Wextra -fwrapv"
PLAY="'_voices8_open','_voices8_error','_voices8_duration_ms','_voices8_channels','_voices8_position','_voices8_render','_voices8_render_voices','_voices8_close','_voices8_poke','_voices8_set_song','_malloc','_free'"
GRID="'_voices8_grid_open','_voices8_grid_speed','_voices8_grid_order_length','_voices8_grid_order','_voices8_grid_patterns','_voices8_grid_sample_length','_voices8_grid_sample_name','_voices8_grid_pattern','_voices8_grid_close','_voices8_cell_offset','_voices8_encode_cell','_voices8_grid_sample_pcm','_voices8_grid_set_sample','_voices8_grid_save','_voices8_grid_saved'"
em++ $FLAGS "$SCRIPT_DIR/src/voices8.cpp" \
    -sEXPORTED_FUNCTIONS="[$PLAY]" -sEXPORTED_RUNTIME_METHODS="['HEAPU8','HEAPF32','UTF8ToString']" \
    -sMODULARIZE=1 -sEXPORT_NAME=createVoices8 -sENVIRONMENT=worker -sINCOMING_MODULE_JS_API="['wasmBinary']" \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o "$OUT_DIR/Voices8.js"
em++ $FLAGS "$SCRIPT_DIR/src/voices8.cpp" \
    -sEXPORTED_FUNCTIONS="[$PLAY,$GRID]" -sEXPORTED_RUNTIME_METHODS="['HEAPU8','HEAP32','HEAPF32','UTF8ToString']" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createVoices8Edit -sENVIRONMENT=web,worker,node \
    -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o "$OUT_DIR/Voices8Edit.js"
ls -lh "$OUT_DIR"
