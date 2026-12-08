#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/gmc"
echo "=== Gmc WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/gmc.c" \
    -sEXPORTED_FUNCTIONS="['_gmc_create','_gmc_destroy','_gmc_subsong_count','_gmc_select_subsong','_gmc_channel_count','_gmc_set_channel_mask','_gmc_render','_gmc_render_multi','_gmc_has_ended','_gmc_get_song_pos','_gmc_get_row','_gmc_get_speed','_gmc_get_tick','_gmc_get_channel_levels','_gmc_get_note_start_counts','_gmc_get_instrument_count','_gmc_get_num_patterns','_gmc_get_cell','_gmc_set_cell','_gmc_get_instrument_param','_gmc_set_instrument_param','_gmc_export','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createGmc -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/Gmc.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/Gmc.js" "$OUT_DIR/Gmc.wasm" 2>/dev/null
