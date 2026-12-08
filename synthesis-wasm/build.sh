#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../public/synthesis"
echo "=== Synthesis WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function -Wno-unused-variable -Wno-tautological-constant-out-of-range-compare \
    "$SCRIPT_DIR/src/synthesis.c" \
    -sEXPORTED_FUNCTIONS="['_syn_create','_syn_destroy','_syn_subsong_count','_syn_select_subsong','_syn_channel_count','_syn_set_channel_mask','_syn_render','_syn_render_multi','_syn_has_ended','_syn_key','_syn_get_instrument_count','_syn_get_num_track_lines','_syn_get_num_positions','_syn_get_play_order_index','_syn_get_play_row','_syn_get_cell','_syn_set_cell','_syn_get_position','_syn_set_position','_syn_get_instrument_param','_syn_set_instrument_param','_syn_export','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createSynthesis -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/Synthesis.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/Synthesis.js" "$OUT_DIR/Synthesis.wasm" 2>/dev/null
