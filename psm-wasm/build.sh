#!/usr/bin/env bash
# Builds the new PSM writer (src/psm_export.cpp) to public/psm/PsmEdit.{js,wasm}.
set -euo pipefail
cd "$(dirname "$0")"
em++ -O2 -std=c++17 src/psm_export.cpp \
  -sEXPORTED_FUNCTIONS='["_psm_export","_psm_out","_psm_out_size","_psm_error","_psm_dropped_effects","_psm_unwritten_cells","_psm_orders_ignored","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","UTF8ToString"]' \
  -sMODULARIZE=1 -sINCOMING_MODULE_JS_API="['wasmBinary','wasmMemory','ENVIRONMENT','arguments','canvas','dynamicLibraries','elementPointerLock','instantiateWasm','locateFile','monitorRunDependencies','noExitRuntime','noInitialRun','onAbort','onExit','onRuntimeInitialized','postRun','preInit','preRun','print','printErr','setStatus','statusMessage','stderr','stdin','stdout','thisProgram','wasm','websocket']" -sEXPORT_ES6=1 -sEXPORT_NAME=createPsmEdit \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINVOKE_RUN=0 -o ../public/psm/PsmEdit.js
