#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/deltamusic2"
echo "=== DeltaMusic2 WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/deltamusic2.c" \
    -sEXPORTED_FUNCTIONS="['_dm2_create','_dm2_destroy','_dm2_subsong_count','_dm2_select_subsong','_dm2_channel_count','_dm2_set_channel_mask','_dm2_render','_dm2_render_multi','_dm2_has_ended','_dm2_get_instrument_count','_dm2_get_num_blocks','_dm2_get_cell','_dm2_set_cell','_dm2_get_instrument_param','_dm2_set_instrument_param','_dm2_export','_dm2_preview_note','_dm2_preview_stop','_dm2_preview_release','_dm2_get_play_pos','_dm2_get_play_row','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createDeltaMusic2 -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/DeltaMusic2.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/DeltaMusic2.js" "$OUT_DIR/DeltaMusic2.wasm" 2>/dev/null
