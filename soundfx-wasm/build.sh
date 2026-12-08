#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/soundfx"
echo "=== SoundFx WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/soundfx.c" \
    -sEXPORTED_FUNCTIONS="['_sfx_create','_sfx_destroy','_sfx_subsong_count','_sfx_select_subsong','_sfx_channel_count','_sfx_set_channel_mask','_sfx_render','_sfx_render_multi','_sfx_has_ended','_sfx_get_instrument_count','_sfx_get_num_patterns','_sfx_get_cell','_sfx_set_cell','_sfx_get_instrument_param','_sfx_set_instrument_param','_sfx_export','_sfx_note_on','_sfx_note_off','_sfx_get_song_pos','_sfx_get_row','_sfx_get_speed','_sfx_get_tick','_sfx_get_channel_levels','_sfx_get_note_start_counts','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sEXPORT_NAME=createSoundFx -sENVIRONMENT=worker -sINCOMING_MODULE_JS_API="['wasmBinary']" \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/SoundFx.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/SoundFx.js" "$OUT_DIR/SoundFx.wasm" 2>/dev/null
