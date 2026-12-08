#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/actionamics"
echo "=== Actionamics WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function -Wno-unused-variable -Wno-tautological-constant-out-of-range-compare \
    "$SCRIPT_DIR/src/actionamics.c" \
    -sEXPORTED_FUNCTIONS="['_act_create','_act_destroy','_act_subsong_count','_act_select_subsong','_act_channel_count','_act_set_channel_mask','_act_render','_act_render_multi','_act_has_ended','_act_get_position','_act_replace_tracks','_act_get_row','_act_get_rows','_act_event_count','_act_event_field','_act_get_instrument_count','_act_get_sample_count','_act_get_sample_name','_act_get_instrument_param','_act_set_instrument_param','_act_export','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createActionamics -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/Actionamics.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/Actionamics.js" "$OUT_DIR/Actionamics.wasm" 2>/dev/null
