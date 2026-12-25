#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/davidwhittaker"
echo "=== DavidWhittaker WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/davidwhittaker.c" \
    -sEXPORTED_FUNCTIONS="['_dw_create','_dw_destroy','_dw_subsong_count','_dw_select_subsong','_dw_channel_count','_dw_set_channel_mask','_dw_render','_dw_render_multi','_dw_has_ended','_dw_played_ticks','_dw_seek_ticks','_dw_get_instrument_count','_dw_get_instrument_param','_dw_set_instrument_param','_dw_export','_dw_preview_scan','_dw_preview_envelope','_dw_preview_arpeggio','_dw_preview_note','_dw_preview_key_byte','_dw_preview_key','_dw_preview_own_key','_dw_preview_stop','_dw_trace','_dw_walk','_dw_layout','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createDavidWhittaker -sENVIRONMENT=web,worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/DavidWhittaker.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/DavidWhittaker.js" "$OUT_DIR/DavidWhittaker.wasm" 2>/dev/null
