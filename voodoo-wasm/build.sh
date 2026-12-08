#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/voodoo"
echo "=== Voodoo WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/voodoo.c" \
    -sEXPORTED_FUNCTIONS="['_vs_create','_vs_destroy','_vs_subsong_count','_vs_select_subsong','_vs_channel_count','_vs_set_channel_mask','_vs_render','_vs_render_multi','_vs_has_ended','_vs_get_instrument_count','_vs_get_instrument_param','_vs_set_instrument_param','_vs_export','_vs_key','_vs_key_active','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createVoodoo -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/Voodoo.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/Voodoo.js" "$OUT_DIR/Voodoo.wasm" 2>/dev/null
