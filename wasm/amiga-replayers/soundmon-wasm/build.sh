#!/bin/bash
set -e
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT_DIR="$SCRIPT_DIR/../../../public/soundmon"
echo "=== SoundMon WASM Build ==="
mkdir -p "$OUT_DIR"
emcc -O2 -Wall -Wextra -Wno-unused-function \
    "$SCRIPT_DIR/src/soundmon.c" \
    -sEXPORTED_FUNCTIONS="['_sm_create','_sm_destroy','_sm_subsong_count','_sm_select_subsong','_sm_channel_count','_sm_set_channel_mask','_sm_render','_sm_render_multi','_sm_has_ended','_sm_get_instrument_count','_sm_get_num_tracks','_sm_get_play_step','_sm_get_play_row','_sm_get_cell','_sm_set_cell','_sm_get_instrument_name','_sm_get_instrument_param','_sm_set_instrument_param','_sm_export','_sm_preview_note_on','_sm_preview_note_off','_sm_preview_active','_sm_render_preview','_malloc','_free']" \
    -sEXPORTED_RUNTIME_METHODS="['ccall','cwrap','HEAPU8','HEAPF32','lengthBytesUTF8','stringToUTF8']" \
    -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_NAME=createSoundMon -sENVIRONMENT=worker \
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=4194304 -sMAXIMUM_MEMORY=16777216 \
    -sINVOKE_RUN=0 -o "$OUT_DIR/SoundMon.js"
echo "=== Build complete ==="
ls -lh "$OUT_DIR/SoundMon.js" "$OUT_DIR/SoundMon.wasm" 2>/dev/null
