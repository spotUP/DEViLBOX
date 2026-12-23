#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/oktalyzer"
echo "=== Oktalyzer WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/oktalyzer.c" \
    -sEXPORTED_FUNCTIONS="['_okt_create','_okt_destroy','_okt_subsong_count','_okt_select_subsong','_okt_channel_count','_okt_channel_panning','_okt_set_channel_mask','_okt_render','_okt_render_multi','_okt_has_ended','_okt_get_play_pos','_okt_get_play_row','_okt_get_instrument_count','_okt_get_num_patterns','_okt_get_pattern_rows','_okt_get_num_positions','_okt_get_cell','_okt_set_cell','_okt_get_instrument_param','_okt_set_instrument_param','_okt_export','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createOktalyzer -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/Oktalyzer.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/Oktalyzer.js" "$OUT_DIR/Oktalyzer.wasm" 2>/dev/null
