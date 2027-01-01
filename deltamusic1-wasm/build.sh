#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/deltamusic1"
echo "=== DeltaMusic1 WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/deltamusic1.c" \
    -sEXPORTED_FUNCTIONS="['_dm1_create','_dm1_destroy','_dm1_subsong_count','_dm1_select_subsong','_dm1_channel_count','_dm1_set_channel_mask','_dm1_render','_dm1_render_multi','_dm1_has_ended','_dm1_get_instrument_count','_dm1_get_num_blocks','_dm1_get_play_step','_dm1_get_play_row','_dm1_get_cell','_dm1_set_cell','_dm1_get_instrument_name','_dm1_get_instrument_param','_dm1_set_instrument_param','_dm1_export','_dm1_preview_note','_dm1_preview_stop','_dm1_preview_release','_dm1_preview_get_period','_dm1_preview_set_period','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createDeltaMusic1 -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/DeltaMusic1.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/DeltaMusic1.js" "$OUT_DIR/DeltaMusic1.wasm" 2>/dev/null
