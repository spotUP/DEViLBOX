#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/instereo2"
echo "=== InStereo2 WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/instereo2.c" \
    -sEXPORTED_FUNCTIONS="['_is2_create','_is2_destroy','_is2_subsong_count','_is2_select_subsong','_is2_channel_count','_is2_set_channel_mask','_is2_render','_is2_render_multi','_is2_has_ended','_is2_get_play_pattern','_is2_get_play_row','_is2_get_instrument_count','_is2_get_num_track_lines','_is2_get_num_positions','_is2_get_cell','_is2_set_cell','_is2_get_position','_is2_set_position','_is2_get_instrument_param','_is2_set_instrument_param','_is2_export','_is2_preview_note','_is2_preview_stop','_is2_preview_get_note','_is2_preview_set_note','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createInStereo2 -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/InStereo2.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/InStereo2.js" "$OUT_DIR/InStereo2.wasm" 2>/dev/null
