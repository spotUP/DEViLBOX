#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/fred-replayer"
echo "=== FredReplayer WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/fred_replayer.c" \
    -sEXPORTED_FUNCTIONS="['_fred_create','_fred_destroy','_fred_subsong_count','_fred_select_subsong','_fred_channel_count','_fred_set_channel_mask','_fred_render','_fred_render_multi','_fred_has_ended','_fred_get_instrument_count','_fred_get_instrument_name','_fred_get_instrument_param','_fred_set_instrument_param','_fred_export','_fred_replace_module','_fred_get_channel_period','_fred_get_line','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createFredReplayer -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/FredReplayer.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/FredReplayer.js" "$OUT_DIR/FredReplayer.wasm" 2>/dev/null
